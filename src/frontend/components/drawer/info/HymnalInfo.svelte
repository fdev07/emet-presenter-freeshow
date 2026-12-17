<script lang="ts">
    import { activeHymn, outputs, scriptureSettings, styles, templates, activePage, activeEdit, hymnals } from "../../../stores"
    import T from "../../helpers/T.svelte"
    import { clone } from "../../helpers/array"
    import { history } from "../../helpers/history"
    import { getFirstActiveOutput, setTemplateStyle } from "../../helpers/output"
    import InputRow from "../../input/InputRow.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import MaterialFilePicker from "../../inputs/MaterialFilePicker.svelte"
    import MaterialPopupButton from "../../inputs/MaterialPopupButton.svelte"
    import Media from "../../output/layers/Media.svelte"
    import Textbox from "../../slide/Textbox.svelte"
    import Zoomed from "../../slide/Zoomed.svelte"
    import { addProjectItem } from "../../../converters/project"
    import { TemplateHelper } from "../../../utils/templates"

    // background — use title or lyrics template based on selected slide
    $: styleId = getFirstActiveOutput($outputs)?.style || ""
    $: outputStyle = $styles[styleId]

    $: selectedSlideIndex = $activeHymn?.selectedSlideIndex ?? 0
    $: totalSlides = $activeHymn?.hymn?.slides?.length ?? 1
    $: isTitleSlide = selectedSlideIndex === 0 || selectedSlideIndex === totalSlides - 1

    $: templateId = $scriptureSettings.hymnalTemplate || "scripture"

    $: template = $templates[templateId] || {}
    $: templateBackground = template.settings?.backgroundPath
    $: background = template.settings?.backgroundColor || outputStyle?.background || "#000000"

    // Create and merge preview slides exactly like playHymnal / Output.svelte
    $: currentOutputSlides = (() => {
        if (!$activeHymn?.hymn?.slides?.length) return []
        const slideIndex = $activeHymn.selectedSlideIndex ?? 0
        const slideText = $activeHymn.hymn.slides[slideIndex] ?? ""

        const _template = new TemplateHelper(templateId)
        const tempItems = _template.createSlides(1, true)[0] ?? []

        // Adapt generic templates (e.g. non-scripture templates)
        const textBoxes = tempItems.filter((item: any) => item && (item.type === "text" || !item.type) && item.lines)
        const hasScriptureVar = textBoxes.some((item: any) => item.lines?.some((line: any) => line.text?.some((t: any) => t.value?.includes("{scripture"))))
        if (!hasScriptureVar && textBoxes.length > 0) {
            if (textBoxes.length === 1) {
                const box = textBoxes[0]
                const existingStyle = box.lines?.[0]?.text?.[0]?.style || ""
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

        const lineContent: [string, string][] = slideText.split("\n").map((line) => ["0", line])
        const ref = isTitleSlide ? ($activeHymn.hymn.title ?? "") : ""
        const hymnalName = $hymnals[$activeHymn.hymnalId]?.name ?? ""

        const customDynamicValues = {
            scripture_text: lineContent,
            scripture1_text: lineContent,
            scripture_reference: ref,
            scripture1_reference: ref,
            scripture_name: hymnalName,
            scripture1_name: hymnalName,
            scripture_book: ref,
            scripture_chapter: $activeHymn.hymn.number ?? "",
            scripture_verses: (slideIndex + 1).toString(),
            scripture_reference_full: ref,
            scripture_reference_last: ref,
            hymnal_lyrics: slideText,
            hymnal_title: $activeHymn.hymn.title ?? "",
            hymnal_number: String($activeHymn.hymn.number ?? ""),
            hymnal_name: hymnalName,
            hymnal_slide: String(slideIndex + 1),
            hymnal_slides: String(totalSlides),
            hymnal_type: isTitleSlide ? "title" : "lyrics"
        }

        const mergedItems = setTemplateStyle({ id: "temp", tempItems, customDynamicValues, templateId, templateContext: "hymnal" } as any, outputStyle, tempItems, getFirstActiveOutput($outputs)?.id || "", customDynamicValues)

        return mergedItems
    })()

    function setTemplateSettings(key: string, value: any) {
        if (!templateId) return
        let settings = template.settings || {}
        settings[key] = value
        let newData = { key: "settings", data: clone(settings) }
        history({ id: "UPDATE", newData, oldData: { id: templateId }, location: { page: "edit", id: "template_settings", override: templateId } })
    }

    function convertToShow() {
        if (!$activeHymn || !$activeHymn.hymn) return
        const layout = $activeHymn.hymn.slides.map((text: string, i: number) => ({
            id: "hymn_slide_" + i,
            data: { items: [{ type: "text", text: text }] }
        }))

        let showData = {
            id: "hymn_" + $activeHymn.hymn.number,
            name: $activeHymn.hymn.title,
            type: "show",
            settings: { activeLayout: layout }
        }
        addProjectItem(showData as any)
    }
</script>

<div class="scroll split scripture" style="padding-bottom: 46px;">
    <Zoomed style="width: 100%;" {background}>
        {#if $activeHymn}
            {#if templateBackground}
                <Media path={templateBackground} videoData={{ paused: false, muted: true, loop: true }} mirror />
            {/if}

            {#each currentOutputSlides as item}
                <Textbox {item} {outputStyle} ref={{ id: "scripture" }} templateIdOverride={templateId} templateContextOverride="hymnal" />
            {/each}
        {/if}
    </Zoomed>

    <!-- settings -->
    <div class="settings border">
        <div class="template-label">Plantilla del himnario</div>
        <InputRow style={templateBackground ? "" : "margin-bottom: 10px;"}>
            <MaterialPopupButton id="hymnal_template" label="info.template" value={templateId} name={$templates[templateId]?.name} popupId="select_template" icon="templates" data={{ previewContext: "hymnal" }} on:change={(e) => scriptureSettings.update((s) => ({ ...s, hymnalTemplate: e.detail }))} allowEmpty={false} />
            {#if templateId && $templates[templateId]}
                <MaterialButton
                    title="titlebar.edit"
                    icon="edit"
                    on:click={() => {
                        activeEdit.set({ type: "template", id: templateId, items: [] })
                        activePage.set("edit")
                    }}
                />
            {/if}
        </InputRow>

        <!-- Template background quick edit (for currently previewed template) -->
        {#if templateBackground}
            <InputRow style="margin-bottom: 10px;border-left: 4px solid var(--primary-lighter);">
                <MaterialFilePicker label="edit.background_media" value={templateBackground} filter={{ name: "Media files", extensions: ["mp4", "mov", "webm", "png", "jpg", "jpeg"] }} on:change={(e) => setTemplateSettings("backgroundPath", e.detail)} />
            </InputRow>
        {/if}

        <MaterialButton variant="outlined" icon="slide" title="new.show_convert [Ctrl+N]" on:click={convertToShow}>
            <T id="new.show_convert" />
        </MaterialButton>
    </div>
</div>

<style>
    .scroll {
        display: flex;
        flex-direction: column;
        flex: 1;
        overflow-y: auto;
        overflow-x: hidden;
    }

    div.scroll :global(.zoomed) {
        height: initial !important;
    }

    .settings {
        display: flex;
        flex-direction: column;
        padding: 10px;
        flex: 1;
    }
    .template-label {
        font-size: 0.72em;
        font-weight: bold;
        text-transform: uppercase;
        opacity: 0.5;
        letter-spacing: 0.05em;
        margin-bottom: 3px;
        margin-top: 4px;
    }
</style>
