import { spawn, spawnSync } from "child_process"
import { app } from "electron"
import fs from "fs"
import path from "path"
import { Readable } from "stream"
import type { OnlineDownloadAnalysis, OnlineDownloadOption, OnlineDownloadResult, OnlineDownloadSelection } from "../../types/IPC/Main"
import { ToMain } from "../../types/IPC/ToMain"
import type { LessonFile, LessonsData } from "../../types/Main"
import { ContentProviderFactory } from "../contentProviders/base/ContentProvider"
import { sendToMain } from "../IPC/main"
import { doesPathExist, getDataFolderPath, getMimeType, getValidFileName, makeDir } from "../utils/files"
import { waitUntilValueIsDefined } from "../utils/helpers"
import { encryptFile, getProtectedPath, registerProtectedMediaFile } from "./protected"
import { filePathHashCode } from "./thumbnails"

export function downloadLessonsMedia(lessons: LessonsData[]) {
    const replace = lessons.map(checkLesson)

    sendToMain(ToMain.REPLACE_MEDIA_PATHS, replace.flat())
}

function checkLesson(lesson: LessonsData) {
    const type = lesson.type || "lessons"

    downloadCount = 0
    failedDownloads = 0
    sendToMain(ToMain.LESSONS_DONE, { showId: lesson.showId, status: { finished: 0, failed: 0 } })

    const folderName = getValidFileName(lesson.name)
    const lessonFolder = getDataFolderPath("lessons", folderName)
    makeDir(lessonFolder)

    return lesson.files
        .map((file) => {
            const filePath = getFilePath(file)
            if (!filePath) return

            return downloadFile(filePath, file, lesson.showId)
        })
        .filter((a) => a)

    function getFilePath(file: LessonFile) {
        if (type === "planningcenter") return path.join(lessonFolder, file.name)

        if (file.streamUrl) file.fileType = "video/mp4"
        const extension = getFileExtension(file.url, file.fileType)
        if (!extension) return

        let fileName = file.name
        if (!fileName.includes("." + extension)) fileName += "." + extension

        return path.join(lessonFolder, fileName)
    }
}

function getFileExtension(url: string, fileType = "") {
    if (fileType.includes("mp4") || url.includes(".mp4")) return "mp4"
    if (fileType.includes("jpg") || fileType.includes("jpeg") || url.includes(".jpg") || url.includes(".jpeg")) return "jpg"
    if (fileType.includes("png") || url.includes(".png")) return "png"

    return ""
}

function downloadFile(filePath: string, file: LessonFile, showId: string) {
    const fileRef = { from: file.url, to: filePath, type: file.type }

    if (doesPathExist(filePath)) {
        // console.log(filePath + " exists!")
        downloadCount++
        sendToMain(ToMain.LESSONS_DONE, { showId, status: { finished: downloadCount, failed: failedDownloads } })
        return fileRef
    }

    addToDownloadQueue({ path: filePath, file, showId })

    return fileRef
}

type DownloadFile = { path: string; file: LessonFile; showId: string }
const downloadQueue: DownloadFile[] = []
function addToDownloadQueue(file: DownloadFile) {
    const alreadyInQueue = downloadQueue.find((a) => a.path === file.path)
    if (alreadyInQueue) {
        downloadCount++
        return
    }

    downloadQueue.push(file)
    initDownload()
}

let currentlyDownloading = 0
const maxAmount = 5
const refillMargin = maxAmount * 0.6
let waiting = false
async function initDownload() {
    if (waiting) return

    if (!downloadQueue.length) {
        if (currentlyDownloading < 1 && downloadCount) {
            console.info(`${downloadCount} file(s) downloaded!`)
            downloadCount = 0
            failedDownloads = 0

            return
        }

        // return setTimeout(initDownload, 500)
        return
    }

    // generate a max amount at the same time
    if (currentlyDownloading > maxAmount) {
        waiting = true
        await waitUntilValueIsDefined(() => currentlyDownloading < refillMargin)
        waiting = false
    }

    if (!downloadQueue[0]) {
        downloadQueue.shift()
        initDownload()
        return
    }

    currentlyDownloading++
    startDownload(downloadQueue.shift()!)
}

let downloadCount = 0
let failedDownloads = 0
let errorCount = 0

// Shared streaming downloader
async function streamDownload(url: string, outputPath: string, onData?: (chunk: any) => void) {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`Status code: ${response.status}`)
    if (!response.body) throw new Error("Response body is empty")

    const fileStream = fs.createWriteStream(outputPath)
    const body = Readable.fromWeb(response.body as any)

    if (onData) body.on("data", onData)
    body.pipe(fileStream)

    return new Promise<void>((resolve, reject) => {
        body.on("error", (err) => {
            fileStream.close()
            reject(err)
        })
        fileStream.on("error", (err) => {
            fs.unlink(outputPath, () => {})
            reject(err)
        })
        fileStream.on("finish", () => {
            fileStream.close()
            resolve()
        })
    })
}

async function startDownload(data: DownloadFile) {
    const file = data.file
    const url = file.url

    if (!url) {
        currentlyDownloading--
        initDownload()
        return
    }

    makeDir(path.dirname(data.path))
    console.info(`Downloading lessons media: ${file.name}\n${url}`)

    try {
        await streamDownload(url, data.path)
        downloadCount++
        console.info(`Finished downloading file: ${file.name}`)
        sendToMain(ToMain.LESSONS_DONE, { showId: data.showId, status: { finished: downloadCount, failed: failedDownloads } })
        next()
    } catch (err: any) {
        console.error(`Request error: ${err.message}`)
        retry()
    }

    function next() {
        clearTimeout(timeout)
        currentlyDownloading--
        initDownload()
    }

    function retry() {
        if (errorCount > 5) {
            failedDownloads++
            sendToMain(ToMain.LESSONS_DONE, { showId: data.showId, status: { finished: downloadCount, failed: failedDownloads } })

            next()
            return
        }
        errorCount++

        addToDownloadQueue(data)
        next()
    }

    const timeout = setTimeout(
        () => {
            console.error(`File timed out: ${file.name}`)
            next()
        },
        60 * 8 * 1000
    ) // 8 minutes timeout
}

/// //

// user-facing "paste a link" downloader: saves to Documents/FreeShow/Downloads
// with a readable file name, so the media works offline like any local file

const DOWNLOAD_EXTENSIONS = ["jpg", "jpeg", "png", "gif", "webp", "avif", "svg", "bmp", "mp4", "webm", "mov", "mkv", "m4v", "mpg", "mpeg", "avi", "mp3", "wav", "ogg", "m4a", "aac", "flac", "opus", "pdf"]

const MIME_EXTENSIONS: { [key: string]: string } = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/gif": "gif",
    "image/webp": "webp",
    "image/avif": "avif",
    "image/svg+xml": "svg",
    "image/bmp": "bmp",
    "video/mp4": "mp4",
    "video/webm": "webm",
    "video/quicktime": "mov",
    "video/x-matroska": "mkv",
    "video/mpeg": "mpg",
    "audio/mpeg": "mp3",
    "audio/mp4": "m4a",
    "audio/wav": "wav",
    "audio/x-wav": "wav",
    "audio/ogg": "ogg",
    "audio/aac": "aac",
    "audio/flac": "flac",
    "audio/opus": "opus",
    "application/pdf": "pdf"
}

// plataformas de video que se descargan con yt-dlp en vez de descarga directa
const VIDEO_PAGE_HOSTS = /(?:^|\.)(youtube\.com|youtu\.be|vimeo\.com|facebook\.com|fb\.watch|instagram\.com|tiktok\.com|twitter\.com|x\.com|dailymotion\.com|twitch\.tv)$/i

function isVideoPageUrl(url: string) {
    try {
        return VIDEO_PAGE_HOSTS.test(new URL(url).hostname)
    } catch {
        return false
    }
}

function sendDownloadStatus(url: string, progress: number, status: "downloading" | "complete" | "error" | "preparing") {
    sendToMain(ToMain.MEDIA_DOWNLOAD_PROGRESS, { url, progress, total: 100, status })
}

const YTDLP_MINIMUM_SIZE = 512 * 1024
let ytDlpInstallPromise: Promise<string | null> | null = null

function cleanProcessError(value: string) {
    return value
        .replace(/\u001B\[[0-?]*[ -/]*[@-~]/g, "")
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(-4)
        .join(" ")
        .slice(0, 800)
}

function isUsableYtDlp(binaryPath: string) {
    try {
        const stats = fs.statSync(binaryPath)
        if (!stats.isFile() || stats.size < YTDLP_MINIMUM_SIZE) return false

        if (process.platform !== "win32") fs.chmodSync(binaryPath, 0o755)
        fs.accessSync(binaryPath, process.platform === "win32" ? fs.constants.F_OK : fs.constants.X_OK)
        return true
    } catch {
        return false
    }
}

function findFfmpeg() {
    const executableName = process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg"
    const candidates = [process.env.FFMPEG_PATH || "", path.join(process.resourcesPath, executableName), path.join(app.getPath("userData"), "binaries", executableName), ...(process.platform === "darwin" ? ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg"] : []), ...(process.platform === "linux" ? ["/usr/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/snap/bin/ffmpeg"] : [])]

    try {
        const lookup = spawnSync(process.platform === "win32" ? "where" : "which", ["ffmpeg"], { encoding: "utf8", windowsHide: true })
        if (lookup.status === 0) candidates.push(...String(lookup.stdout || "").split(/\r?\n/))
    } catch {
        // Common absolute locations above still work when the packaged app has a minimal PATH.
    }

    return candidates
        .map((candidate) => candidate.trim())
        .filter(Boolean)
        .find((candidate) => {
            try {
                const stats = fs.statSync(candidate)
                if (!stats.isFile()) return false
                fs.accessSync(candidate, process.platform === "win32" ? fs.constants.F_OK : fs.constants.X_OK)
                return true
            } catch {
                return false
            }
        })
}

// descarga (una sola vez) el binario de yt-dlp al perfil de la app
async function ensureYtDlp(statusUrl: string): Promise<string | null> {
    const binaryName = process.platform === "win32" ? "yt-dlp.exe" : process.platform === "darwin" ? "yt-dlp_macos" : "yt-dlp"
    const binaryFolder = path.join(app.getPath("userData"), "binaries")
    const binaryPath = path.join(binaryFolder, binaryName)

    if (isUsableYtDlp(binaryPath)) return binaryPath
    if (doesPathExist(binaryPath)) fs.unlinkSync(binaryPath)
    if (ytDlpInstallPromise) return ytDlpInstallPromise

    makeDir(binaryFolder)
    sendDownloadStatus(statusUrl, 0, "preparing")
    console.info("Downloading yt-dlp binary...")

    const temporaryPath = binaryPath + ".download"
    if (doesPathExist(temporaryPath)) fs.unlinkSync(temporaryPath)

    ytDlpInstallPromise = (async () => {
        try {
            await streamDownload(`https://github.com/yt-dlp/yt-dlp/releases/latest/download/${binaryName}`, temporaryPath)
            if (!isUsableYtDlp(temporaryPath)) throw new Error("The downloaded yt-dlp binary is incomplete")

            fs.renameSync(temporaryPath, binaryPath)
            return binaryPath
        } catch (err: any) {
            console.error("Could not download yt-dlp: " + err.message)
            fs.unlink(temporaryPath, () => {})
            return null
        } finally {
            ytDlpInstallPromise = null
        }
    })()

    return ytDlpInstallPromise
}

type YtDlpFormat = {
    format_id?: string
    ext?: string
    vcodec?: string
    acodec?: string
    height?: number
    fps?: number
    tbr?: number
    filesize?: number
    filesize_approx?: number
}

type YtDlpInfo = {
    title?: string
    duration?: number
    thumbnail?: string
    formats?: YtDlpFormat[]
}

function getDirectFileInfo(url: string, contentType: string) {
    const urlPath = url.split("?")[0]
    const urlExtension = path.extname(urlPath).replace(".", "").toLowerCase()
    let extension = DOWNLOAD_EXTENSIONS.includes(urlExtension) ? urlExtension : MIME_EXTENSIONS[contentType] || ""
    if (extension === "jpeg") extension = "jpg"

    const kind: OnlineDownloadAnalysis["kind"] = contentType.startsWith("image/") ? "image" : contentType.startsWith("video/") ? "video" : contentType.startsWith("audio/") ? "audio" : extension === "pdf" || contentType === "application/pdf" ? "pdf" : "file"
    const rawName = decodeURIComponent(urlPath.split("/").pop() || "")
    const title = getValidFileName(rawName.replace(/\.[A-Za-z0-9]+$/, "")).trim() || "descarga"

    return { extension, kind, title }
}

function formatSize(bytes?: number) {
    if (!bytes || bytes < 1) return ""
    if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`
    if (bytes >= 1024 * 1024) return `${Math.round(bytes / (1024 * 1024))} MB`
    return `${Math.round(bytes / 1024)} KB`
}

function getVideoOptions(formats: YtDlpFormat[], ffmpegAvailable: boolean): OnlineDownloadOption[] {
    const candidates = formats.filter((format) => format.format_id && format.height && format.vcodec && format.vcodec !== "none" && (ffmpegAvailable || (format.acodec && format.acodec !== "none")))
    const optionsByHeight = new Map<number, YtDlpFormat>()

    for (const format of candidates) {
        const current = optionsByHeight.get(format.height!)
        const score = (value: YtDlpFormat) => (value.ext === "mp4" ? 100 : 0) + (value.vcodec?.startsWith("avc1") ? 50 : 0) + (value.acodec && value.acodec !== "none" ? 25 : 0) + (value.fps || 0) / 10 + (value.tbr || 0) / 1000
        if (!current || score(format) > score(current)) optionsByHeight.set(format.height!, format)
    }

    return [...optionsByHeight.entries()]
        .sort(([first], [second]) => second - first)
        .map(([height, format]) => {
            const resolution = height >= 2160 ? "4K" : height >= 1440 ? "2K" : height >= 1080 ? "Full HD" : height >= 720 ? "HD" : `${height}p`
            const size = formatSize(format.filesize || format.filesize_approx)
            return { id: `video:${format.format_id}`, type: "video", formatId: format.format_id!, label: `${resolution} · ${height}p`, detail: [format.fps ? `${format.fps} fps` : "", size, "MP4"].filter(Boolean).join(" · ") }
        })
}

function getAudioOptions(ffmpegAvailable: boolean): OnlineDownloadOption[] {
    if (!ffmpegAvailable) return []

    return [
        { id: "audio:mp3:192", type: "audio", format: "mp3", quality: 192, label: "MP3", detail: "192 kb/s · compatible" },
        { id: "audio:mp3:320", type: "audio", format: "mp3", quality: 320, label: "MP3 alta calidad", detail: "320 kb/s" },
        { id: "audio:m4a", type: "audio", format: "m4a", label: "M4A", detail: "calidad original" },
        { id: "audio:opus", type: "audio", format: "opus", label: "Opus", detail: "calidad original" }
    ]
}

function runYtDlp(binaryPath: string, args: string[]) {
    return new Promise<{ output: string; errorOutput: string; code: number | null; processError?: string }>((resolve) => {
        const child = spawn(binaryPath, args, { windowsHide: true })
        let output = ""
        let errorOutput = ""

        child.stdout.on("data", (chunk) => (output += chunk.toString()))
        child.stderr.on("data", (chunk) => (errorOutput += chunk.toString()))
        child.on("error", (error) => resolve({ output, errorOutput, code: null, processError: error.message }))
        child.on("close", (code) => resolve({ output, errorOutput, code }))
    })
}

export async function analyzeOnlineFile({ url }: { url: string }): Promise<OnlineDownloadAnalysis> {
    const cleanUrl = (url || "").trim()
    const invalid = (error: string, detail?: string): OnlineDownloadAnalysis => ({ url: cleanUrl, kind: "file", title: "", options: [], error, detail })
    if (!/^https?:\/\//i.test(cleanUrl)) return invalid("invalid_url")

    if (isVideoPageUrl(cleanUrl)) {
        const binaryPath = await ensureYtDlp(cleanUrl)
        if (!binaryPath) return invalid("ytdlp_missing")

        const result = await runYtDlp(binaryPath, [cleanUrl, "--no-playlist", "--no-warnings", "--no-download", "--dump-single-json"])
        if (result.code !== 0) return invalid("video_failed", cleanProcessError(result.errorOutput || result.output || result.processError || ""))

        try {
            const info = JSON.parse(result.output) as YtDlpInfo
            const ffmpegAvailable = Boolean(findFfmpeg())
            const videoOptions = getVideoOptions(info.formats || [], ffmpegAvailable)
            const audioOptions = getAudioOptions(ffmpegAvailable)
            const options = [...videoOptions, ...audioOptions]
            if (!options.length) return invalid(ffmpegAvailable ? "video_failed" : "ffmpeg_missing", ffmpegAvailable ? "No se encontraron formatos compatibles." : "Este recurso necesita FFmpeg para unir video y audio o convertir el audio.")

            return { url: cleanUrl, kind: "video", title: info.title || "Video", thumbnail: info.thumbnail, duration: info.duration, options, ffmpegAvailable }
        } catch (error: any) {
            return invalid("video_failed", cleanProcessError(error.message || "No se pudieron leer los formatos."))
        }
    }

    try {
        let response = await fetch(cleanUrl, { method: "HEAD" })
        if (!response.ok || !response.headers.get("content-type")) {
            response = await fetch(cleanUrl, { headers: { Range: "bytes=0-0" } })
        }
        if (!response.ok) return invalid("status_" + response.status)

        const contentType = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase()
        await response.body?.cancel()
        if (contentType.startsWith("text/html")) return invalid("not_direct")

        const info = getDirectFileInfo(cleanUrl, contentType)
        if (!info.extension) return invalid("unknown_type")
        const format = info.extension.toUpperCase()
        const ffmpegAvailable = Boolean(findFfmpeg())
        const options: OnlineDownloadOption[] = [{ id: "original", type: "original", label: `Original · ${format}`, detail: "sin conversión ni pérdida de calidad" }]
        if (info.kind === "video" || info.kind === "audio") options.push(...getAudioOptions(ffmpegAvailable))

        return { url: cleanUrl, kind: info.kind, title: info.title, detail: "Archivo directo: puedes descargar el original o extraer su audio.", options, ffmpegAvailable }
    } catch (error: any) {
        return invalid("download_failed", cleanProcessError(error.message || ""))
    }
}

// descarga el video de una página (YouTube, Vimeo, ...) con yt-dlp
async function downloadVideoPage(url: string, selection?: OnlineDownloadSelection): Promise<OnlineDownloadResult> {
    const binaryPath = await ensureYtDlp(url)
    if (!binaryPath) return { error: "ytdlp_missing" }

    const folder = getDataFolderPath("downloads")
    makeDir(folder)
    const outputTemplate = path.join(folder, "%(title).80s.%(ext)s")
    const ffmpegPath = findFfmpeg()

    let format = ffmpegPath ? "bestvideo[height<=1080][ext=mp4][vcodec^=avc1]+bestaudio[ext=m4a]/bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best" : "best[ext=mp4]/best"
    const args = [url, "--no-playlist", "--no-warnings", "--newline", "--no-quiet", "-o", outputTemplate, "--print", "after_move:filepath", "--no-simulate"]

    if (selection?.type === "video") {
        if (!ffmpegPath) return { error: "ffmpeg_missing" }
        if (!/^\d+$/.test(selection.formatId)) return { error: "video_failed", detail: "La calidad seleccionada ya no está disponible." }
        format = `${selection.formatId}+bestaudio[ext=m4a]/${selection.formatId}+bestaudio/${selection.formatId}`
    }

    if (selection?.type === "audio") {
        if (!ffmpegPath) return { error: "ffmpeg_missing" }
        const quality = selection.quality && [128, 192, 256, 320].includes(selection.quality) ? selection.quality : 192
        args.push("-f", "bestaudio/best", "-x", "--audio-format", selection.format, "--audio-quality", `${quality}K`)
    } else {
        args.push("-f", format)
    }

    if (ffmpegPath) args.push("--ffmpeg-location", ffmpegPath)
    if (selection?.type === "video" || !selection) args.push("--merge-output-format", "mp4")

    return new Promise((resolve) => {
        const child = spawn(binaryPath, args, { windowsHide: true })
        let output = ""
        let errorOutput = ""
        let settled = false

        const finish = (result: OnlineDownloadResult) => {
            if (settled) return
            settled = true
            resolve(result)
        }

        child.stdout.on("data", (chunk) => {
            const text = chunk.toString()
            output += text

            const percent = text.match(/\[download\]\s+(\d+(?:\.\d+)?)%/)
            if (percent) sendDownloadStatus(url, Math.round(Number(percent[1])), "downloading")
        })
        child.stderr.on("data", (chunk) => (errorOutput += chunk.toString()))

        child.on("error", (err) => {
            sendDownloadStatus(url, 0, "error")
            finish({ error: "video_process_failed", detail: cleanProcessError(err.message) })
        })

        child.on("close", (code) => {
            // la ruta final es la última línea con una ruta absoluta
            const filePath = output
                .split("\n")
                .map((line) => line.trim())
                .filter((line) => line.startsWith("/") || /^[A-Za-z]:\\/.test(line))
                .pop()

            if (code !== 0 || !filePath || !doesPathExist(filePath)) {
                const detail = cleanProcessError(errorOutput || output)
                console.error("yt-dlp failed: " + detail)
                sendDownloadStatus(url, 0, "error")
                const needsFfmpeg = !ffmpegPath && /requested format is not available|audio and video formats/i.test(detail)
                finish({ error: needsFfmpeg ? "ffmpeg_missing" : "video_failed", detail })
                return
            }

            sendDownloadStatus(url, 100, "complete")
            console.info(`Downloaded video: ${url} -> ${filePath}`)
            finish({ path: filePath, folder, name: path.basename(filePath) })
        })
    })
}

export async function downloadOnlineFile({ url, selection }: { url: string; selection?: OnlineDownloadSelection }): Promise<OnlineDownloadResult> {
    const cleanUrl = (url || "").trim()
    if (!/^https?:\/\//i.test(cleanUrl)) return { error: "invalid_url" }

    // páginas de plataformas de video -> yt-dlp
    if (isVideoPageUrl(cleanUrl)) return downloadVideoPage(cleanUrl, selection)

    try {
        const response = await fetch(cleanUrl)
        if (!response.ok) return { error: "status_" + response.status }
        if (!response.body) return { error: "empty_response" }

        const contentType = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase()
        if (contentType.startsWith("text/html")) return { error: "not_direct" }

        // extension: prefer a recognized one in the URL, then the content type
        const urlPath = cleanUrl.split("?")[0]
        const { extension } = getDirectFileInfo(cleanUrl, contentType)
        if (!extension) return { error: "unknown_type" }

        // readable file name from the URL
        const rawName = decodeURIComponent(urlPath.split("/").pop() || "")
        let baseName = getValidFileName(rawName.replace(/\.[A-Za-z0-9]+$/, "")).trim()
        if (!baseName) baseName = "descarga_" + Date.now()

        const folder = getDataFolderPath("downloads")
        const targetExtension = selection?.type === "audio" ? selection.format : extension
        let filePath = path.join(folder, `${baseName}.${targetExtension}`)
        let counter = 1
        while (doesPathExist(filePath)) filePath = path.join(folder, `${baseName}-${counter++}.${targetExtension}`)

        const temporaryPath = selection?.type === "audio" ? path.join(folder, `.${path.basename(filePath, `.${targetExtension}`)}-source.${extension}`) : filePath

        const fileStream = fs.createWriteStream(temporaryPath)
        const body = Readable.fromWeb(response.body as any)
        body.pipe(fileStream)

        await new Promise<void>((resolve, reject) => {
            body.on("error", (err) => {
                fileStream.close()
                fs.unlink(temporaryPath, () => {})
                reject(err)
            })
            fileStream.on("error", (err) => {
                fs.unlink(temporaryPath, () => {})
                reject(err)
            })
            fileStream.on("finish", () => {
                fileStream.close()
                resolve()
            })
        })

        if (selection?.type === "audio") {
            const ffmpegPath = findFfmpeg()
            if (!ffmpegPath) {
                fs.unlink(temporaryPath, () => {})
                return { error: "ffmpeg_missing" }
            }

            const quality = selection.quality && [128, 192, 256, 320].includes(selection.quality) ? selection.quality : 192
            const codecArgs = selection.format === "mp3" ? ["-c:a", "libmp3lame"] : selection.format === "m4a" ? ["-c:a", "aac"] : ["-c:a", "libopus"]
            const conversion = await runYtDlp(ffmpegPath, ["-y", "-i", temporaryPath, "-vn", ...codecArgs, "-b:a", `${quality}k`, filePath])
            fs.unlink(temporaryPath, () => {})
            if (conversion.code !== 0 || !doesPathExist(filePath)) {
                fs.unlink(filePath, () => {})
                return { error: "download_failed", detail: cleanProcessError(conversion.errorOutput || conversion.output || conversion.processError || "No se pudo convertir el audio.") }
            }
        }

        console.info(`Downloaded online file: ${cleanUrl} -> ${filePath}`)
        return { path: filePath, folder, name: path.basename(filePath) }
    } catch (err: any) {
        console.error(`Online file download error: ${err.message}`)
        return { error: "download_failed", detail: cleanProcessError(err.message || "") }
    }
}

const downloading = new Set<string>()
export async function downloadMedia({ url, contentFile }: { url: string; contentFile?: any }) {
    if (!url?.startsWith("http") || url?.startsWith("blob:")) return

    if (downloading.has(url)) return
    downloading.add(url)

    const removeFromDownloading = () => downloading.delete(url)

    console.info("Downloading online media: " + url)

    const outputPath = getMediaThumbnailPath(url, contentFile)

    // Check if provider-based encryption is needed
    if (contentFile?.providerId) {
        const provider = ContentProviderFactory.getProvider(contentFile.providerId)
        if (provider?.shouldEncrypt?.(url, contentFile.pingbackUrl)) {
            const encryptionKey = provider.getEncryptionKey?.()
            if (!encryptionKey) {
                console.error(`Provider ${contentFile.providerId} requires encryption but did not provide an encryption key`)
                removeFromDownloading()
                return
            }
            encryptFile(url, outputPath, encryptionKey).finally(removeFromDownloading)
            return
        }
    }

    try {
        let downloadedSize = 0
        const totalSize = 0

        await streamDownload(url, outputPath, (chunk) => {
            downloadedSize += chunk.length
            if (totalSize > 0) sendToMain(ToMain.MEDIA_DOWNLOAD_PROGRESS, { url, progress: downloadedSize, total: totalSize, status: "downloading" })
        })

        removeFromDownloading()
        console.info(`Finished downloading file: ${url}`)
        sendToMain(ToMain.MEDIA_DOWNLOAD_PROGRESS, { url, progress: totalSize, total: totalSize, status: "complete" })
    } catch (err: any) {
        console.error(`Request error: ${err.message}`)
        sendToMain(ToMain.MEDIA_DOWNLOAD_PROGRESS, { url, progress: 0, total: 0, status: "error" })
        removeFromDownloading()
    }
}

export async function checkIfMediaDownloaded({ url, contentFile }: { url: string; contentFile?: any }) {
    if (!url?.startsWith("http")) return null
    if (downloading.has(url)) return { path: url, buffer: null, isDownloading: true }

    const outputPath = getMediaThumbnailPath(url, contentFile)
    if (!doesPathExist(outputPath)) return null

    if (contentFile?.providerId) {
        const provider = ContentProviderFactory.getProvider(contentFile.providerId)
        if (provider?.shouldEncrypt?.(url, contentFile.pingbackUrl)) {
            try {
                const protectedUrl = registerProtectedMediaFile({
                    filePath: outputPath,
                    providerId: contentFile.providerId,
                    mimeType: getMimeTypeFromContentFile(contentFile, outputPath)
                })
                return protectedUrl ? { path: outputPath, buffer: null, protectedUrl } : null
            } catch (err) {
                console.error(`Failed to prepare protected media: ${url}`, err)
                return null
            }
        }
    }

    return { path: outputPath, buffer: null }
}

function getMediaThumbnailPath(url: string, contentFile?: any) {
    // Check if provider-based encryption is needed
    if (contentFile?.providerId) {
        const provider = ContentProviderFactory.getProvider(contentFile.providerId)
        if (provider?.shouldEncrypt?.(url, contentFile.pingbackUrl)) return getProtectedPath(url)
    }

    const urlWithoutQuery = url.split("?")[0]
    const extension = path.extname(urlWithoutQuery)
    const fileName = `${filePathHashCode(url)}${extension}`
    const outputFolder = getDataFolderPath("onlineMedia")

    return path.join(outputFolder, fileName)
}

function getMimeTypeFromContentFile(contentFile: any, fallbackPath: string) {
    if (typeof contentFile?.mimeType === "string") return contentFile.mimeType
    if (contentFile?.type === "image") return "image/jpeg"
    if (contentFile?.type === "video") return "video/mp4"
    return getMimeType(fallbackPath) || "application/octet-stream"
}
