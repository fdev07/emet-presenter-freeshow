<script lang="ts">
    import { activeProject, activeShow, outLocked, outputs, projects } from "../../../stores"
    import { presentCanvaLive, type CanvaLiveData } from "../../helpers/canva"
    import Icon from "../../helpers/Icon.svelte"
    import { findMatchingOut } from "../../helpers/output"
    import T from "../../helpers/T.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import { clearBackground } from "../../output/clear"

    $: projectItem = $projects[$activeProject || ""]?.shows?.[$activeShow?.index ?? -1]
    $: data = (($activeShow as any)?.data || projectItem?.data || {}) as CanvaLiveData
    $: designId = data.designId || $activeShow?.id || ""

    $: isActive = !!findMatchingOut(designId, $outputs)

    function toggle() {
        if ($outLocked || !designId) return

        if (isActive) clearBackground()
        else presentCanvaLive({ ...data, designId, name: data.name || $activeShow?.name })
    }
</script>

<div class="main">
    <div class="preview">
        {#if data.thumbnail}
            <img src={data.thumbnail} alt={data.name || "Canva"} draggable="false" />
        {:else}
            <Icon id="player" size={6} white />
        {/if}
    </div>

    <div class="buttons">
        <MaterialButton variant="outlined" icon={isActive ? "clear" : "play"} disabled={$outLocked} on:click={toggle} style="width: 100%;max-width: 350px;">
            {#if isActive}
                <T id="clear.background" />
            {:else}
                <T id="canva.present_live" />
            {/if}
        </MaterialButton>
    </div>
</div>

<style>
    .main {
        display: flex;
        flex-direction: column;
        width: 100%;
        height: 100%;
    }

    .preview {
        flex: 1;
        display: flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;
        background-color: var(--primary-darkest);
    }

    .preview img {
        max-width: 100%;
        max-height: 100%;
        object-fit: contain;
    }

    .buttons {
        display: flex;
        justify-content: center;
        padding: 10px;
    }
</style>
