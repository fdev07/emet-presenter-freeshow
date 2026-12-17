import { outputs } from "../../stores"
import { clearSlide } from "../output/clear"
import { setOutput } from "./output"

export type CanvaLiveData = {
    designId: string
    slug?: string
    name?: string
    pageCount?: number
    thumbnail?: string
}

// present the live Canva embed (animations included) as an output background
export function presentCanvaLive(data: CanvaLiveData) {
    if (!data.designId) return

    clearSlide()
    setOutput("background", {
        id: data.designId,
        slug: data.slug || "",
        type: "canva",
        name: data.name || "Canva",
        page: 1,
        pageCount: data.pageCount,
        ignoreLayer: true
    })
}

// supports full share links (with the public slug), plain design links & bare design ids
export function parseCanvaUrl(value: string): { designId: string; slug: string } | null {
    value = value.trim()
    if (!value) return null

    const match = value.match(/design\/([A-Za-z0-9_-]+)(?:\/([A-Za-z0-9_-]+))?/)
    if (match?.[1]) {
        let slug = match[2] || ""
        if (["view", "edit", "watch"].includes(slug)) slug = ""
        return { designId: match[1], slug }
    }

    // bare design id
    if (/^[A-Za-z0-9_-]{8,}$/.test(value) && !value.includes("http")) return { designId: value, slug: "" }

    return null
}

/**
 * Changes the page of active Canva embed backgrounds through the outputs store,
 * so the output windows & previews navigate (with animations) in sync.
 * Returns true if a Canva background was found.
 */
export function canvaNavigateBackground(delta: number, outputId?: string, path?: string): boolean {
    let found = false

    outputs.update((a) => {
        Object.entries(a).forEach(([id, output]) => {
            if (outputId && id !== outputId) return

            const bg = output.out?.background
            if (bg?.type !== "canva") return
            if (path && (bg.path || bg.id) !== path) return

            found = true
            const max = bg.pageCount || Infinity
            bg.page = Math.min(max, Math.max(1, (bg.page || 1) + delta))
        })
        return a
    })

    return found
}
