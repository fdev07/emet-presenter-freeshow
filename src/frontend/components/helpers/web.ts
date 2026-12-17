import { uid } from "uid"
import { outputs, playerVideos } from "../../stores"
import { clearSlide } from "../output/clear"
import { setOutput } from "./output"

export type WebLiveData = {
    url: string
    controlContentsId?: number
    name?: string
}

// present an interactive web page on the output by mirroring the control view (streamed frames)
export function presentWebLive(data: WebLiveData) {
    if (!data.url) return

    clearSlide()
    setOutput("background", {
        id: data.url,
        url: data.url,
        type: "web",
        name: data.name || "Web",
        controlContentsId: data.controlContentsId,
        ignoreLayer: true
    })
}

// when the control webview (re)mounts it gets a fresh webContents id —
// relink any active web output to it so the mirror keeps streaming
export function relinkWebControl(url: string, contentsId: number): boolean {
    let found = false

    outputs.update((a) => {
        Object.values(a).forEach((output) => {
            const bg = output.out?.background
            if (bg?.type !== "web" || bg.url !== url) return
            bg.controlContentsId = contentsId
            found = true
        })
        return a
    })

    return found
}

export function getWebName(url: string): string {
    try {
        return new URL(url).hostname.replace(/^www\./, "")
    } catch {
        return "Web"
    }
}

// accept bare domains and search terms, not just full urls
export function normalizeWebUrl(value: string): string {
    value = value.trim()
    if (!value) return ""
    if (/^https?:\/\//i.test(value)) return value
    if (!/\s/.test(value) && /\.[a-z]{2,}(\/|$|:)/i.test(value)) return "https://" + value
    return "https://www.google.com/search?q=" + encodeURIComponent(value)
}

// web links are stored in the existing (persisted) playerVideos store with type "web",
// so they behave like the YouTube/Vimeo library (draggable cards) without extra save/sync plumbing
export function addWebLink(rawUrl: string): string {
    const url = normalizeWebUrl(rawUrl)
    if (!url) return ""

    const id = uid()
    playerVideos.update((a) => {
        a[id] = { type: "web", id: url, name: getWebName(url) } as any
        return a
    })

    return id
}
