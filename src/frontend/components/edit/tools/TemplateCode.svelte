<script lang="ts">
    import { onDestroy, tick } from "svelte"
    import type { TemplateCode } from "../../../../types/Show"
    import { activeEdit, activeShow, showsCache, templates } from "../../../stores"
    import Icon from "../../helpers/Icon.svelte"
    import { history } from "../../helpers/history"
    import { getLayoutRef } from "../../helpers/show"
    import { _show } from "../../helpers/shows"
    import { NATIVE_TEMPLATE_CSS_VARIABLES, NATIVE_TEMPLATE_JS_SNIPPETS, NATIVE_TEMPLATE_TOKENS } from "../scripts/nativeTemplateCode"

    let tab: "html" | "css" | "js" = "html"
    let loadedId = ""
    let html = ""
    let css = ""
    let js = ""
    let editor: HTMLTextAreaElement
    let saveTimeout: NodeJS.Timeout | null = null

    // editing a template directly, or (from a show) the ACTIVE SLIDE's own code
    $: isTemplateEdit = $activeEdit.type === "template"
    $: templateId = isTemplateEdit ? $activeEdit.id || "" : ""
    $: template = $templates[templateId]

    $: currentShowId = isTemplateEdit ? "" : $activeShow?.id || $activeEdit.showId || ""
    $: slideIndex = $activeEdit.slide ?? -1
    $: slideId = !isTemplateEdit && currentShowId && slideIndex > -1 ? getLayoutRef(currentShowId)[slideIndex]?.id || "" : ""
    $: editSlide = slideId && $showsCache ? _show(currentShowId).slides([slideId]).get()[0] : null
    $: fallbackTemplateId = currentShowId ? editSlide?.settings?.template || $showsCache[currentShowId]?.settings?.template || "" : ""

    $: targetKey = isTemplateEdit ? (templateId ? `template:${templateId}` : "") : slideId ? `slide:${currentShowId}:${slideId}` : ""
    $: if (targetKey && targetKey !== loadedId) load()
    $: if (!targetKey && loadedId) unload()

    function unload() {
        flushSave()
        loadedId = ""
        html = ""
        css = ""
        js = ""
    }
    $: value = tab === "html" ? html : tab === "css" ? css : js
    $: insertions = tab === "html" ? NATIVE_TEMPLATE_TOKENS.map((token) => `{{${token}}}`) : tab === "css" ? NATIVE_TEMPLATE_CSS_VARIABLES : NATIVE_TEMPLATE_JS_SNIPPETS

    function load() {
        flushSave()
        loadedId = targetKey
        const code = isTemplateEdit ? template?.code : editSlide?.code
        html = code?.html || ""
        css = code?.css || ""
        js = code?.js || ""
    }

    function updateValue(nextValue: string) {
        if (tab === "html") html = nextValue
        else if (tab === "css") css = nextValue
        else js = nextValue

        if (saveTimeout) clearTimeout(saveTimeout)
        saveTimeout = setTimeout(flushSave, 180)
    }

    function flushSave() {
        if (saveTimeout) clearTimeout(saveTimeout)
        saveTimeout = null
        if (!loadedId) return

        const code: TemplateCode = { html, css, js }

        if (loadedId.startsWith("template:")) {
            const id = loadedId.slice("template:".length)
            templates.update((allTemplates) => {
                if (!allTemplates[id]) return allTemplates
                allTemplates[id] = { ...allTemplates[id], code, modified: Date.now() }
                return allTemplates
            })
            return
        }

        // "slide:<showId>:<slideId>" -> per-slide code, with undo support
        const [, savedShowId, savedSlideId] = loadedId.split(":")
        if (!savedShowId || !savedSlideId) return

        const previous = _show(savedShowId).slides([savedSlideId]).get()[0]?.code
        history({
            id: "slideCode",
            oldData: { code: previous },
            newData: { code },
            location: { page: "edit", show: { id: savedShowId } as any, slide: savedSlideId }
        })
    }

    async function insert(valueToInsert: string) {
        if (!editor) return
        const start = editor.selectionStart ?? value.length
        const end = editor.selectionEnd ?? start
        updateValue(value.slice(0, start) + valueToInsert + value.slice(end))
        await tick()
        editor.focus()
        editor.setSelectionRange(start + valueToInsert.length, start + valueToInsert.length)
    }

    function replaceSelection(text: string) {
        const start = editor.selectionStart ?? value.length
        const end = editor.selectionEnd ?? start
        updateValue(value.slice(0, start) + text + value.slice(end))
        tick().then(() => {
            const caret = start + text.length
            editor.focus()
            editor.setSelectionRange(caret, caret)
        })
    }

    async function keydown(event: KeyboardEvent) {
        event.stopPropagation()
        if (!(event.metaKey || event.ctrlKey) || event.altKey) return

        const key = event.code.startsWith("Key") ? event.code.slice(3).toLowerCase() : event.key.toLowerCase()
        const start = editor.selectionStart ?? 0
        const end = editor.selectionEnd ?? start

        if (key === "a") {
            event.preventDefault()
            editor.setSelectionRange(0, value.length)
        } else if (key === "c" || key === "x") {
            event.preventDefault()
            if (start === end) return
            try {
                await navigator.clipboard.writeText(value.slice(start, end))
                if (key === "x") replaceSelection("")
            } catch (error) {
                console.warn("Could not write native template code to clipboard:", error)
            }
        } else if (key === "v") {
            event.preventDefault()
            try {
                replaceSelection(await navigator.clipboard.readText())
            } catch (error) {
                console.warn("Could not read native template code from clipboard:", error)
            }
        }
    }

    function paste(event: ClipboardEvent) {
        event.stopPropagation()
        const text = event.clipboardData?.getData("text/plain")
        if (text === undefined) return
        event.preventDefault()
        replaceSelection(text)
    }

    function clearCode() {
        html = ""
        css = ""
        js = ""
        flushSave()
    }

    onDestroy(flushSave)
</script>

{#if !targetKey}
    <section class="template-code">
        <header>
            <div>
                <span>CAPA DEL LIENZO</span>
                <h3>HTML · CSS · JavaScript</h3>
            </div>
        </header>
        <p class="help">Selecciona un slide para editar su código.</p>
    </section>
{:else}
<section class="template-code">
    <header>
        <div>
            <span>CAPA DEL LIENZO</span>
            <h3>{isTemplateEdit ? "HTML · CSS · JavaScript" : `Código del slide ${slideIndex + 1}`}</h3>
        </div>
        <button on:click={clearCode} title="Limpiar código"><Icon id="delete" white /></button>
    </header>

    {#if !isTemplateEdit}
        <p class="help shared">
            Este código es solo de este slide.
            {#if fallbackTemplateId}Si lo dejas vacío, se usa el de la plantilla “{$templates[fallbackTemplateId]?.name || fallbackTemplateId}”.{:else}Cada slide puede llevar el suyo.{/if}
        </p>
    {/if}

    <p class="help">Si el slide no contiene elementos visuales, el código reemplaza todo el contenido; si contiene elementos, se renderiza detrás de ellos. El fondo se configura en la pestaña Slide.</p>

    <div class="tabs">
        <button class:active={tab === "html"} on:click={() => (tab = "html")}>HTML</button>
        <button class:active={tab === "css"} on:click={() => (tab = "css")}>CSS</button>
        <button class:active={tab === "js"} on:click={() => (tab = "js")}>JS</button>
        <small>Guardado automático</small>
    </div>

    {#key tab}
        <textarea bind:this={editor} {value} spellcheck="false" aria-label="Código {tab} de la plantilla" on:keydown={keydown} on:keyup|stopPropagation on:paste={paste} on:copy|stopPropagation on:cut|stopPropagation on:input={(event) => updateValue(event.currentTarget.value)} />
    {/key}

    <div class="variables">
        {#each insertions as insertion}
            <button on:click={() => insert(insertion)}>{insertion.split("\n")[0]}</button>
        {/each}
    </div>
</section>
{/if}

<style>
    .template-code {
        min-height: 100%;
        padding: 12px;
        color: var(--text);
        background: radial-gradient(circle at 100% 0%, rgb(216 173 86 / 0.1), transparent 32%);
    }
    header,
    .tabs {
        display: flex;
        align-items: center;
    }
    header {
        justify-content: space-between;
        gap: 10px;
        margin-bottom: 8px;
    }
    header span {
        color: var(--secondary);
        font-size: 0.65rem;
        font-weight: 800;
        letter-spacing: 0.14em;
    }
    h3 {
        margin-top: 2px;
        font-size: 1rem;
    }
    header button {
        width: 34px;
        height: 34px;
        border: 1px solid var(--primary-lighter);
        border-radius: 8px;
        background: var(--primary-darker);
    }
    .help {
        margin-bottom: 12px;
        font-size: 0.76rem;
        line-height: 1.45;
        opacity: 0.62;
        white-space: normal;
    }
    .help.shared {
        padding: 7px 10px;
        border-left: 3px solid var(--secondary);
        border-radius: 4px;
        background: rgb(216 173 86 / 0.08);
        opacity: 0.85;
    }
    .tabs {
        border: 1px solid var(--primary-lighter);
        border-bottom: 0;
        border-radius: 8px 8px 0 0;
        overflow: hidden;
        background: var(--primary-darkest);
    }
    .tabs button {
        padding: 9px 12px;
        border: 0;
        border-bottom: 2px solid transparent;
        color: var(--text);
        background: transparent;
        font-weight: 750;
    }
    .tabs button.active {
        border-bottom-color: var(--secondary);
        color: var(--secondary);
        background: rgb(255 255 255 / 0.05);
    }
    .tabs small {
        margin-left: auto;
        padding-right: 10px;
        opacity: 0.45;
    }
    textarea {
        display: block;
        width: 100%;
        min-height: 360px;
        resize: vertical;
        padding: 12px;
        border: 1px solid var(--primary-lighter);
        border-radius: 0 0 8px 8px;
        outline: 0;
        color: #f4efe5;
        background: #070b12;
        font:
            0.78rem/1.55 "SFMono-Regular",
            Consolas,
            monospace;
        tab-size: 2;
    }
    textarea:focus {
        border-color: var(--secondary);
        box-shadow: inset 0 0 0 1px var(--secondary);
    }
    .variables {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin-top: 10px;
    }
    .variables button {
        padding: 5px 7px;
        border: 1px solid rgb(216 173 86 / 0.35);
        border-radius: 6px;
        color: var(--text);
        background: rgb(216 173 86 / 0.07);
        font:
            0.68rem "SFMono-Regular",
            Consolas,
            monospace;
    }
    .variables button:hover {
        border-color: var(--secondary);
    }
</style>
