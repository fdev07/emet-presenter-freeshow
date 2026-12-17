<script lang="ts">
    import { get } from "svelte/store"
    import { OUTPUT } from "../../../../types/Channels"
    import { send } from "../../../utils/request"
    import { activePage, activeStyle, audioChannelsData, linkedOutputs, outputs, playerVideos, selected, settingsTab, styles, templates, toggleOutputEnabled, showsCache, media, videosTime, videosData } from "../../../stores"
    import { translateText } from "../../../utils/language"
    import { openDrawer } from "../../edit/scripts/edit"
    import Icon from "../../helpers/Icon.svelte"
    import T from "../../helpers/T.svelte"
    import { clone, keysToID, sortByName, sortObject } from "../../helpers/array"
    import { getMediaType, getExtension, getMediaLayerType, getMediaStyle } from "../../helpers/media"
    import { defaultLayers, getOutputResolution, startStreaming, stopStreaming, setOutput, sendTimerToOutputById } from "../../helpers/output"
    import { bindSlidesToOutput, getLayoutRef } from "../../helpers/show"
    import { clearSlideOutput } from "../clear"
    import { updateOut } from "../../helpers/showActions"
    import { _show } from "../../helpers/shows"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import PreviewOutput from "./PreviewOutput.svelte"

    // ── SWAP STATE ──────────────────────────────────────────────────────────
    let swapSourceId: string | null = null

    // ── LINK STATE (clone/mirror) ────────────────────────────────────────────
    // $linkedOutputs is the shared store: { childId → parentId }
    // Propagation happens inside setOutput (output.ts) → zero lag, same frame.

    let linkSourceId: string | null = null

    function handleLinkClick(outputId: string) {
        const current = get(linkedOutputs)

        // If this output IS already a child → unlink it
        if (current[outputId]) {
            const { [outputId]: _, ...rest } = current
            linkedOutputs.set(rest)
            linkSourceId = null

            import("../clear").then(({ clearOutput }) => clearOutput(outputId))
            return
        }

        // If we already selected this output as parent → cancel
        if (linkSourceId === outputId) {
            linkSourceId = null
            return
        }

        // First click → mark as link source (the PARENT)
        if (linkSourceId === null) {
            linkSourceId = outputId
            return
        }

        // Second click → outputId becomes the CHILD of linkSourceId
        const parentId = linkSourceId
        const childId = outputId
        linkSourceId = null

        // Guard: prevent cycles
        let cursor: string | undefined = parentId
        while (cursor) {
            if (cursor === childId) return // cycle detected
            cursor = current[cursor]
        }

        // Register the link
        linkedOutputs.set({ ...current, [childId]: parentId })

        // Apply initial linked state
        applyLinkedState(parentId, childId)
    }

    // ── NATIVE CLONE / WEBRTC CLONE ──
    function isYouTubePlayer(outputId: string): boolean {
        const bg = get(outputs)[outputId]?.out?.background
        if (!bg || bg.type !== "player") return false
        return get(playerVideos)[bg.id]?.type === "youtube" || get(playerVideos)[bg.id]?.type === "vimeo"
    }

    function applyLinkedState(parentId: string, childId: string, sourceMediaId?: string) {
        const currentOutputs = get(outputs)
        const parentOutput = currentOutputs[parentId]
        if (!parentOutput) return

        const useNativeMacCapture = isYouTubePlayer(parentId) && navigator.userAgent.includes("Mac")

        import("../../../IPC/main").then(({ requestMain }) => {
            import("../../../../types/IPC/Main").then(({ Main }) => {
                requestMain(Main.GET_WINDOWS).then((windows) => {
                    // Normal window ID for local media (WebRTC)
                    const parentWindow = windows.find((w: any) => w.outputId === parentId)
                    // WebContents ID for YouTube (WebRTC internal Chrome compositor)
                    const parentWebContents = windows.find((w: any) => w.outputId === parentId + "_webcontents")

                    if (parentWindow) {
                        clearSlideOutput(childId)
                        setOutput("overlays", null, false, childId, true)

                        outputs.update((a) => {
                            if (a[childId]) {
                                a[childId].out = {
                                    background: {
                                        id: useNativeMacCapture && parentWebContents ? parentWebContents.id : parentWindow.id,
                                        type: "screen",
                                        cloneSourceId: sourceMediaId,
                                        muted: true,
                                        loop: false,
                                        ignoreLayer: true
                                    }
                                }
                            }
                            return a
                        })
                    } else {
                        console.error("Could not find parent window ID for clone", parentId)
                    }
                })
            })
        })
    }

    // ── REACTIVE: auto-propagate when parent's background changes ──
    // When the parent output changes its background (e.g. user drags new YT video),
    // the child should automatically mirror it using the native capture if needed.
    $: {
        const linked = $linkedOutputs
        const allOutputs = $outputs
        Object.entries(linked).forEach(([childId, parentId]) => {
            const parentBg = allOutputs[parentId]?.out?.background
            const childBg = allOutputs[childId]?.out?.background

            if (!parentBg) return

            const isYT = parentBg.type === "player" && ($playerVideos[parentBg.id]?.type === "youtube" || $playerVideos[parentBg.id]?.type === "vimeo")
            const useNativeMacCapture = isYT && navigator.userAgent.includes("Mac")
            // We use standard "screen" WebRTC type, but we'll feed it the webcontents ID later
            const expectedType = "screen"

            // We need to re-apply if the type is wrong OR if the parent's media changed
            // We'll use childBg.cloneSourceId to track the parent's current media ID
            if (childBg?.type !== expectedType || childBg?.cloneSourceId !== parentBg.id) {
                applyLinkedState(parentId, childId, parentBg.id)
            }
        })
    }

    function handleSwapClick(outputId: string) {
        if (swapSourceId === null) {
            swapSourceId = outputId
            return
        }
        if (swapSourceId === outputId) {
            swapSourceId = null
            return
        }

        const srcId = swapSourceId
        const dstId = outputId
        swapSourceId = null

        const currentOutputs = get(outputs)
        const srcOutput = currentOutputs[srcId]
        const dstOutput = currentOutputs[dstId]
        if (!srcOutput || !dstOutput) return

        // ── Approach: swap the PHYSICAL WINDOW POSITIONS (Electron bounds) ──
        // The videos keep playing in their own BrowserWindow.
        // We just move each window to the other's screen position → zero reload, zero pause.

        const srcBounds = srcOutput.bounds
        const dstBounds = dstOutput.bounds
        const srcScreen = srcOutput.screen ?? null
        const dstScreen = dstOutput.screen ?? null

        if (srcBounds && dstBounds) {
            // Move windows to swapped positions via Electron IPC
            send(OUTPUT, ["UPDATE_BOUNDS"], { id: srcId, bounds: dstBounds })
            send(OUTPUT, ["UPDATE_BOUNDS"], { id: dstId, bounds: srcBounds })

            // Keep the outputs store in sync (bounds + screen metadata)
            outputs.update((a) => {
                if (a[srcId]) {
                    a[srcId].bounds = clone(dstBounds)
                    a[srcId].screen = dstScreen
                }
                if (a[dstId]) {
                    a[dstId].bounds = clone(srcBounds)
                    a[dstId].screen = srcScreen
                }
                return a
            })
        } else {
            // Fallback: no bounds known → classic content swap with runtime state preserved
            const currentTimes = get(videosTime)
            const srcTime = currentTimes[srcId] ?? 0
            const dstTime = currentTimes[dstId] ?? 0

            const vData = get(videosData)
            const srcVData = vData[srcId] || {}
            const dstVData = vData[dstId] || {}

            outputs.update((a) => {
                const srcOut = clone(a[srcId]?.out ?? {})
                const dstOut = clone(a[dstId]?.out ?? {})

                if (srcOut.background) {
                    srcOut.background.startAt = srcTime
                    if (srcVData.muted !== undefined) srcOut.background.muted = srcVData.muted
                    if (srcVData.volume !== undefined) srcOut.background.volume = srcVData.volume
                    if (srcVData.loop !== undefined) srcOut.background.loop = srcVData.loop
                }
                if (dstOut.background) {
                    dstOut.background.startAt = dstTime
                    if (dstVData.muted !== undefined) dstOut.background.muted = dstVData.muted
                    if (dstVData.volume !== undefined) dstOut.background.volume = dstVData.volume
                    if (dstVData.loop !== undefined) dstOut.background.loop = dstVData.loop
                }

                if (a[srcId]) a[srcId].out = dstOut
                if (a[dstId]) a[dstId].out = srcOut
                return a
            })
        }
    }

    export let disableTransitions = false

    // export let resolution: Resolution
    $: outs = sortObject(sortByName(keysToID($outputs).filter((a) => a.enabled)), "stageOutput")

    // ── Sync link map to Electron main process whenever it changes ──
    // Removed: we now use WebRTC screen capture, so IPC propagation is not needed.
    // hide from preview if omre than one output is "enabled", and no non hidden output is "active"
    $: if (outs.length > 1 && !keysToID($outputs).filter((a) => outs.find(({ id }) => a.id === id) && !a.active && !a.hideFromPreview).length) outs = outs.filter((a) => !a.hideFromPreview)

    let fullscreen = false
    let fullscreenId = ""
    function toggleFullscreen(e: any) {
        // open output style settings
        if (e.target.closest(".icons")) {
            if (e.target.closest(".muted")) {
                openDrawer("audio")
                return
            }

            const outputId = e.target.closest(".outputPreview")?.id
            const output = $outputs[outputId]
            activeStyle.set(output?.style || "")
            settingsTab.set("styles")
            activePage.set("settings")
            return
        }

        if (!e.target.closest(".multipleOutputs") || e.target.closest("button")) return

        if (fullscreen) {
            fullscreen = false
            return
        }

        const clickedOutput = e.target.closest(".previewOutput")?.id
        if (!clickedOutput) return

        fullscreen = true
        fullscreenId = clickedOutput

        currentResolution()
    }

    $: if ($toggleOutputEnabled) {
        disableTransitions = true
        setTimeout(() => {
            toggleOutputEnabled.set(false)
            disableTransitions = false
        }, 500)
    }

    let resolution: any = {}
    function currentResolution() {
        resolution = getOutputResolution(fullscreenId, $outputs, true)
    }

    function toFraction(x: number, tolerance = 0) {
        if (x === 0) return "0/1"
        if (x < 0) x = -x
        if (!tolerance) tolerance = 0.0001
        let num = 1
        let den = 1

        iterate()
        return `${num}/${den}`

        function iterate() {
            var R = num / den
            if (Math.abs((R - x) / x) < tolerance) return

            if (R < x) num++
            else den++
            iterate()
        }
    }

    // function handleKeydown(e: KeyboardEvent) {
    //     if (e.key === "Enter" || e.key === " ") {
    //         e.preventDefault()
    //         toggleFullscreen(e)
    //     } else if (e.key === "Escape" && fullscreen) {
    //         e.preventDefault()
    //         fullscreen = false
    //     }
    // }

    $: slideId = outs[0]?.out?.slide?.id || ""
    $: isScriptureOutput = slideId === "temp" || _show(slideId).get("reference")?.type === "scripture"

    // drag-and-drop: bind slide to output
    const SLIDE_DROP_IDS = new Set(["slide", "media", "player", "show", "global_timer"])
    let dragOverOutputId: string | null = null
    function isDroppable(outputId: string) {
        return !$outputs[outputId]?.stageOutput && $linkedOutputs[outputId] === undefined
    }
    function handleDragOver(e: DragEvent, outputId: string) {
        if (!SLIDE_DROP_IDS.has($selected.id || "") || !isDroppable(outputId)) return
        e.preventDefault()
        dragOverOutputId = outputId
    }
    function handleDragLeave(e: DragEvent, outputId: string) {
        const related = e.relatedTarget as HTMLElement | null
        if (related?.closest(`#${outputId}`)) return
        if (dragOverOutputId === outputId) dragOverOutputId = null
    }
    function handleDrop(e: DragEvent, outputId: string) {
        dragOverOutputId = null
        if (!SLIDE_DROP_IDS.has($selected.id || "") || !isDroppable(outputId)) return
        e.preventDefault()
        e.stopPropagation()

        if ($selected.id === "media") {
            const file = $selected.data[0]
            if (!file) return

            let path = file.path
            let type = file.type || getMediaType(getExtension(path))
            const currentOutputStyle = $styles[$outputs[outputId]?.style || ""]
            const currentMediaStyle = getMediaStyle($media[path], currentOutputStyle)
            let videoType = getMediaLayerType(path, currentMediaStyle)
            let loop = file.contentProvider || videoType === "foreground" ? false : true
            let muted = videoType === "background" ? true : false

            if (videoType === "foreground") {
                clearSlideOutput(outputId)
            }

            setOutput("background", { path, type, loop, muted, startAt: 0, ...currentMediaStyle, ignoreLayer: videoType === "foreground" }, false, outputId)
        } else if ($selected.id === "player") {
            const videoRid = $selected.data[0]
            if (!videoRid) return
            clearSlideOutput(outputId)
            setOutput("background", { id: videoRid, type: "player", muted: false, loop: false, startAt: 0, ignoreLayer: true }, false, outputId)
        } else if ($selected.id === "global_timer") {
            const timerRef = $selected.data[0]
            if (!timerRef?.id) return
            sendTimerToOutputById(timerRef.id, { outputId })
        } else if ($selected.id === "slide") {
            const slideItem = $selected.data[0]
            if (!slideItem) return
            const { index, showId } = slideItem
            const activeLayout = $showsCache[showId]?.settings?.activeLayout || ""
            const slideRef = getLayoutRef(showId)

            setOutput("slide", { id: showId, layout: activeLayout, index, line: 0 }, false, outputId)
            updateOut(showId, index, slideRef, true, outputId)
        } else if ($selected.id === "show") {
            const showItem = $selected.data[0]
            if (!showItem) return
            const showId = showItem.id
            const showType = showItem.type || "show"

            if (showType === "show") {
                const activeLayout = $showsCache[showId]?.settings?.activeLayout || ""
                const slideRef = getLayoutRef(showId)
                const firstEnabledIndex = slideRef.findIndex((a) => !a.data.disabled)
                const idx = firstEnabledIndex >= 0 ? firstEnabledIndex : 0

                setOutput("slide", { id: showId, layout: activeLayout, index: idx, line: 0 }, false, outputId)
                updateOut(showId, idx, slideRef, true, outputId)
            } else if (showType === "image" || showType === "video") {
                const currentOutputStyle = $styles[$outputs[outputId]?.style || ""]
                const currentMediaStyle = getMediaStyle($media[showId], currentOutputStyle)
                let videoType = getMediaLayerType(showId, currentMediaStyle)
                let loop = showItem.loop || videoType === "foreground" ? false : true
                let muted = showItem.muted || videoType === "background" ? true : false

                if (videoType === "foreground") {
                    clearSlideOutput(outputId)
                }

                setOutput("background", { path: showId, type: showType, loop, muted, startAt: 0, ...currentMediaStyle, ignoreLayer: videoType === "foreground" }, false, outputId)
            } else if (showType === "player") {
                // showId IS the rid (internal UID) - that's what playerVideos is keyed by
                // showItem.data?.id would be the raw YouTube/Vimeo ID which is WRONG
                clearSlideOutput(outputId)
                setOutput("background", { id: showId, type: "player", muted: false, loop: false, startAt: 0, ignoreLayer: true }, false, outputId)
            } else if (showType === "overlay") {
                setOutput("overlays", showId, false, outputId, true)
            } else if (showType === "pdf") {
                import("pdfjs-dist")
                    .then(async ({ getDocument, GlobalWorkerOptions }) => {
                        GlobalWorkerOptions.workerSrc = "./assets/pdf.worker.min.mjs"
                        const loadingTask = getDocument(encodeFilePath(showId))
                        const pdfDoc = await loadingTask.promise
                        const pages = pdfDoc.numPages
                        loadingTask.destroy()
                        setOutput("slide", { type: "pdf", id: showId, page: 0, pages, name: showItem.name }, false, outputId)
                    })
                    .catch(() => {
                        setOutput("slide", { type: "pdf", id: showId, page: 0, pages: 1, name: showItem.name }, false, outputId)
                    })
            } else if (showType === "audio") {
                import("../../../audio/audioPlayer").then(({ AudioPlayer }) => {
                    AudioPlayer.start(showId, { name: showItem.name })
                })
            } else if (showType === "camera" || showType === "screen" || showType === "ndi") {
                setOutput("background", { id: showId, type: showType }, false, outputId)
            }
        }
    }
</script>

<!-- aspect-ratio: {resolution?.width || 1920}/{resolution?.height || 1080}; -->
<!-- on:keydown={handleKeydown} -->
<!-- role="button"
tabindex="0"
aria-label={fullscreen ? "Exit fullscreen preview" : "Toggle fullscreen preview"} -->
<div on:click={toggleFullscreen} class="multipleOutputs" class:multiple={outs.length > 1} class:fullscreen style={fullscreen ? "width: 100%;height: 100%;" : "width: calc(100% - 6px);"} role="none">
    {#if fullscreen}
        <MaterialButton class="hide" style="z-index: 2;opacity: 1;inset-inline-end: 10px;" title="actions.close" on:click={() => (fullscreen = false)}>
            <Icon id="close" size={1.2} white />
        </MaterialButton>

        <span class="resolution">
            <p><b><T id="screen.width" />:</b> {resolution?.width || 0} <T id="screen.pixels" /></p>
            <p><b><T id="screen.height" />:</b> {resolution?.height || 0} <T id="screen.pixels" /></p>
            {#if resolution?.width && resolution?.height}
                <p><b><T id="settings.aspect_ratio" />:</b> {Number((resolution.width / resolution.height).toFixed(2))} ({toFraction(resolution.width / resolution.height)})</p>
            {/if}
        </span>
    {/if}

    {#each outs as output}
        {@const style = $styles[output.style || ""] || {}}
        {@const layers = Array.isArray(style.layers) ? style.layers : clone(defaultLayers)}
        {@const styleTemplate = isScriptureOutput ? style.templateScripture : style.template}
        {@const isMuted = $audioChannelsData[output.id]?.isMuted}

        <div id={output.id} class="outputPreview output_button context #output_preview" class:drop-target={!fullscreen && dragOverOutputId === output.id} on:dragover={(e) => handleDragOver(e, output.id)} on:dragleave={(e) => handleDragLeave(e, output.id)} on:drop={(e) => handleDrop(e, output.id)} style={fullscreen ? (fullscreenId === output.id ? "display: contents;" : "opacity: 0;position: absolute;") : outs.length > 1 ? `border: 2px solid ${output?.color};width: 50%;` : "display: contents;"}>
            <PreviewOutput outputId={output.id} {disableTransitions} disabled={outs.length > 1 && !fullscreen && !output?.active} {fullscreen} />

            <!-- LIVE -->
            {#if output.webrtcData?.url}
                <div class="live" style="{output.webrtcData?.streaming ? 'background-color: #b60707;' : ''};">
                    <MaterialButton style="padding: 2px 3px;min-height: 0;" on:click={() => (output.webrtcData?.streaming ? stopStreaming(output.id, true) : startStreaming(output.id))} title={output.webrtcData?.streaming ? "output.stop_streaming" : "output.start_streaming"}>
                        {translateText(output.webrtcData?.streaming ? "output.is_live" : "output.go_live")}
                    </MaterialButton>
                </div>
            {/if}

            <!-- SWAP + LINK BUTTONS (bottom-right) -->
            {#if !output.stageOutput && outs.length > 1 && !fullscreen}
                <div class="action-btns">
                    <!-- SWAP BUTTON -->
                    <button class="action-btn swap-btn" class:swap-active={swapSourceId === output.id} class:swap-pending={swapSourceId !== null && swapSourceId !== output.id} title={swapSourceId === output.id ? "Clic en otro output para intercambiar" : swapSourceId !== null ? "Intercambiar con este output" : "Intercambiar contenido de outputs"} on:click|stopPropagation={() => handleSwapClick(output.id)}>
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M7 16V4m0 0L3 8m4-4l4 4" />
                            <path d="M17 8v12m0 0l4-4m-4 4l-4-4" />
                        </svg>
                    </button>

                    <!-- LINK / CLONE BUTTON -->
                    {#if $linkedOutputs[output.id] !== undefined}
                        <span style="background-color: #8b5cf6; color: white; padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: bold; margin-right: 6px; pointer-events: none;">Enlazado</span>
                    {/if}
                    <button
                        class="action-btn link-btn"
                        class:link-parent={linkSourceId === output.id}
                        class:link-child={$linkedOutputs[output.id] !== undefined}
                        class:link-pending={linkSourceId !== null && linkSourceId !== output.id && !$linkedOutputs[output.id]}
                        title={$linkedOutputs[output.id] ? `Clonar activo (padre: ${$outputs[$linkedOutputs[output.id]]?.name || $linkedOutputs[output.id]}). Clic para desconectar` : linkSourceId === output.id ? "Clic en otro output para hacerlo clon de este" : linkSourceId !== null ? "Convertir este output en clon del padre seleccionado" : "Clonar (mirror): convierte otro output en clon de este"}
                        on:click|stopPropagation={() => handleLinkClick(output.id)}
                    >
                        <!-- Chain-link icon -->
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                            {#if $linkedOutputs[output.id] !== undefined}
                                <!-- linked child: show broken link to indicate "click to unlink" -->
                                <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                                <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                                <line x1="4" y1="20" x2="20" y2="4" />
                            {:else}
                                <!-- unlinked: show full chain link -->
                                <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                                <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                            {/if}
                        </svg>
                    </button>
                </div>
            {/if}

            <!-- icons -->
            {#if !fullscreen && (layers.length < 3 || styleTemplate || isMuted)}
                <div class="icons">
                    <!-- active layers -->
                    {#if !layers.includes("background")}
                        <div class="icon" data-title={translateText("<b>output.disabled_layers:</b> preview.background")}>
                            <Icon id="media_off" size={0.8} white />
                        </div>
                    {/if}
                    {#if !layers.includes("slide")}
                        <div class="icon" data-title={translateText("<b>output.disabled_layers:</b> preview.slide")}>
                            <Icon id="shows_off" size={0.8} white />
                        </div>
                    {/if}
                    {#if !layers.includes("overlays")}
                        <div class="icon" data-title={translateText("<b>output.disabled_layers:</b> preview.overlays")}>
                            <Icon id="overlays_off" size={0.8} white />
                        </div>
                    {/if}

                    <!-- style template -->
                    {#if styleTemplate && $templates[styleTemplate]}
                        {#if layers.length < 3}<div class="divider"></div>{/if}

                        <div class="icon" data-title={`<b>${translateText(`settings.override${isScriptureOutput ? "_scripture" : ""}_with_template`)}</b>:<br>${$templates[styleTemplate].name}`}>
                            <Icon id="templates" size={0.8} white />
                        </div>
                    {/if}

                    <!-- muted -->
                    {#if isMuted}
                        {#if layers.length < 3 || styleTemplate}<div class="divider"></div>{/if}

                        <div class="icon muted" data-title={translateText("output.mute")}>
                            <Icon id="muted" size={0.8} white />
                        </div>
                    {/if}
                </div>
            {/if}
        </div>
    {/each}
</div>

<style>
    .multipleOutputs {
        display: flex;
        flex-wrap: wrap;
        /* this is changed in electron v31 (chromium) */
        height: fit-content;
        /* height: 100%; */

        /* width: calc(50% - 0.5px); */
        /* margin-top: 1px;
        gap: 1px; */
    }
    /*
    .multipleOutputs.multiple:not(.fullscreen) :global(.zoomed) {
        width: 50% !important;
    }
    */

    .fullscreen {
        position: fixed;
        justify-content: center;
        background-color: var(--primary-darkest);
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        /* border: 4px solid var(--secondary); */
        z-index: 5500;
    }

    .resolution {
        position: absolute;
        bottom: 10px;
        inset-inline-end: 10px;

        color: var(--text);
        font-size: 0.85em;
        line-height: 1.1em;
        text-align: end;
        display: flex;
        flex-direction: column;
        gap: 5px;
        padding: 10px 12px;
        transition: opacity ease-in-out 0.2s;

        border-radius: 6px;
        border: 2px solid var(--primary-lighter);
        background-color: var(--primary-darker);
        opacity: 0.7;

        z-index: 30;
    }
    .resolution:hover {
        opacity: 0;
    }
    .resolution p {
        display: flex;
        gap: 5px;
        justify-content: space-between;
    }

    .outputPreview {
        position: relative;
    }

    /* ── ACTION BUTTONS CONTAINER (bottom-right) ───────────────── */
    .action-btns {
        position: absolute;
        bottom: 6px;
        right: 6px;
        z-index: 20;

        display: flex;
        flex-direction: row;
        gap: 4px;

        opacity: 0;
        transition: opacity 0.2s ease;
    }
    .outputPreview:hover .action-btns {
        opacity: 1;
    }
    /* Always show if any button has an active/special state */
    .outputPreview:has(.swap-active) .action-btns,
    .outputPreview:has(.swap-pending) .action-btns,
    .outputPreview:has(.link-parent) .action-btns,
    .outputPreview:has(.link-child) .action-btns,
    .outputPreview:has(.link-pending) .action-btns {
        opacity: 1;
    }

    /* ── SHARED BUTTON BASE ─────────────────────────────────────── */
    .action-btn {
        width: 26px;
        height: 26px;
        padding: 0;
        border-radius: 6px;
        cursor: pointer;

        display: flex;
        align-items: center;
        justify-content: center;

        background: rgba(10, 10, 18, 0.6);
        backdrop-filter: blur(8px);
        -webkit-backdrop-filter: blur(8px);
        border: 1px solid rgba(255, 255, 255, 0.12);
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.4);

        color: rgba(255, 255, 255, 0.65);
        transition:
            background 0.2s ease,
            color 0.2s ease,
            border-color 0.2s ease,
            box-shadow 0.2s ease,
            transform 0.15s ease;
    }
    .action-btn:hover {
        background: rgba(255, 255, 255, 0.15);
        color: white;
        transform: scale(1.1);
    }

    /* ── SWAP BUTTON STATES ─────────────────────────────────────── */
    /* Active = this output is the swap source → glowing cyan */
    .swap-btn.swap-active {
        background: rgba(0, 200, 255, 0.18);
        border-color: rgba(0, 200, 255, 0.7);
        color: rgb(0, 220, 255);
        box-shadow:
            0 0 10px rgba(0, 200, 255, 0.5),
            0 2px 8px rgba(0, 0, 0, 0.4);
        animation: swapPulse 1.2s ease-in-out infinite;
    }
    /* Pending = the other output that can be clicked to complete swap → glowing amber */
    .swap-btn.swap-pending {
        background: rgba(255, 180, 0, 0.18);
        border-color: rgba(255, 180, 0, 0.6);
        color: rgb(255, 200, 40);
        box-shadow:
            0 0 8px rgba(255, 180, 0, 0.4),
            0 2px 8px rgba(0, 0, 0, 0.4);
    }
    .swap-btn.swap-pending:hover {
        background: rgba(255, 180, 0, 0.3);
        transform: scale(1.1);
    }
    @keyframes swapPulse {
        0%,
        100% {
            box-shadow:
                0 0 10px rgba(0, 200, 255, 0.5),
                0 2px 8px rgba(0, 0, 0, 0.4);
        }
        50% {
            box-shadow:
                0 0 18px rgba(0, 200, 255, 0.9),
                0 2px 8px rgba(0, 0, 0, 0.4);
        }
    }

    /* ── LINK BUTTON STATES ─────────────────────────────────────── */
    /* Parent selected (first click): glowing green-teal */
    .link-btn.link-parent {
        background: rgba(0, 230, 160, 0.18);
        border-color: rgba(0, 230, 160, 0.7);
        color: rgb(0, 240, 170);
        box-shadow:
            0 0 10px rgba(0, 230, 160, 0.5),
            0 2px 8px rgba(0, 0, 0, 0.4);
        animation: linkPulse 1.2s ease-in-out infinite;
    }
    /* This output is already a CHILD (mirroring someone) → solid purple glow */
    .link-btn.link-child {
        background: rgba(180, 100, 255, 0.25);
        border-color: rgba(180, 100, 255, 0.8);
        color: rgb(200, 140, 255);
        box-shadow:
            0 0 10px rgba(180, 100, 255, 0.5),
            0 2px 8px rgba(0, 0, 0, 0.4);
        opacity: 1 !important;
    }
    .link-btn.link-child:hover {
        background: rgba(180, 100, 255, 0.4);
    }
    /* Pending target = can be clicked to become a child → amber */
    .link-btn.link-pending {
        background: rgba(255, 180, 0, 0.18);
        border-color: rgba(255, 180, 0, 0.6);
        color: rgb(255, 200, 40);
        box-shadow:
            0 0 8px rgba(255, 180, 0, 0.4),
            0 2px 8px rgba(0, 0, 0, 0.4);
    }
    .link-btn.link-pending:hover {
        background: rgba(255, 180, 0, 0.3);
        transform: scale(1.1);
    }
    @keyframes linkPulse {
        0%,
        100% {
            box-shadow:
                0 0 10px rgba(0, 230, 160, 0.5),
                0 2px 8px rgba(0, 0, 0, 0.4);
        }
        50% {
            box-shadow:
                0 0 18px rgba(0, 230, 160, 0.9),
                0 2px 8px rgba(0, 0, 0, 0.4);
        }
    }

    .outputPreview.drop-target::after {
        content: "";
        position: absolute;
        inset: 0;
        border: 3px solid var(--secondary);
        border-radius: 2px;
        pointer-events: none;
        z-index: 10;
    }

    /* LIVE */

    .live {
        position: absolute;
        top: 3px;
        left: 3px;

        font-size: 0.7em;
    }

    /* icons */

    .icons {
        position: absolute;
        bottom: 3px;
        left: 3px;

        border-radius: 3px;
        background-color: rgb(0 0 0 / 0.7);
        border: 1px solid var(--primary-lighter);

        display: flex;
        padding: 1px;
        gap: 2px;

        opacity: 0.7;
        cursor: pointer;
    }

    .icons .icon {
        position: relative;

        display: flex;
        align-items: center;
        justify-content: center;
    }

    .icons .divider {
        width: 1px;
        background-color: var(--primary-lighter);
    }
</style>
