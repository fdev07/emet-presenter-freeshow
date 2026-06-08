<script lang="ts">
    import { createEventDispatcher } from "svelte"
    import { clearAudio } from "../../../audio/audioFading"
    import { activeTimers, dictionary, isFadingOut, isTimelinePlaying, labelsDisabled, media, outLocked, outputCache, outputs, overlayTimers, playingAudio, playingMetronome, styles, timelineRecordingAction, linkedOutputs } from "../../../stores"
    import { presentationControllersKeysDisabled } from "../../../utils/shortcuts"
    import Icon from "../../helpers/Icon.svelte"
    import { getMediaLayerType } from "../../helpers/media"
    import { getActiveOutputs, getOutputContent, isOutCleared } from "../../helpers/output"
    import T from "../../helpers/T.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import { clearAll, clearBackground, clearOverlays, clearSlide, clearSlideOutput, clearTimers, restoreOutput } from "../clear"
    import { translateText } from "../../../utils/language"

    let hoverBgList = false
    let hoverSlideList = false
    let hoverOverlayList = false
    let hoverTimerList = false

    let hoverTimeoutBg: NodeJS.Timeout | null = null
    let hoverTimeoutSlide: NodeJS.Timeout | null = null
    let hoverTimeoutOverlay: NodeJS.Timeout | null = null
    let hoverTimeoutTimer: NodeJS.Timeout | null = null

    function setHoverBg(value: boolean) {
        if (hoverTimeoutBg) clearTimeout(hoverTimeoutBg)
        if (value) {
            hoverBgList = true
        } else {
            hoverTimeoutBg = setTimeout(() => {
                hoverBgList = false
            }, 300)
        }
    }

    function setHoverSlide(value: boolean) {
        if (hoverTimeoutSlide) clearTimeout(hoverTimeoutSlide)
        if (value) {
            hoverSlideList = true
        } else {
            hoverTimeoutSlide = setTimeout(() => {
                hoverSlideList = false
            }, 300)
        }
    }

    function setHoverOverlay(value: boolean) {
        if (hoverTimeoutOverlay) clearTimeout(hoverTimeoutOverlay)
        if (value) {
            hoverOverlayList = true
        } else {
            hoverTimeoutOverlay = setTimeout(() => {
                hoverOverlayList = false
            }, 300)
        }
    }

    function setHoverTimer(value: boolean) {
        if (hoverTimeoutTimer) clearTimeout(hoverTimeoutTimer)
        if (value) {
            hoverTimerList = true
        } else {
            hoverTimeoutTimer = setTimeout(() => {
                hoverTimerList = false
            }, 300)
        }
    }

    $: activeBgOutputs = Object.entries($outputs)
        .map(([id, out]) => ({ id, ...out }))
        .filter((out) => out.enabled && out.active && !out.stageOutput && out.out?.background && !$linkedOutputs[out.id])

    $: activeSlideOutputs = Object.entries($outputs)
        .map(([id, out]) => ({ id, ...out }))
        .filter((out) => out.enabled && out.active && !out.stageOutput && out.out?.slide && !$linkedOutputs[out.id])

    $: activeOverlayOutputs = Object.entries($outputs)
        .map(([id, out]) => ({ id, ...out }))
        .filter((out) => out.enabled && out.active && !out.stageOutput && (out.out?.overlays?.length || out.out?.effects?.length) && !$linkedOutputs[out.id])

    $: activeTimerOutputs = Object.entries($outputs)
        .map(([id, out]) => ({ id, ...out }))
        .filter((out) => out.enabled && out.active && !out.stageOutput && (out.out?.transition || $overlayTimers[out.id]) && !$linkedOutputs[out.id])

    export let autoChange: any
    export let activeClear: any

    $: audioCleared = !Object.keys($playingAudio).length && !$playingMetronome
    $: allCleared = isOutCleared(null, $outputs) && audioCleared
    $: if (allCleared) autoChange = true

    let enableRestore = false
    let restoreTimeout: NodeJS.Timeout | null = null
    $: if ($outputCache) {
        enableRestore = false
        if (restoreTimeout) clearTimeout(restoreTimeout)
        restoreTimeout = setTimeout(() => (enableRestore = true), 1000)
    }
    $: if (!allCleared) {
        enableRestore = false
        outputCache.set(null)
    }

    // ACTIONS

    const clearActions = {
        background: () => clearBackground(),
        slide: () => clearSlide(),
        overlays: () => clearOverlays(),
        audio: () => clearAudio("", { clearPlaylist: true, commonClear: true }),
        nextTimer: () => clearTimers()
    }

    function clear(key: string) {
        if ($outLocked || !clearActions[key]) return
        autoChange = true

        clearActions[key]()

        if (key === "nextTimer") key = "next_timer"
        timelineRecordingAction.set({ id: "clear_" + key })
    }

    let dispatch = createEventDispatcher()
    function openPreview(key: string) {
        if (activeClear === key) {
            autoChange = true
            return
        }

        autoChange = false
        dispatch("update", key)
    }

    $: outputContent = getOutputContent("", $outputs)

    $: backgroundCleared = isOutCleared("background", $outputs)
    $: outputId = getActiveOutputs($outputs, true, true, true)[0] || ""
    $: output = $outputs[outputId] || {}
    $: outputStyle = $styles[output.style || ""] || {}
    $: canDisplayStyleBG = !outputStyle.clearStyleBackgroundOnText || (!output.out?.slide && !output.out?.background)
    $: styleBackground = backgroundCleared && !$outLocked && outputStyle.backgroundImage && canDisplayStyleBG
    $: outBackground = output.out?.background || {}
    $: backgroundData = $media[outBackground.path || ""] || {}

    $: isScripture = outputContent?.id === "temp"
    $: isMetronome = $playingMetronome && !Object.keys($playingAudio).length
    $: isTimer = !output.out?.transition && !Object.values($overlayTimers).find((a) => a.outputId === outputId) && Object.keys($activeTimers).length

    $: slideCleared = isOutCleared("slide", $outputs)

    $: effectsCleared = isOutCleared("effects", $outputs, true)
    $: overlayCleared = isOutCleared("overlays", $outputs, true)
    $: lockedOverlay = !overlayCleared && isOutCleared("overlays", $outputs, false)

    $: slideTimerCleared = [isOutCleared("transition", $outputs), !!$overlayTimers, !!$activeTimers][0]

    // audio fade out
    let audioIcon = "audio"
    $: if ($isFadingOut) startAudioIcon()
    else audioIcon = isMetronome ? "metronome" : "audio"
    function startAudioIcon() {
        audioIcon = "volume"
        setTimeout(() => {
            if (!$isFadingOut) return
            audioIcon = "volume_down"

            setTimeout(() => {
                if (!$isFadingOut) return
                audioIcon = "volume_off"

                setTimeout(() => {
                    if (!$isFadingOut) return
                    startAudioIcon()
                }, 1000)
            }, 400)
        }, 400)
    }
</script>

<div class="clear" data-title={translateText("guide_description.output_clear", $dictionary)}>
    <span>
        {#if allCleared && $outputCache && $outputCache?.slide?.type !== "ppt"}
            <MaterialButton style="padding: 0.42em 0.8em;" class="clearAll" disabled={$outLocked || !enableRestore} title="preview.restore_output" on:click={restoreOutput}>
                <Icon id="reset" size={1.2} white />
                {#if !$labelsDisabled}<T id="preview.restore_output" />{/if}
            </MaterialButton>
        {:else}
            <MaterialButton style="padding: 0.42em 0.8em;" class="clearAll" disabled={$outLocked || allCleared} title="clear.all [esc]" on:click={() => clearAll(true)} red>
                {#if $isTimelinePlaying}<span class="faded" data-title={translateText("popup.timeline")}><Icon id="timeline" white /></span>{/if}
                <Icon id="clear" size={1.2} white />
                {#if !$labelsDisabled}<T id="clear.all" />{/if}
            </MaterialButton>
        {/if}
    </span>

    <span class="group">
        {#if outputContent?.type !== "pdf" && outputContent?.type !== "ppt"}
            <div class="combinedButton dropdown-container" on:mouseenter={() => setHoverBg(true)} on:mouseleave={() => setHoverBg(false)}>
                <MaterialButton style="padding: 0.3em 0.6em;{styleBackground ? 'opacity: 0.5;cursor: default;' : ''}" disabled={($outLocked || backgroundCleared) && !styleBackground} title={$outLocked || backgroundCleared ? "" : "clear.background [F1]"} on:click={() => clear("background")} red>
                    <Icon id="image" size={1.2} white />
                </MaterialButton>
                {#if !allCleared}
                    <MaterialButton style="padding: {activeClear === 'background' ? 0 : 2}px !important;min-height: 15px;" isActive={activeClear === "background"} disabled={backgroundCleared} on:click={() => openPreview("background")} title="preview.background">
                        {#if activeClear === "background"}
                            <Icon style="opacity: 0.8;" id="expand" size={0.7} white />
                        {/if}
                    </MaterialButton>
                {/if}
                {#if hoverBgList && activeBgOutputs.length > 1}
                    <div class="output-dropdown" on:mouseenter={() => setHoverBg(true)} on:mouseleave={() => setHoverBg(false)}>
                        {#each activeBgOutputs as output}
                            <button on:click={() => { clearBackground(output.id); setHoverBg(false); }}>
                                <span class="output-name">{output.name}</span>
                            </button>
                        {/each}
                    </div>
                {/if}
            </div>
        {/if}

        {#if getMediaLayerType(outBackground.path || "", backgroundData) !== "foreground" || !slideCleared}
            <div class="combinedButton dropdown-container" on:mouseenter={() => setHoverSlide(true)} on:mouseleave={() => setHoverSlide(false)}>
                <MaterialButton style="padding: 0.3em 0.6em;" disabled={$outLocked || slideCleared} title="clear.slide  [F2]" on:click={() => clear("slide")} red>
                    <!-- PDFs are visually the background layer as it is toggled by the style "Background" layer, but it behaves as a slide in the code -->
                    <!-- display recording icon here if a slide recoring is playing -->
                    <Icon id={isScripture ? "scripture" : outputContent?.type === "pdf" ? "image" : "slide"} size={1.2} white />
                </MaterialButton>
                {#if !allCleared}
                    <MaterialButton style="padding: {activeClear === 'slide' ? 0 : 2}px !important;min-height: 15px;" isActive={activeClear === "slide"} disabled={slideCleared} on:click={() => openPreview("slide")} title="preview.slide">
                        {#if activeClear === "slide"}
                            <Icon style="opacity: 0.8;" id="expand" size={0.7} white />
                        {/if}
                    </MaterialButton>
                {/if}
                {#if hoverSlideList && activeSlideOutputs.length > 1}
                    <div class="output-dropdown" on:mouseenter={() => setHoverSlide(true)} on:mouseleave={() => setHoverSlide(false)}>
                        {#each activeSlideOutputs as output}
                            <button on:click={() => { clearSlideOutput(output.id); setHoverSlide(false); }}>
                                <span class="output-name">{output.name}</span>
                            </button>
                        {/each}
                    </div>
                {/if}
            </div>
        {/if}

        <div class="combinedButton dropdown-container" on:mouseenter={() => setHoverOverlay(true)} on:mouseleave={() => setHoverOverlay(false)}>
            <MaterialButton style="padding: 0.3em 0.6em;{lockedOverlay ? 'opacity: 0.5;cursor: default;' : ''}" disabled={$outLocked || (overlayCleared && effectsCleared)} title={lockedOverlay ? "" : "clear.overlays [F3]"} on:click={() => clear("overlays")} red>
                <Icon id="overlays" size={1.2} white />
            </MaterialButton>
            {#if !allCleared}
                <MaterialButton style="padding: {activeClear === 'overlays' ? 0 : 2}px !important;min-height: 15px;" isActive={activeClear === "overlays"} disabled={overlayCleared} on:click={() => openPreview("overlays")} title="preview.overlays">
                    {#if activeClear === "overlays"}
                        <Icon style="opacity: 0.8;" id="expand" size={0.7} white />
                    {/if}
                </MaterialButton>
            {/if}
            {#if hoverOverlayList && activeOverlayOutputs.length > 1}
                <div class="output-dropdown" on:mouseenter={() => setHoverOverlay(true)} on:mouseleave={() => setHoverOverlay(false)}>
                    {#each activeOverlayOutputs as output}
                        <button on:click={() => { clearOverlays(output.id); setHoverOverlay(false); }}>
                            <span class="output-name">{output.name}</span>
                        </button>
                    {/each}
                </div>
            {/if}
        </div>

        <div class="combinedButton">
            <MaterialButton style="padding: 0.3em 0.6em;" disabled={$outLocked || audioCleared} title="clear.audio [F4]" on:click={() => clear("audio")} red>
                <Icon id={audioIcon} size={1.2} white />
            </MaterialButton>
            {#if !allCleared}
                <MaterialButton style="padding: {activeClear === 'audio' ? 0 : 2}px !important;min-height: 15px;" isActive={activeClear === "audio"} disabled={audioCleared} on:click={() => openPreview("audio")} title="preview.audio">
                    {#if activeClear === "audio"}
                        <Icon style="opacity: 0.8;" id="expand" size={0.7} white />
                    {/if}
                </MaterialButton>
            {/if}
        </div>

        {#if outputContent?.type !== "pdf"}
            <div class="combinedButton dropdown-container" on:mouseenter={() => setHoverTimer(true)} on:mouseleave={() => setHoverTimer(false)}>
                <MaterialButton style="padding: 0.3em 0.6em;{isTimer ? 'opacity: 0.9;' : ''}" disabled={$outLocked || (slideTimerCleared && activeClear !== "nextTimer")} title="{isTimer ? 'actions.stop_timers' : `clear.${Object.keys($overlayTimers).length ? 'timer' : 'nextTimer'}`}{presentationControllersKeysDisabled() ? ' [F5]' : ''}" on:click={() => (isTimer ? activeTimers.set([]) : clear("nextTimer"))} red>
                    <Icon id={isTimer ? "timer" : "clock"} size={1.2} white />
                </MaterialButton>
                {#if !allCleared}
                    <MaterialButton style="padding: 2px !important;min-height: 15px;" isActive={activeClear === "nextTimer"} disabled={slideTimerCleared && activeClear !== "nextTimer"} on:click={() => openPreview("nextTimer")} title="preview.nextTimer">
                        {#if activeClear === "nextTimer"}
                            <Icon style="opacity: 0.8;" id="expand" size={0.7} white />
                        {/if}
                    </MaterialButton>
                {/if}
                {#if hoverTimerList && activeTimerOutputs.length > 1}
                    <div class="output-dropdown" on:mouseenter={() => setHoverTimer(true)} on:mouseleave={() => setHoverTimer(false)}>
                        {#each activeTimerOutputs as output}
                            <button on:click={() => { clearTimers(output.id); setHoverTimer(false); }}>
                                <span class="output-name">{output.name}</span>
                            </button>
                        {/each}
                    </div>
                {/if}
            </div>
        {/if}
    </span>
</div>

<style>
    .clear {
        display: flex;
        flex-direction: column;
    }

    :global(.clearAll) {
        width: 100%;
    }

    .faded {
        position: absolute;
        left: 10px;
        opacity: 0.4;
        display: flex;
        align-items: center;
    }

    .group {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
    }
    .group :global(button) {
        flex-grow: 1;
        /* height: 40px; */

        border-radius: 0;
    }
    .clear :global(button:disabled) {
        background-color: var(--primary) !important;
    }
    .group :global(button.isActive) {
        border: none !important;
        border-right: 1px solid var(--primary-lighter) !important;
        border-left: 1px solid var(--primary-lighter) !important;
    }

    .combinedButton {
        display: flex;
        flex-direction: column;
        flex-grow: 1;
    }
    .combinedButton :global(button:last-child) {
        padding: 5px !important;
    }

    .dropdown-container {
        position: relative;
    }
    .output-dropdown {
        position: absolute;
        top: 100%;
        left: 0;
        width: 100%;
        box-sizing: border-box;
        background: rgba(20, 20, 28, 0.85); /* premium glassmorphism */
        backdrop-filter: blur(16px);
        -webkit-backdrop-filter: blur(16px);
        border: 1px solid rgba(255, 255, 255, 0.08);
        border-radius: 0 0 8px 8px; /* round only bottom corners to attach cleanly to the tab */
        box-shadow: 0 10px 30px rgba(0, 0, 0, 0.5), 0 1px 3px rgba(255, 255, 255, 0.05);
        display: flex;
        flex-direction: column;
        z-index: 1000;
        margin-top: 0; /* sits flush */
        padding: 4px;
        animation: fadeInDown 0.15s cubic-bezier(0.16, 1, 0.3, 1);
    }
    /* Pseudo-element to bridge any hover margin transition smoothly */
    .output-dropdown::before {
        content: '';
        position: absolute;
        top: -6px;
        left: 0;
        right: 0;
        height: 6px;
        background: transparent;
    }
    @keyframes fadeInDown {
        from {
            opacity: 0;
            transform: translateY(-8px);
        }
        to {
            opacity: 1;
            transform: translateY(0);
        }
    }
    .output-dropdown button {
        background: none;
        border: none;
        color: rgba(255, 255, 255, 0.75);
        padding: 8px 12px;
        text-align: left;
        cursor: pointer;
        width: 100%;
        font-size: 0.85em;
        font-weight: 500;
        border-radius: 6px;
        display: flex;
        align-items: center;
        transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
    }
    .output-dropdown button:hover {
        background-color: rgba(255, 255, 255, 0.08);
        color: white;
        transform: translateX(4px);
    }
    .output-name {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        flex-grow: 1;
    }
</style>
