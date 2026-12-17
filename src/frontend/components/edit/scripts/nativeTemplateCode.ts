import type { Item, Template } from "../../../../types/Show"

export const NATIVE_TEMPLATE_CODE_STYLE = "top:0;left:0;width:1920px;height:1080px;"

export const NATIVE_TEMPLATE_TOKENS = ["context", "text", "title", "reference", "version", "book", "chapter", "verse", "lyrics", "number", "hymnal", "slide", "slides", "type", "group", "time", "name", "progress", "seconds", "color", "state", "background", "message", "scripture_text", "scripture_reference", "scripture_name", "scripture_book", "scripture_chapter", "scripture_verses"]

export const NATIVE_TEMPLATE_CSS_VARIABLES = ["var(--template-background-image)", "var(--template-progress)", "var(--template-color)"]
export const NATIVE_TEMPLATE_JS_SNIPPETS = ["template.values", "template.onUpdate((values) => {\n\n})", "template.onCleanup(() => {\n\n})", 'document.querySelector("")']

function plainText(value: unknown): string {
    if (Array.isArray(value)) {
        return value
            .map((entry) => (Array.isArray(entry) ? (entry[1] ?? entry[0] ?? "") : entry))
            .map((entry) => String(entry ?? "").replace(/<[^>]+>/g, ""))
            .join("\n")
    }
    return String(value ?? "").replace(/<[^>]+>/g, "")
}

export function getNativeTemplateValues(dynamicValues: { [key: string]: unknown } = {}, slideItems: Item[] = [], contextHint = "show", extraValues: { [key: string]: unknown } = {}): { values: { [key: string]: string }; dataset: { [key: string]: string } } {
    const normalized: { [key: string]: string } = {}
    Object.entries(dynamicValues || {}).forEach(([key, value]) => (normalized[key] = plainText(value)))
    Object.entries(extraValues || {}).forEach(([key, value]) => (normalized[key] = plainText(value)))

    // scripture values can arrive numbered per translation (scripture1_text, ...)
    const scriptureValue = (suffix: string) => {
        if (normalized[`scripture_${suffix}`]) return normalized[`scripture_${suffix}`]
        for (let i = 1; i <= 4; i++) {
            const numbered = normalized[`scripture${i}_${suffix}`]
            if (numbered) return numbered
        }
        return ""
    }

    const isHymnal = !!(normalized.hymnal_type || normalized.hymnal_title || normalized.hymnal_name)
    const isScripture = !isHymnal && Object.keys(normalized).some((key) => key.startsWith("scripture"))
    const context = isHymnal ? "hymnal" : isScripture ? "scripture" : contextHint

    // last-resort fallback: visible slide text, keeping line breaks per line
    const visibleText = slideItems
        .filter((item) => !item.customTemplate)
        .map((item) => (item.lines || []).map((line) => (line.text || []).map((part) => part.value || "").join("")).join("\n"))
        .filter(Boolean)
        .join("\n")

    const values = {
        ...normalized,
        context,
        text: normalized.hymnal_lyrics || scriptureValue("text") || normalized.text || visibleText,
        lyrics: normalized.hymnal_lyrics || scriptureValue("text") || normalized.lyrics || visibleText,
        title: normalized.hymnal_title || normalized.title || "",
        reference: scriptureValue("reference") || normalized.reference || "",
        version: scriptureValue("name") || normalized.version || "",
        book: scriptureValue("book") || normalized.book || "",
        chapter: scriptureValue("chapter") || normalized.chapter || "",
        verse: scriptureValue("verses") || normalized.verse || "",
        number: normalized.hymnal_number || normalized.number || "",
        hymnal: normalized.hymnal_name || scriptureValue("name") || normalized.hymnal || "",
        slide: normalized.hymnal_slide || normalized.slide || "",
        slides: normalized.hymnal_slides || normalized.slides || "",
        type: normalized.hymnal_type || normalized.type || context,
        group: normalized.group || "",
        time: normalized.time || "",
        name: normalized.name || normalized.title || "",
        progress: normalized.progress || "",
        seconds: normalized.seconds || "",
        color: normalized.color || "",
        state: normalized.state || "",
        background: normalized.background || "",
        message: normalized.message || ""
    }

    return { values, dataset: { context, type: values.type } }
}

export function getNativeTemplateSampleValues(template: Template, contextHint = "") {
    const previewContext = contextHint || (template.settings?.mode === "scripture" ? "scripture" : "show")

    if (previewContext === "timer") {
        return getNativeTemplateValues({}, template.items || [], "timer", {
            time: "05:00",
            name: template.name || "Timer",
            progress: "65",
            seconds: "300",
            color: "#35e197",
            state: "paused",
            message: "Ve concluyendo",
            slide: "1",
            slides: "1"
        })
    }

    if (previewContext === "hymnal") {
        return getNativeTemplateValues(
            {
                hymnal_lyrics: "A ti, glorioso Dios, cantamos alabanzas;\nrendímoste honor por todas tus grandezas.",
                hymnal_title: "A ti, glorioso Dios",
                hymnal_number: "005",
                hymnal_name: "Himnario Adventista",
                hymnal_slide: "2",
                hymnal_slides: "6",
                hymnal_type: "lyrics"
            },
            template.items || [],
            "hymnal"
        )
    }

    const isScripture = previewContext === "scripture"
    return getNativeTemplateValues(
        isScripture
            ? {
                  scripture_text: [["16", "Porque de tal manera amó Dios al mundo..."]],
                  scripture_reference: "Juan 3:16",
                  scripture_name: "RVR1960",
                  scripture_book: "Juan",
                  scripture_chapter: "3",
                  scripture_verses: "16"
              }
            : {},
        template.items || [],
        isScripture ? "scripture" : "show",
        { title: template.name, slide: "1", slides: "1" }
    )
}

export function buildNativeTemplateCodeItem(template: Template | null | undefined, dynamicValues: { [key: string]: unknown } = {}, slideItems: Item[] = [], contextHint = "show", extraValues: { [key: string]: unknown } = {}): Item | null {
    if (!template?.code || ![template.code.html, template.code.css, template.code.js].some((value) => value?.trim())) return null

    const { values, dataset } = getNativeTemplateValues(dynamicValues, slideItems, contextHint, extraValues)
    return {
        style: NATIVE_TEMPLATE_CODE_STYLE,
        fromTemplate: true,
        customTemplate: {
            area: "native",
            apiName: "template",
            tokens: [...new Set([...NATIVE_TEMPLATE_TOKENS, ...Object.keys(values).filter((token) => /^[A-Za-z0-9_.-]+$/.test(token))])],
            visual: {
                html: template.code.html || "",
                css: template.code.css || "",
                js: template.code.js || "",
                backgroundImage: template.settings?.backgroundPath || ""
            },
            values,
            dataset
        }
    }
}
