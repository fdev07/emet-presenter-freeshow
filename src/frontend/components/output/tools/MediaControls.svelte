<script lang="ts">
    import { onDestroy, onMount } from "svelte"
    import { OUTPUT } from "../../../../types/Channels"
    import type { Output } from "../../../../types/Output"
    import type { MediaType, ShowType } from "../../../../types/Show"
    import { activeFocus, activeShow, focusMode, media, outLocked, outputs, playerVideos, videosData, videosTime } from "../../../stores"
    import { triggerClickOnEnterSpace } from "../../../utils/clickable"
    import { translateText } from "../../../utils/language"
    import { send } from "../../../utils/request"
    import { canvaNavigateBackground } from "../../helpers/canva"
    import Icon from "../../helpers/Icon.svelte"
    import { splitPath } from "../../helpers/get"
    import { getExtension, getMediaType } from "../../helpers/media"
    import FloatingInputs from "../../input/FloatingInputs.svelte"
    import Button from "../../inputs/Button.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import VideoSlider from "../VideoSlider.svelte"

    export let currentOutput: Output | null
    export let outputId: string
    export let big = false

    $: videoData = $videosData[outputId] || {}

    let videoTime = 0
    $: updateVideoTime($videosTime[outputId])
    let timeJustUpdated: NodeJS.Timeout | null = null
    function updateVideoTime(time = 0) {
        if (timeJustUpdated) clearTimeout(timeJustUpdated)
        timeJustUpdated = setTimeout(() => (timeJustUpdated = null), 900)
        videoTime = time
    }

    // custom time update (for player videos)
    let timeInterval: NodeJS.Timeout | null = null
    onMount(() => {
        if ($videosTime[outputId]) videoTime = $videosTime[outputId]
        timeInterval = setInterval(() => {
            if (videoData.paused || timeJustUpdated) return
            videoTime++
        }, 1000)
    })

    onDestroy(() => {
        if (timeInterval) clearInterval(timeInterval)
    })

    // reset
    $: if (path) videoTime = 0

    $: background = currentOutput?.out?.background
    $: path = background?.path || background?.id
    $: type = background?.type || "image"
    if (path && !type) type = getMediaType(getExtension(path)) as MediaType

    let mediaName = ""
    $: outName = path && path.includes(".") && !path.includes("base64") ? splitPath(path).name : ""
    $: mediaName = outName ? outName.slice(0, outName.lastIndexOf(".")) : background?.name || ""

    $: activeOutputIds = [outputId]
    const sendToOutput = () => {
        let dataValues: any = {}
        activeOutputIds.forEach((id) => {
            dataValues[id] = { ...videoData, muted: id !== outputId ? true : videoData.muted }
        })

        send(OUTPUT, ["DATA"], dataValues)
    }

    function openPreview() {
        if (!background || !path) return

        if ($focusMode) activeFocus.set({ id: path, type: type as ShowType })
        else activeShow.set({ id: path, type: type as ShowType })
    }

    function playPause() {
        videoData.paused = !videoData.paused
        sendToOutput()
    }

    function handleVolumeInput(e: Event) {
        const target = e.target as HTMLInputElement
        if (!target) return
        videoData.volume = Number(target.value)
        videoData.muted = videoData.volume === 0
        sendToOutput()
    }

    // canva embed pages are driven through the outputs store so all outputs & previews stay in sync
    function canvaNavigate(delta: number) {
        if (!path || $outLocked) return
        canvaNavigateBackground(delta, undefined, path)
    }

    function cycleFit() {
        if (!path) return
        const mediaPath = path
        const currentFit = $media[mediaPath]?.fit || "contain"
        const nextFit = currentFit === "contain" ? "cover" : currentFit === "cover" ? "fill" : currentFit === "fill" ? "blur" : "contain"

        media.update((m) => {
            if (!m[mediaPath]) m[mediaPath] = {}
            m[mediaPath].fit = nextFit
            return m
        })

        // update the live background data so active outputs apply the change instantly
        outputs.update((a) => {
            Object.values(a).forEach((output) => {
                const bg = output.out?.background
                if (bg && (bg.path || bg.id) === mediaPath) bg.fit = nextFit
            })
            return a
        })
    }

    let changeValue = 0
    let hoverVolume = false
    let hoverVolumeTimeout: NodeJS.Timeout | null = null

    function setHoverVolume(value: boolean) {
        if (hoverVolumeTimeout) clearTimeout(hoverVolumeTimeout)
        if (value) {
            hoverVolume = true
        } else {
            hoverVolumeTimeout = setTimeout(() => {
                hoverVolume = false
            }, 300)
        }
    }
</script>

{#if background}
    {#if big}
        <!--  -->
        {#if type === "video" || background?.type === "player"}
            <FloatingInputs side="center" style="width: 80%;">
                <MaterialButton title={videoData.paused ? "media.play" : "media.pause"} disabled={$outLocked} on:click={playPause}>
                    <Icon id={videoData.paused ? "play" : "pause"} white={videoData.paused} size={1.5} />
                </MaterialButton>

                <div class="divider" />

                <VideoSlider disabled={$outLocked} {activeOutputIds} bind:videoData bind:videoTime bind:changeValue unmutedId={outputId} toOutput big />

                <div class="divider" />

                <MaterialButton
                    title="media.back10"
                    on:click={() => {
                        changeValue = Math.max(videoTime - 10, 0.01)
                    }}
                >
                    <Icon id="back_10" white size={1.3} />
                </MaterialButton>
                <MaterialButton
                    title="media.forward10"
                    on:click={() => {
                        changeValue = Math.min(videoTime + 10, videoData.duration - 0.1)
                    }}
                >
                    <Icon id="forward_10" white size={1.3} />
                </MaterialButton>

                <div class="divider" />

                <MaterialButton
                    title={"media._loop" + (videoData.loop !== false ? ": settings.enabled" : "")}
                    on:click={() => {
                        videoData.loop = !videoData.loop
                        sendToOutput()
                    }}
                >
                    <Icon id="loop" white={!videoData.loop} size={1.3} />
                </MaterialButton>

                {#if background?.type !== "player"}
                    <MaterialButton
                        title={translateText("media.fit") + " (" + translateText($media[path || ""]?.fit === "blur" ? "media.blur_fill" : "media." + ($media[path || ""]?.fit || "contain")) + ")"}
                        on:click={cycleFit}
                    >
                        <Icon id="media_fit" white size={1.3} />
                    </MaterialButton>
                {/if}

                <div class="volume-container" on:mouseenter={() => setHoverVolume(true)} on:mouseleave={() => setHoverVolume(false)}>
                    <MaterialButton
                        title={videoData.muted === false ? "actions.mute" : "actions.unmute"}
                        disabled={$outLocked}
                        on:click={() => {
                            if (videoData.muted === undefined) videoData.muted = true
                            videoData.muted = !videoData.muted
                            if (!videoData.muted && (videoData.volume === 0 || videoData.volume === undefined)) {
                                videoData.volume = 80
                            }
                            sendToOutput()
                        }}
                    >
                        <Icon id={videoData.muted || videoData.volume === 0 ? "muted" : "volume"} white={!(videoData.muted || videoData.volume === 0)} size={1.3} />
                    </MaterialButton>
                    {#if hoverVolume}
                        <div class="volume-slider-wrapper big" on:mouseenter={() => setHoverVolume(true)} on:mouseleave={() => setHoverVolume(false)}>
                            <input
                                type="range"
                                min="0"
                                max="100"
                                step="1"
                                value={videoData.volume !== undefined ? videoData.volume : 100}
                                on:input={handleVolumeInput}
                                class="volume-slider"
                            />
                            <span class="volume-text">{videoData.volume !== undefined ? videoData.volume : 100}%</span>
                        </div>
                    {/if}
                </div>
            </FloatingInputs>
        {:else if type === "image" || type === "camera"}
            <FloatingInputs side="center">
                <MaterialButton
                    title={translateText("media.fit") + " (" + translateText($media[path || ""]?.fit === "blur" ? "media.blur_fill" : "media." + ($media[path || ""]?.fit || "contain")) + ")"}
                    on:click={cycleFit}
                >
                    <Icon id="media_fit" white size={1.3} />
                </MaterialButton>
            </FloatingInputs>
        {:else if type === "canva"}
            <FloatingInputs side="center">
                <MaterialButton title="preview._previous_slide" disabled={$outLocked || (background?.page || 1) <= 1} on:click={() => canvaNavigate(-1)}>
                    <Icon id="previous" white size={1.3} />
                </MaterialButton>

                <p class="canva-page">{background?.page || 1}{background?.pageCount ? " / " + background.pageCount : ""}</p>

                <MaterialButton title="preview._next_slide" disabled={$outLocked || (!!background?.pageCount && (background?.page || 1) >= background.pageCount)} on:click={() => canvaNavigate(1)}>
                    <Icon id="next" white size={1.3} />
                </MaterialButton>
            </FloatingInputs>
        {/if}
    {:else}
        <span class="name" role="button" tabindex="0" on:click={openPreview} on:keydown={triggerClickOnEnterSpace}>
            {#if background?.type === "player"}
                <p>{$playerVideos[background?.id || ""]?.name || "—"}</p>
            {:else}
                <p>{mediaName || "—"}</p>
            {/if}
        </span>

        {#if type === "video" || background?.type === "player"}
            <span class="group">
                <Button center title={translateText(videoData.paused ? "media.play" : "media.pause")} disabled={$outLocked} on:click={playPause}>
                    <Icon id={videoData.paused ? "play" : "pause"} white={videoData.paused} size={1.2} />
                </Button>

                <VideoSlider disabled={$outLocked} {activeOutputIds} bind:videoData bind:videoTime bind:changeValue unmutedId={outputId} toOutput />

                <Button
                    center
                    title={translateText("media.forward10")}
                    on:click={() => {
                        changeValue = Math.min(videoTime + 10, videoData.duration - 0.1)
                    }}
                >
                    <Icon id="forward_10" white size={1.2} />
                </Button>
                <Button
                    center
                    title={translateText("media._loop" + (videoData.loop ? ": settings.enabled" : ""))}
                    on:click={() => {
                        videoData.loop = !videoData.loop
                        sendToOutput()
                    }}
                >
                    <Icon id="loop" white={!videoData.loop} size={1.2} />
                </Button>
                {#if background?.type !== "player"}
                    <Button
                        center
                        title={translateText("media.fit") + " (" + translateText($media[path || ""]?.fit === "blur" ? "media.blur_fill" : "media." + ($media[path || ""]?.fit || "contain")) + ")"}
                        on:click={cycleFit}
                    >
                        <Icon id="media_fit" white size={1.2} />
                    </Button>
                {/if}
                <div class="volume-container" on:mouseenter={() => setHoverVolume(true)} on:mouseleave={() => setHoverVolume(false)}>
                    <Button
                        center
                        title={translateText(videoData.muted === false ? "actions.mute" : "actions.unmute")}
                        disabled={$outLocked}
                        on:click={() => {
                            if (videoData.muted === undefined) videoData.muted = true
                            videoData.muted = !videoData.muted
                            if (!videoData.muted && (videoData.volume === 0 || videoData.volume === undefined)) {
                                videoData.volume = 80
                            }
                            sendToOutput()
                        }}
                    >
                        <Icon id={videoData.muted || videoData.volume === 0 ? "muted" : "volume"} white={!(videoData.muted || videoData.volume === 0)} size={1.2} />
                    </Button>
                    {#if hoverVolume}
                        <div class="volume-slider-wrapper" on:mouseenter={() => setHoverVolume(true)} on:mouseleave={() => setHoverVolume(false)}>
                            <input
                                type="range"
                                min="0"
                                max="100"
                                step="1"
                                value={videoData.volume !== undefined ? videoData.volume : 100}
                                on:input={handleVolumeInput}
                                class="volume-slider"
                            />
                            <span class="volume-text">{videoData.volume !== undefined ? videoData.volume : 100}%</span>
                        </div>
                    {/if}
                </div>
            </span>
        {:else if type === "image" || type === "camera"}
            <span class="group">
                <Button
                    center
                    title={translateText("media.fit") + " (" + translateText($media[path || ""]?.fit === "blur" ? "media.blur_fill" : "media." + ($media[path || ""]?.fit || "contain")) + ")"}
                    on:click={cycleFit}
                >
                    <Icon id="media_fit" white size={1.2} />
                </Button>
            </span>
        {:else if type === "canva"}
            <span class="group">
                <Button center title={translateText("preview._previous_slide")} disabled={$outLocked || (background?.page || 1) <= 1} on:click={() => canvaNavigate(-1)}>
                    <Icon id="previous" white size={1.2} />
                </Button>

                <p class="canva-page">{background?.page || 1}{background?.pageCount ? " / " + background.pageCount : ""}</p>

                <Button center title={translateText("preview._next_slide")} disabled={$outLocked || (!!background?.pageCount && (background?.page || 1) >= background.pageCount)} on:click={() => canvaNavigate(1)}>
                    <Icon id="next" white size={1.2} />
                </Button>
            </span>
        {/if}
    {/if}
{/if}

<style>
    .group {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
    }
    .group :global(button) {
        padding: 0.3em !important;
    }

    .name {
        display: flex;
        justify-content: center;
        padding: 5px 10px;
        opacity: 0.8;

        cursor: pointer;
    }

    .name:hover {
        background-color: var(--primary-darker);
    }
    .name:focus {
        outline: 2px solid var(--secondary);
        outline-offset: 2px;
    }

    .canva-page {
        display: flex;
        align-items: center;
        padding: 0 8px;
        font-size: 0.85em;
        opacity: 0.8;
        white-space: nowrap;
    }

    .volume-container {
        display: flex;
        align-items: center;
        position: relative;
    }
    .volume-slider-wrapper {
        display: flex;
        align-items: center;
        background: rgba(20, 20, 28, 0.85); /* premium glassmorphism */
        backdrop-filter: blur(12px);
        -webkit-backdrop-filter: blur(12px);
        border: 1px solid rgba(255, 255, 255, 0.08);
        border-radius: 20px;
        padding: 4px 8px;
        position: absolute;
        right: 100%;
        margin-right: 8px; /* cleaner gap */
        z-index: 1000;
        box-shadow: 0 10px 30px rgba(0, 0, 0, 0.5), 0 1px 3px rgba(255, 255, 255, 0.05);
        animation: slideInLeft 0.15s cubic-bezier(0.16, 1, 0.3, 1);
    }
    /* Pseudo-element to bridge the hover gap */
    .volume-slider-wrapper::before {
        content: '';
        position: absolute;
        top: 0;
        bottom: 0;
        right: -12px;
        width: 12px;
        background: transparent;
    }
    .volume-slider-wrapper.big {
        padding: 6px 12px;
    }
    @keyframes slideInLeft {
        from {
            opacity: 0;
            transform: translateX(10px);
        }
        to {
            opacity: 1;
            transform: translateX(0);
        }
    }
    .volume-slider {
        -webkit-appearance: none;
        width: 90px;
        height: 4px;
        background: rgba(255, 255, 255, 0.15);
        border-radius: 2px;
        outline: none;
        cursor: pointer;
        transition: background-color 0.2s;
    }
    .volume-slider:hover {
        background: rgba(255, 255, 255, 0.25);
    }
    .volume-slider::-webkit-slider-thumb {
        -webkit-appearance: none;
        appearance: none;
        width: 12px;
        height: 12px;
        border-radius: 50%;
        background: var(--secondary);
        box-shadow: 0 0 6px rgba(59, 130, 246, 0.6);
        cursor: pointer;
        transition: transform 0.15s cubic-bezier(0.175, 0.885, 0.32, 1.275);
    }
    .volume-slider::-webkit-slider-thumb:hover {
        transform: scale(1.3);
    }
    .volume-text {
        font-size: 0.75em;
        color: var(--text);
        margin-left: 6px;
        min-width: 28px;
        text-align: right;
    }
</style>
