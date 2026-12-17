<script lang="ts">
    import { onDestroy, onMount } from "svelte"
    import type { OutData } from "../../../../types/Output"
    import type { Item, Template } from "../../../../types/Show"
    import { activeEdit, activePage, activeTimers, outputs, scriptureSettings, selected, special, templates, timers } from "../../../stores"
    import { getAccess } from "../../../utils/profile"
    import Icon from "../../helpers/Icon.svelte"
    import T from "../../helpers/T.svelte"
    import Button from "../../inputs/Button.svelte"
    import MaterialPopupButton from "../../inputs/MaterialPopupButton.svelte"
    import PreviewOutput from "../../output/preview/PreviewOutput.svelte"
    import TimerPreview from "../../slide/views/Timer.svelte"
    import { getFirstActiveOutput } from "../../helpers/output"
    import { DEFAULT_TIMER_CSS, DEFAULT_TIMER_HTML, DEFAULT_TIMER_JS, TIMER_PRESENTATION_ITEM_STYLE, type TimerTemplateDefinition } from "../timers/timerTemplate"

    const timerAccess = getAccess("timers")
    $: isReadOnly = timerAccess.global === "read"

    let previewTimerId = ""
    $: selectedTimerId = $selected.id === "global_timer" ? $selected.data[0]?.id || "" : ""
    $: if (selectedTimerId && $timers[selectedTimerId]) previewTimerId = selectedTimerId
    $: if (!previewTimerId || !$timers[previewTimerId]) previewTimerId = getFirstTimerId()
    $: previewTimer = previewTimerId ? $timers[previewTimerId] : null

    $: availableTemplates = Object.entries($templates).filter(([, template]) => template && template.settings?.mode !== "text")
    $: configuredTimerTemplateId = $scriptureSettings.timerTemplate || $special.activeTimerNativeTemplateId || ""
    $: activeTemplateId = $templates[configuredTimerTemplateId] ? configuredTimerTemplateId : availableTemplates[0]?.[0] || ""
    $: activeTemplate = $templates[activeTemplateId]
    $: activeVisual = getTemplateVisual(activeTemplate)

    $: previewItem = previewTimer
        ? ({
              type: "timer",
              style: TIMER_PRESENTATION_ITEM_STYLE,
              timer: {
                  ...previewTimer,
                  id: previewTimerId,
                  visual: activeVisual,
                  presentationMode: hasCode(activeTemplate),
                  presentationDuration: Math.max(1, Math.abs((previewTimer.start ?? 300) - (previewTimer.end ?? 0)))
              }
          } as Item)
        : null
    $: previewOutputId = getFirstActiveOutput($outputs)?.id || ""
    $: previewOutOverride = previewItem
        ? ({
              slide: {
                  id: "quick_timer_preview",
                  type: "quick_timer",
                  index: 0,
                  tempItems: [previewItem],
                  templateId: activeTemplateId
              }
          } as OutData)
        : null

    let today = new Date()
    const timerInterval = setInterval(() => (today = new Date()), 500)

    onMount(migrateTimerTemplates)
    onDestroy(() => clearInterval(timerInterval))

    function getFirstTimerId() {
        return Object.entries($timers).sort(([, a], [, b]) => (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER) || (a.name || "").localeCompare(b.name || ""))[0]?.[0] || ""
    }

    function hasCode(template: Template | undefined) {
        return !!template?.code && [template.code.html, template.code.css, template.code.js].some((value) => value?.trim())
    }

    function getTemplateVisual(template: Template | undefined) {
        return {
            html: template?.code?.html || DEFAULT_TIMER_HTML,
            css: template?.code?.css || DEFAULT_TIMER_CSS,
            js: template?.code?.js || DEFAULT_TIMER_JS,
            backgroundImage: template?.settings?.backgroundPath || ""
        }
    }

    function selectTemplate(templateId: string) {
        if (!$templates[templateId]) return
        scriptureSettings.update((data) => ({ ...data, timerTemplate: templateId }))
        // Keep the former local field in sync while older saved profiles still
        // exist, but the synced module setting above is now authoritative.
        special.update((data) => ({ ...data, activeTimerNativeTemplateId: templateId }))
    }

    function editTemplate() {
        if (!activeTemplateId) return
        activeEdit.set({ type: "template", id: activeTemplateId, items: [] })
        activePage.set("edit")
    }

    function migrateTimerTemplates() {
        if ($special.nativeTimerTemplatesMigrated) {
            if (!$scriptureSettings.timerTemplate && activeTemplateId) selectTemplate(activeTemplateId)
            else if (!activeTemplateId && availableTemplates[0]) selectTemplate(availableTemplates[0][0])
            return
        }

        const storedLegacyTemplates: Record<string, TimerTemplateDefinition> = $special.timerTemplates || {}
        const legacyTemplates: Record<string, TimerTemplateDefinition> = Object.keys(storedLegacyTemplates).length ? storedLegacyTemplates : { default: { name: "Emet Timer", html: DEFAULT_TIMER_HTML, css: DEFAULT_TIMER_CSS, js: DEFAULT_TIMER_JS, backgroundImage: "" } }
        const migrationMap: Record<string, string> = {}

        templates.update((nativeTemplates) => {
            Object.entries(legacyTemplates).forEach(([legacyId, legacyTemplate]) => {
                let nativeId = `timer_${legacyId}`
                let suffix = 2
                while (nativeTemplates[nativeId]) nativeId = `timer_${legacyId}_${suffix++}`

                nativeTemplates[nativeId] = {
                    name: legacyTemplate.name || "Timer",
                    color: null,
                    category: null,
                    settings: { mode: "item", backgroundPath: legacyTemplate.backgroundImage || "", backgroundColor: "#000000" },
                    code: {
                        html: legacyTemplate.html || DEFAULT_TIMER_HTML,
                        css: legacyTemplate.css || DEFAULT_TIMER_CSS,
                        js: legacyTemplate.js || DEFAULT_TIMER_JS
                    },
                    items: [],
                    modified: Date.now()
                }
                migrationMap[legacyId] = nativeId
            })
            return nativeTemplates
        })

        const migratedActiveId = migrationMap[$special.activeTimerTemplateId] || Object.values(migrationMap)[0] || Object.keys($templates)[0] || ""
        special.update((data) => ({ ...data, nativeTimerTemplatesMigrated: true, timerTemplateMigrationMap: migrationMap, activeTimerNativeTemplateId: migratedActiveId }))
        if (migratedActiveId) scriptureSettings.update((data) => ({ ...data, timerTemplate: migratedActiveId }))
    }

    let allPaused = false
    $: if ($activeTimers?.length > 1) allPaused = $activeTimers.every((activeTimer) => activeTimer.paused)
    function actionOnAllTimers(value: boolean) {
        activeTimers.update((allTimers) => allTimers.map((activeTimer) => ({ ...activeTimer, paused: value })))
    }
</script>

<main>
    <div class="panel-scroll">
        <header class="panel-heading">
            <div>
                <span class="eyebrow">PLANTILLA NATIVA</span>
                <h2>{activeTemplate?.name || "Timer"}</h2>
            </div>
            <button class="icon-button" disabled={isReadOnly || !activeTemplateId} on:click={editTemplate} title="Editar plantilla"><Icon id="edit" size={1} white /></button>
        </header>

        <div class="preview-shell">
            <div class="preview-screen">
                {#if previewItem && previewOutputId}
                    <PreviewOutput outputId={previewOutputId} outOverride={previewOutOverride} />
                {:else if previewItem}
                    <TimerPreview item={previewItem} id={previewTimerId} {today} />
                {:else}
                    <div class="no-timer"><T id="empty.timers" /></div>
                {/if}
            </div>
            <span class="live-dot"><i />VISTA EN VIVO</span>
            {#if previewTimer}<span class="preview-name">{previewTimer.name || "Timer"}</span>{/if}
        </div>

        <section class="template-picker">
            <div class="template-row">
                <MaterialPopupButton id="timer-native-template" label="info.template" value={activeTemplateId} name={activeTemplate?.name || ""} popupId="select_template" icon="templates" data={{ previewContext: "timer" }} disabled={isReadOnly} on:change={(event) => selectTemplate(event.detail)} />
                <button class="icon-button" disabled={isReadOnly || !activeTemplateId} on:click={editTemplate} title="Abrir en el editor de plantillas"><Icon id="code" white /></button>
            </div>
            <p>La misma plantilla nativa se puede editar visualmente y con HTML, CSS y JavaScript.</p>
        </section>
    </div>

    {#if $activeTimers?.length > 1}
        <div class="all-controls">
            <Button on:click={() => actionOnAllTimers(!allPaused)} center dark>
                <Icon id={allPaused ? "play" : "pause"} white={allPaused} size={1.2} right />
                {#key allPaused}<T id={allPaused ? "media.play" : "actions.pause_timers"} />{/key}
            </Button>
        </div>
    {/if}
</main>

<style>
    main {
        height: 100%;
        display: flex;
        flex-direction: column;
        overflow: hidden;
        background: radial-gradient(circle at 92% 2%, rgb(216 173 86 / 0.1), transparent 35%), var(--primary);
    }
    .panel-scroll {
        flex: 1;
        overflow-y: auto;
        padding: 16px;
    }
    .panel-heading,
    .template-row {
        display: flex;
        align-items: center;
    }
    .panel-heading {
        justify-content: space-between;
        padding: 2px 2px 13px;
    }
    .eyebrow {
        color: var(--secondary);
        font-size: 0.68rem;
        font-weight: 800;
        letter-spacing: 0.13em;
        text-transform: uppercase;
    }
    h2 {
        margin-top: 3px;
        color: var(--text);
        font-size: 1.3rem;
    }
    .icon-button {
        display: grid;
        place-items: center;
        flex: 0 0 36px;
        width: 36px;
        height: 36px;
        padding: 0;
        border: 1px solid var(--primary-lighter);
        border-radius: 9px;
        color: var(--text);
        background: var(--primary-darker);
    }
    .preview-shell {
        position: relative;
        overflow: hidden;
        aspect-ratio: 16 / 9;
        margin-bottom: 14px;
        border: 1px solid var(--primary-lighter);
        border-radius: 12px;
        background: #000;
    }
    .preview-screen {
        position: absolute;
        inset: 0;
    }
    .live-dot,
    .preview-name {
        position: absolute;
        bottom: 8px;
        z-index: 2;
        padding: 4px 7px;
        border-radius: 999px;
        background: rgb(0 0 0 / 0.7);
        font-size: 0.58rem;
        font-weight: 800;
        letter-spacing: 0.08em;
    }
    .live-dot {
        right: 8px;
        color: #65e6a1;
    }
    .live-dot i {
        display: inline-block;
        width: 6px;
        height: 6px;
        margin-right: 5px;
        border-radius: 50%;
        background: currentColor;
    }
    .preview-name {
        left: 8px;
    }
    .no-timer {
        height: 100%;
        display: grid;
        place-items: center;
        opacity: 0.5;
    }
    .template-picker {
        padding: 12px;
        border: 1px solid var(--primary-lighter);
        border-radius: 11px;
        background: rgb(7 11 18 / 0.45);
    }
    .template-row {
        gap: 7px;
    }
    .template-row :global(.textfield) {
        min-width: 0;
        flex: 1;
        overflow: hidden;
        border-radius: 8px;
    }
    .template-picker p {
        margin-top: 7px;
        white-space: normal;
        font-size: 0.72rem;
        line-height: 1.4;
        opacity: 0.55;
    }
    .all-controls {
        padding: 8px;
        border-top: 1px solid var(--primary-lighter);
    }
</style>
