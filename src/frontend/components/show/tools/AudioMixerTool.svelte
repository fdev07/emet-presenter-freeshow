<script lang="ts">
    import { AudioPlayer } from "../../../audio/audioPlayer"
    import Icon from "../../helpers/Icon.svelte"
    import T from "../../helpers/T.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import Slider from "../../inputs/Slider.svelte"
    import Center from "../../system/Center.svelte"
    import { media, playingAudio } from "../../../stores"

    $: sources = Object.keys($playingAudio)

    // Per-source mute: store previous volume before muting
    let savedVolumes: Record<string, number> = {}

    function setVolume(path: string, value: number) {
        media.update((a) => {
            if (!a[path]) a[path] = {}
            a[path].volume = value
            return a
        })
        AudioPlayer.updateVolume(path)
    }

    function toggleMute(path: string) {
        const vol = $media[path]?.volume ?? 1
        if (vol === 0) {
            setVolume(path, savedVolumes[path] ?? 1)
        } else {
            savedVolumes[path] = vol
            setVolume(path, 0)
        }
    }

    function getLabel(path: string): string {
        return path.split(/[\\/]/).pop() || path
    }
</script>

<div class="mixer">
    <!-- Per-source volume faders -->
    <div class="section-title">
        <Icon id="audio" size={0.85} white style="opacity:0.6;" />
        <span><T id="audio.mixer" /></span>
    </div>

    {#if sources.length === 0}
        <Center faded><T id="empty.general" /></Center>
    {:else}
        <div class="sources">
            {#each sources as path}
                {@const vol = $media[path]?.volume ?? 1}
                {@const muted = vol === 0}
                <div class="source">
                    <p class="name" title={path}>{getLabel(path)}</p>
                    <div class="row">
                        <Slider value={vol} step={0.01} max={1} on:input={(e) => setVolume(path, Number(e.target.value))} />
                        <span class="pct">{Math.round(vol * 100)}%</span>
                        <MaterialButton variant="outlined" style="padding: 5px;flex-shrink:0;" icon={muted ? "muted" : "volume"} title="actions.{muted ? 'unmute' : 'mute'}" red={muted} on:click={() => toggleMute(path)} />
                    </div>
                </div>
            {/each}
        </div>
    {/if}
</div>

<style>
    .mixer {
        display: flex;
        flex-direction: column;
        overflow-y: auto;
        height: 100%;
        padding-bottom: 10px;
    }

    .section-title {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 8px 12px 4px;
        font-size: 0.75em;
        text-transform: uppercase;
        opacity: 0.7;
        letter-spacing: 0.05em;
    }

    .sources {
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 4px 10px 8px;
    }

    .source {
        background: rgb(0 0 0 / 0.15);
        border: 1px solid var(--primary-lighter);
        border-radius: 6px;
        padding: 6px 8px;
    }

    .name {
        font-size: 0.75em;
        opacity: 0.8;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        margin-bottom: 4px;
    }

    .row {
        display: flex;
        align-items: center;
        gap: 6px;
    }

    .row :global(input[type="range"]) {
        flex: 1;
    }

    .pct {
        font-size: 0.75em;
        opacity: 0.7;
        min-width: 32px;
        text-align: right;
    }
</style>
