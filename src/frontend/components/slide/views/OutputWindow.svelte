<script lang="ts">
    import { getContext, setContext } from "svelte"
    import type { Item } from "../../../../types/Show"
    import { allOutputs, currentWindow, outputs, styles } from "../../../stores"
    import { getOutputResolution, getResolution } from "../../helpers/output"
    import Icon from "../../helpers/Icon.svelte"
    import Output from "../../output/Output.svelte"
    import { getStyleResolution } from "../getStyleResolution"

    // Live mirror of another output rendered inside this one.
    // Used in templates: e.g. a timer on top and the main output in a smaller box.

    export let item: Item
    export let outputId = "" // output currently rendering this item
    export let edit = false

    // one level only: a mirrored output never renders its own output windows
    const depth: number = getContext("outputWindowDepth") || 0
    setContext("outputWindowDepth", depth + 1)

    $: sourceId = item?.outputWindow?.id || ""
    $: outputsList = $currentWindow === "output" ? $allOutputs : $outputs
    $: source = outputsList[sourceId]
    $: isSelf = !!sourceId && sourceId === outputId
    $: canRender = depth === 0 && !!source && !isSelf && !source.stageOutput

    $: canvasResolution = getResolution(null, [outputsList, $styles], false, sourceId)
    $: frameResolution = getOutputResolution(sourceId, outputsList)

    let width = 0
    let height = 0
</script>

<div class="outputWindow" class:edit bind:offsetWidth={width} bind:offsetHeight={height}>
    {#if canRender}
        <div class="frame" style="aspect-ratio: {frameResolution.width} / {frameResolution.height};">
            <Output outputId={sourceId} style={getStyleResolution(canvasResolution, width || frameResolution.width, height || frameResolution.height, "fit")} mirror preview />
        </div>
    {:else if edit}
        <div class="placeholder">
            <Icon id="screen" size={2} white />
            <span>
                {#if !sourceId}Selecciona un output{:else if isSelf}No puede mostrarse a sí mismo{:else if source?.stageOutput}Los stage outputs no se pueden mostrar{:else}Output no encontrado{/if}
            </span>
        </div>
    {/if}
</div>

<style>
    /* the item hosting an output window becomes its own stacking layer above
       any z-indexed content of other items (e.g. labels inside timer designs) */
    :global(.item:has(.outputWindow)) {
        z-index: 50;
    }

    .outputWindow {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 100%;
        height: 100%;
        overflow: hidden;
        pointer-events: none;
    }

    .frame {
        position: relative;
        max-width: 100%;
        max-height: 100%;
        width: 100%;
        overflow: hidden;
    }

    .placeholder {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 10px;
        width: 100%;
        height: 100%;
        border: 2px dashed rgb(255 255 255 / 0.35);
        color: rgb(255 255 255 / 0.7);
        font-size: 28px;
        text-align: center;
        background: rgb(0 0 0 / 0.25);
    }
</style>
