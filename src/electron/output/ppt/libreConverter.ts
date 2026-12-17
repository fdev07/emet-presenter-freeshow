import { execFile } from "child_process"
import fs from "fs"
import os from "os"
import path from "path"
import { promisify } from "util"
import { ToMain } from "../../../types/IPC/ToMain"
import { sendToMain } from "../../IPC/main"
import { openURL } from "../../IPC/responsesMain"
import { getDataFolderPath, selectFilesDialog } from "../../utils/files"

const execFileAsync = promisify(execFile)
const POWERPOINT_EXPORT_TIMEOUT = 180_000

const POWERPOINT_PDF_SCRIPT = [
    "on run argv",
    "set inputPath to item 1 of argv",
    "set outputPath to item 2 of argv",
    "set inputHfsPath to (POSIX file inputPath as alias) as text",
    'tell application "Microsoft PowerPoint"',
    "set openedPresentation to missing value",
    "set shouldClose to true",
    "repeat with candidatePresentation in presentations",
    "try",
    "set candidatePath to full name of candidatePresentation as text",
    "if candidatePath is inputPath or candidatePath is inputHfsPath then",
    "set openedPresentation to candidatePresentation",
    "set shouldClose to false",
    "exit repeat",
    "end if",
    "end try",
    "end repeat",
    "try",
    "if openedPresentation is missing value then",
    "open POSIX file inputPath",
    "set openedPresentation to active presentation",
    "end if",
    "save openedPresentation in POSIX file outputPath as save as PDF",
    "if shouldClose then close openedPresentation saving no",
    "on error errorMessage number errorNumber",
    "if openedPresentation is not missing value and shouldClose then",
    "try",
    "close openedPresentation saving no",
    "end try",
    "end if",
    "error errorMessage number errorNumber",
    "end try",
    "end tell",
    "return outputPath",
    "end run"
]

function getSofficePath(): string {
    const defaultPaths: Record<string, string[]> = {
        win32: [path.join(process.env.PROGRAMFILES || "C:\\Program Files", "LibreOffice", "program", "soffice.exe"), path.join(process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)", "LibreOffice", "program", "soffice.exe")],
        darwin: ["/Applications/LibreOffice.app/Contents/MacOS/soffice"],
        linux: ["/usr/bin/soffice", "/usr/bin/libreoffice"]
    }

    const standardPaths = defaultPaths[process.platform] || []
    for (const p of standardPaths) {
        if (fs.existsSync(p)) return p
    }

    return "soffice"
}

function getPowerPointPath(): string | null {
    if (process.platform !== "darwin") return null

    const paths = ["/Applications/Microsoft PowerPoint.app", path.join(os.homedir(), "Applications", "Microsoft PowerPoint.app")]
    return paths.find((appPath) => fs.existsSync(appPath)) || null
}

type PowerPointImportMode = "images" | "pdf"

export function libreConvert(data: { type: string; importMode?: PowerPointImportMode }) {
    if (data.type !== "powerpoint") return

    const files = selectFilesDialog("", { name: "PowerPoint", extensions: ["ppt", "pptx"] }, false)
    if (!files.length) return

    const pptPath = files[0]
    const outputFolder = getDataFolderPath("imports", "PowerPoint")
    const rawName = path.basename(pptPath, path.extname(pptPath))
    // LibreOffice preserves the source basename when exporting. Using the same
    // name here also supports presentations whose names contain spaces or
    // platform-specific characters.
    const pdfPath = path.join(outputFolder, rawName + ".pdf")

    convertPptToPdf(pptPath, pdfPath, outputFolder, data.importMode || "images")
}

async function convertPptToPdf(inputPath: string, outputPath: string, outputFolder: string, importMode: PowerPointImportMode) {
    sendToMain(ToMain.ALERT, "popup.importing")

    const powerPointPath = getPowerPointPath()
    let powerPointError: unknown = null

    if (powerPointPath) {
        try {
            removePreviousOutput(outputPath)
            await exportWithPowerPoint(inputPath, outputPath)
            assertPdfCreated(outputPath, "Microsoft PowerPoint")
            finishImport(outputPath, importMode, "toast.powerpoint_pdf_exported")
            return
        } catch (err) {
            powerPointError = err
            console.error("Microsoft PowerPoint PDF export failed; retrying with LibreOffice:", err)
            sendToMain(ToMain.TOAST, "toast.powerpoint_pdf_fallback")
        }
    }

    try {
        removePreviousOutput(outputPath)
        await exportWithLibreOffice(inputPath, outputFolder)
        assertPdfCreated(outputPath, "LibreOffice")
        finishImport(outputPath, importMode, "toast.libreoffice_pdf_exported")
    } catch (err: any) {
        console.error("PowerPoint PDF conversion failed:", { powerPointError, libreOfficeError: err })

        if (err.code === "ENOENT") {
            sendToMain(ToMain.ALERT, powerPointPath ? "error.powerpoint_pdf_engines_failed" : "error.libreoffice_not_found")
            setTimeout(() => openURL("https://www.libreoffice.org/download/download-libreoffice/"), 500)
            return
        }

        sendToMain(ToMain.ALERT, powerPointError ? "error.powerpoint_pdf_engines_failed" : "error.powerpoint_pdf_conversion")
    }
}

async function exportWithPowerPoint(inputPath: string, outputPath: string) {
    const args = POWERPOINT_PDF_SCRIPT.flatMap((line) => ["-e", line])
    args.push(inputPath, outputPath)

    await execFileAsync("/usr/bin/osascript", args, { timeout: POWERPOINT_EXPORT_TIMEOUT })
}

async function exportWithLibreOffice(inputPath: string, outputFolder: string) {
    await execFileAsync(getSofficePath(), ["--headless", "--convert-to", "pdf", "--outdir", outputFolder, inputPath], { timeout: POWERPOINT_EXPORT_TIMEOUT })
}

function removePreviousOutput(outputPath: string) {
    if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath)
}

function assertPdfCreated(outputPath: string, engine: string) {
    if (!fs.existsSync(outputPath)) throw new Error(`${engine} did not create the PDF file`)

    const stats = fs.statSync(outputPath)
    if (!stats.isFile() || stats.size === 0) throw new Error(`${engine} created an empty PDF file`)
}

function finishImport(outputPath: string, importMode: PowerPointImportMode, toast: string) {
    const channel = importMode === "pdf" ? "pdf_project" : "pdf"
    sendToMain(ToMain.TOAST, toast)
    sendToMain(ToMain.IMPORT2, { channel, data: [outputPath] })
}
