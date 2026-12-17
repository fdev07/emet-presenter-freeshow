import { get } from "svelte/store"
import { Main } from "../../../../types/IPC/Main"
import { requestMain, sendMain } from "../../../IPC/main"
import { activeHymn, drawerTabsData, hymnals, hymnalsCache, media, outLocked, scriptureSettings, styles, templates, outputs } from "../../../stores"
import { TemplateHelper } from "../../../utils/templates"
import { customActionActivation } from "../../actions/actions"
import { clone } from "../../helpers/array"
import { getMediaStyle, getExtension, getMediaType, getMediaLayerType } from "../../helpers/media"
import { getFirstActiveOutput, setOutput } from "../../helpers/output"
import { AudioPlayer } from "../../../audio/audioPlayer"

// ---- Template ----

export function getHymnalTemplateId() {
    return get(scriptureSettings).hymnalTemplate || "scripture"
}

// ---- Load ----

const hymnalJsonCache: { [id: string]: any[] } = {}

export async function loadHymnalData(id: string) {
    console.log("[Hymnal Debug] loadHymnalData called for ID:", id)
    if (hymnalJsonCache[id]) {
        console.log("[Hymnal Debug] Found in cache for ID:", id)
        hymnalsCache.update((c) => {
            c[id] = hymnalJsonCache[id]
            return c
        })
        return hymnalJsonCache[id]
    }

    const hymnalMeta = get(hymnals)[id]
    console.log("[Hymnal Debug] Metadata for ID:", id, "is:", hymnalMeta)
    if (!hymnalMeta?.path) {
        console.log("[Hymnal Debug] No path found for ID:", id)
        return null
    }

    try {
        console.log("[Hymnal Debug] Requesting file read for path:", hymnalMeta.path)
        const fileData = await requestMain(Main.READ_FILE, { path: hymnalMeta.path })
        console.log("[Hymnal Debug] File read response received. content exists:", !!fileData?.content)
        if (!fileData?.content) {
            console.log("[Hymnal Debug] fileData content is empty or null")
            return null
        }

        const parsed: any[] = JSON.parse(fileData.content)
        console.log("[Hymnal Debug] JSON parsed successfully. Hymns count:", parsed.length)
        hymnalJsonCache[id] = parsed

        hymnalsCache.update((c) => {
            c[id] = parsed
            return c
        })

        return parsed
    } catch (e) {
        console.error("[Hymnal] Error loading hymnal JSON:", e)
        return null
    }
}

// ---- Audio ----

// Per-directory audio file caches, keyed by directory path
const hymnsAudioFilesCache: { [dir: string]: string[] } = {}
let lastPlayedAudioPath: string | null = null

async function getHymnMp3Path(hymnNumber: string, isTrack: boolean, hymnalId: string): Promise<string | null> {
    const hymnalMeta = get(hymnals)[hymnalId]
    const dirPath = isTrack ? hymnalMeta?.tracksDir : hymnalMeta?.audioDir
    if (!dirPath) return null

    try {
        if (!hymnsAudioFilesCache[dirPath]) {
            const folderContent = await requestMain(Main.READ_FOLDER, { path: dirPath, depth: 0 })
            hymnsAudioFilesCache[dirPath] = folderContent
                ? Object.values(folderContent)
                      .filter((item: any) => !item.isFolder && item.name.toLowerCase().endsWith(".mp3"))
                      .map((item: any) => item.path)
                : []
        }

        const path = hymnsAudioFilesCache[dirPath].find((filePath) => {
            const fileName = filePath.split("/").pop() || ""
            return fileName.startsWith(hymnNumber)
        })
        return path || null
    } catch (err) {
        console.error("[Hymnal Audio] Error listing/matching audio files:", err)
        return null
    }
}

export function invalidateAudioCache(dirPath: string) {
    delete hymnsAudioFilesCache[dirPath]
}

export function stopHymnAudio() {
    if (lastPlayedAudioPath) {
        console.log("[Hymnal Audio] Stopping audio:", lastPlayedAudioPath)
        AudioPlayer.stop(lastPlayedAudioPath)
        lastPlayedAudioPath = null
    }
}

// Subscribe to outputs to automatically stop audio if hymnal slide is no longer active in output
outputs.subscribe(($outputs) => {
    if (!$outputs) return
    const registeredHymnals = get(hymnals)
    const isActive = Object.values($outputs).some((o: any) => {
        const slide = o?.out?.slide
        if (slide?.id !== "temp") return false
        const catId = slide?.categoryId || ""
        return registeredHymnals[catId] !== undefined || catId.includes("hymn") || catId.includes("himn")
    })
    if (!isActive) {
        stopHymnAudio()
    }
})

// ---- Play (mirrors playScripture exactly) ----

export async function playHymnal(forceRestart = false) {
    if (get(outLocked)) return

    const active = get(activeHymn)
    if (!active?.hymn) return

    const { hymn, hymnalId, selectedSlideIndex } = active
    const slideIndex = selectedSlideIndex ?? 0

    const slideText: string = hymn.slides?.[slideIndex] ?? ""
    if (!slideText) return

    const hymnalName = get(hymnals)[hymnalId]?.name ?? ""

    // One native template handles both title and lyric slides. The code layer
    // can branch on {{type}} / template.values.type when needed.
    const totalSlides = hymn.slides?.length ?? 1
    const isTitleSlide = slideIndex === 0 || slideIndex === totalSlides - 1
    const templateId = getHymnalTemplateId()

    const _template = new TemplateHelper(templateId)

    // Check if output already shows this hymnal
    const outputIsActive = getFirstActiveOutput()?.out?.slide?.id === "temp"
    if (!outputIsActive) {
        customActionActivation("scripture_start")
        _template.runActions()
    }

    // Build slides exactly like playScripture does
    const tempItems = _template.createSlides(1, true)[0] ?? []

    // Adapt generic templates (e.g. non-scripture templates) to support scripture dynamic values
    const textBoxes = tempItems.filter((item: any) => item && (item.type === "text" || !item.type) && item.lines)
    const hasScriptureVar = textBoxes.some((item: any) => item.lines?.some((line: any) => line.text?.some((t: any) => t.value?.includes("{scripture"))))
    if (!hasScriptureVar && textBoxes.length > 0) {
        if (textBoxes.length === 1) {
            const box = textBoxes[0]
            const existingStyle = box.lines?.[0]?.text?.[0]?.style || ""
            // Replace all lines with a single clean line so extra cleared lines
            // don't interfere with shrinkToFit font-size calculations
            box.lines = [{ align: "", text: [{ value: "{scripture_text}", style: existingStyle }] }]
        } else {
            let mainBoxIndex = -1
            let refBoxIndex = -1

            textBoxes.forEach((box: any, idx: number) => {
                const fullText =
                    box.lines
                        ?.map((line: any) => line.text?.map((t: any) => t.value || "").join("") || "")
                        .join(" ")
                        .toLowerCase() || ""
                if (fullText.includes("text") || fullText.includes("texto") || fullText.includes("body") || fullText.includes("bullet") || fullText.includes("lyrics")) {
                    mainBoxIndex = idx
                } else if (fullText.includes("title") || fullText.includes("titulo") || fullText.includes("header") || fullText.includes("cabecera") || fullText.includes("reference") || fullText.includes("referencia")) {
                    refBoxIndex = idx
                }
            })

            if (mainBoxIndex === -1 && refBoxIndex === -1) {
                mainBoxIndex = 0
                refBoxIndex = 1
            } else if (mainBoxIndex === -1) {
                mainBoxIndex = refBoxIndex === 0 ? 1 : 0
            } else if (refBoxIndex === -1) {
                refBoxIndex = mainBoxIndex === 0 ? 1 : 0
            }

            textBoxes.forEach((box: any, idx: number) => {
                const existingStyle = box.lines?.[0]?.text?.[0]?.style || ""
                if (idx === mainBoxIndex) {
                    box.lines = [{ align: "", text: [{ value: "{scripture_text}", style: existingStyle }] }]
                } else if (idx === refBoxIndex) {
                    box.lines = [{ align: "", text: [{ value: "{scripture_reference}", style: existingStyle }] }]
                } else {
                    box.lines = []
                }
            })
        }
    }

    const categoryId = hymnalId

    // Build customDynamicValues exactly as getScriptureSlidesNew does:
    // scripture_text is an array of [verseNumber, text] tuples
    const lineContent: [string, string][] = slideText.split("\n").map((line) => ["0", line])

    // On verse slides suppress the reference so templates with a header box stay clean
    const ref = isTitleSlide ? (hymn.title ?? "") : ""

    const customDynamicValues: { [key: string]: any } = {
        scripture_text: lineContent,
        scripture1_text: lineContent,
        scripture_reference: ref,
        scripture1_reference: ref,
        scripture_name: hymnalName,
        scripture1_name: hymnalName,
        scripture_book: ref,
        scripture_chapter: hymn.number ?? "",
        scripture_verses: (slideIndex + 1).toString(),
        scripture_reference_full: ref,
        scripture_reference_last: ref,
        hymnal_lyrics: slideText,
        hymnal_title: hymn.title ?? "",
        hymnal_number: String(hymn.number ?? ""),
        hymnal_name: hymnalName,
        hymnal_slide: String(slideIndex + 1),
        hymnal_slides: String(totalSlides),
        hymnal_type: isTitleSlide ? "title" : "lyrics"
    }

    const attributionString = `${hymnalName} - ${hymn.title ?? ""}`
    const slideSettings = { backgroundColor: _template.getSetting("backgroundColor") }

    // Carry the Hymnal selection explicitly so Scripture style/template
    // choices cannot override it in the output window.
    setOutput("slide", {
        id: "temp",
        templateContext: "hymnal",
        categoryId,
        tempItems,
        attributionString,
        settings: slideSettings,
        customDynamicValues,
        templateId
    })

    // Handle audio playback
    const audioMode = get(scriptureSettings).hymnalAudioMode || "lyrics"
    if (audioMode === "vocals" || audioMode === "track") {
        const isTrack = audioMode === "track"
        const mp3Path = await getHymnMp3Path(hymn.number, isTrack, hymnalId)
        if (mp3Path) {
            if (lastPlayedAudioPath !== mp3Path || forceRestart) {
                stopHymnAudio()
                console.log("[Hymnal Audio] Starting audio:", mp3Path)
                AudioPlayer.start(mp3Path, { name: hymn.title })
                lastPlayedAudioPath = mp3Path
            } else {
                console.log("[Hymnal Audio] Audio already playing:", mp3Path)
            }
        } else {
            console.warn("[Hymnal Audio] No MP3 file found for hymn number:", hymn.number, "mode:", audioMode)
            stopHymnAudio()
        }
    } else {
        stopHymnAudio()
    }

    // Template background (same as playScripture)
    const templateBackground = _template.getSetting("backgroundPath")

    if (!templateBackground) return

    const currentOutput = getFirstActiveOutput()
    const currentStyle = get(styles)[currentOutput?.style || ""] ?? {}
    const mediaStyle = getMediaStyle(get(media)[templateBackground], currentStyle)

    const extension = getExtension(templateBackground)
    const mediaType = getMediaType(extension)
    const videoType = getMediaLayerType(templateBackground, mediaStyle) || "background"
    const loop = videoType === "foreground" ? false : true
    const muted = videoType === "background" ? true : false

    setOutput("background", {
        path: templateBackground,
        type: mediaType,
        loop,
        muted,
        ...mediaStyle
    })
}

// ---- Placeholder kept for call-site compatibility ----

export function ensureDefaultHymnal() {
    // No-op: hymnals are imported by the user via "Nuevo Himnario" in the left panel
}
