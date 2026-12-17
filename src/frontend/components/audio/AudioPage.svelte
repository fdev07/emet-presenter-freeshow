<script lang="ts">
    import { AudioPlayer } from "../../audio/audioPlayer"
    import { AudioAnalyser } from "../../audio/audioAnalyser"
    import { AudioAnalyserMerger } from "../../audio/audioAnalyserMerger"
    import AudioMeter from "../drawer/audio/AudioMeter.svelte"
    import Icon from "../helpers/Icon.svelte"
    import T from "../helpers/T.svelte"
    import MaterialButton from "../inputs/MaterialButton.svelte"
    import Slider from "../inputs/Slider.svelte"
    import Center from "../system/Center.svelte"
    import { audioChannels, audioChannelsData, media, outputs, playingAudio, playingVideos, volume } from "../../stores"
    import { setOutput } from "../helpers/output"
    import { videoExtensions } from "../../values/extensions"

    // ── sources ─────────────────────────────────────────────────────────────

    function getExtension(path) {
        return path.slice(path.lastIndexOf(".") + 1).toLowerCase()
    }

    $: audioSources = Object.keys($playingAudio)

    $: videoSources = $playingVideos
        .filter((v) => v.location === "output")
        .map((v) => {
            const bg = $outputs[v.id]?.out?.background
            if (!bg?.path) return null
            const ext = getExtension(bg.path)
            const isVideo = bg.type === "video" || videoExtensions.includes(ext)
            if (!isVideo) return null
            return { path: bg.path, sourceType: "video", outputId: v.id }
        })
        .filter(Boolean)
        .filter((v, i, arr) => arr.findIndex((a) => a.path === v.path) === i)

    $: audioPathSet = new Set(audioSources)
    $: sources = [
        ...audioSources.map((path) => ({ path, sourceType: "audio", outputId: null })),
        ...videoSources.filter((v) => !audioPathSet.has(v.path)),
    ]

    // ── per-source volume ────────────────────────────────────────────────────

    let savedVolumes = {}

    function setSourceVolume(src, value) {
        if (src.sourceType === "audio") {
            media.update((a) => {
                if (!a[src.path]) a[src.path] = {}
                a[src.path].volume = value
                return a
            })
            // Update the actual gain node directly + let AudioPlayer sync audio.volume
            AudioAnalyser.setSourceVolume(src.path, value)
            AudioPlayer.updateVolume(src.path)
        } else {
            const current = $outputs[src.outputId]?.out?.background
            if (!current) return
            setOutput("background", { ...current, volume: Math.round(value * 100) }, false, src.outputId)
        }
    }

    function toggleSourceMute(src) {
        const vol = src.sourceType === "audio" ? ($media[src.path]?.volume ?? 1) : getVideoVolume(src)
        if (vol === 0) {
            setSourceVolume(src, savedVolumes[src.path] ?? 1)
        } else {
            savedVolumes[src.path] = vol
            setSourceVolume(src, 0)
        }
    }

    function getVideoVolume(src) {
        const bg = $outputs[src.outputId]?.out?.background
        return (bg?.volume ?? 100) / 100
    }

    function getLabel(path) {
        return path.split(/[\\/]/).pop() || path
    }

    // ── MAIN channel ─────────────────────────────────────────────────────────

    $: mainMuted = !!$audioChannelsData.main?.isMuted
    $: mainVolume = $volume ?? 1

    function setMainVolume(e) {
        const val = Number(e.target?.value ?? e)
        volume.set(val)
        AudioPlayer.updateVolume()
    }

    function toggleMainMute() {
        audioChannelsData.update((a) => {
            if (!a.main) a.main = {}
            a.main.isMuted = !a.main.isMuted
            return a
        })
        AudioPlayer.updateVolume()
    }

    // ── vertical VU meter helpers ────────────────────────────────────────────

    const dBmin = AudioAnalyserMerger.dBmin   // -80
    const dBmax = AudioAnalyserMerger.dBmax   // 0
    const dBrange = dBmax - dBmin             // 80
    const newRange = 1 - 0.4
    const threshold = 1 - 0.78
    const compressionFactor = threshold / newRange
    const expansionFactor = (1 - newRange) / (1 - threshold)

    function transformRange(v) {
        return v <= threshold ? v / compressionFactor : newRange + (v - threshold) * expansionFactor
    }

    // Convert a dB value to a 0-100% position (0% = bottom = silence)
    function dBtoPct(dB) {
        let pct = (dB - dBmin) / dBrange
        pct = 1 - transformRange(1 - pct)
        return pct * 100
    }

    // dB scale marks for the fader track (bottom to top in the layout)
    // Each: { label, pct } where pct is bottom offset %
    const faderMarks = [
        { label: "-∞", pct: 0 },
        { label: "-40", pct: dBtoPct(-40) },
        { label: "-20", pct: dBtoPct(-20) },
        { label: "-12", pct: dBtoPct(-12) },
        { label: "-6",  pct: dBtoPct(-6) },
        { label: "0",   pct: dBtoPct(0) },
    ]

    // Color of the VU indicator block based on dB level
    function vuColor(dB) {
        if (dB >= -3) return "rgb(220,0,0)"
        if (dB >= -9) return "rgb(220,180,0)"
        return "rgb(0,210,180)"
    }
</script>

<div class="audio-page">
    <!-- ── left column ─────────────────────────────────────────────────── -->
    <div class="left-col">

        <!-- per-source strips -->
        <div class="section">
            <div class="section-header">
                <Icon id="audio" size={0.85} white style="opacity:0.6;" />
                <span><T id="menu.audio" /></span>
                <span style="opacity:0.4;font-size:0.8em;margin-left:4px;">{sources.length}</span>
            </div>

            {#if sources.length === 0}
                <Center faded><T id="empty.general" /></Center>
            {:else}
                <div class="sources">
                    {#each sources as src (src.path)}
                        {@const isAudio = src.sourceType === "audio"}
                        {@const vol = isAudio ? ($media[src.path]?.volume ?? 1) : getVideoVolume(src)}
                        {@const muted = vol === 0}
                        <div class="source-strip" class:muted>
                            <!-- source name header -->
                            <p class="src-name" title={src.path}>{getLabel(src.path)}</p>
                            <!-- dB meter only for audio sources (video audio runs in output window) -->
                            {#if isAudio}
                                <div class="meter-wrap">
                                    <AudioMeter channelId={src.path} />
                                </div>
                            {/if}
                            <!-- volume fader row at bottom -->
                            <div class="fader-row">
                                <Slider value={vol} step={0.01} max={1} on:input={(e) => setSourceVolume(src, Number(e.target.value))} />
                                <span class="pct">{Math.round(vol * 100)}%</span>
                                <MaterialButton
                                    variant="outlined"
                                    style="padding: 5px;flex-shrink:0;"
                                    icon={muted ? "muted" : "volume"}
                                    title="actions.{muted ? 'unmute' : 'mute'}"
                                    red={muted}
                                    on:click={() => toggleSourceMute(src)}
                                />
                            </div>
                        </div>
                    {/each}
                </div>
            {/if}
        </div>

    </div>

    <!-- ── MAIN vertical strip (right) ─────────────────────────────────── -->
    <div class="main-strip" class:muted={mainMuted}>
        <!-- header -->
        <p class="main-label">MAIN</p>
        <div class="main-header-row">
            <p class="main-pct" class:muted={mainMuted}>{Math.round(mainVolume * 100)}%</p>
            <MaterialButton
                variant="outlined"
                style="padding:5px;"
                icon={mainMuted ? "muted" : "volume"}
                title="actions.{mainMuted ? 'unmute' : 'mute'}"
                red={mainMuted}
                on:click={toggleMainMute}
            />
        </div>

        <!-- body: dB labels + VU columns + fader -->
        <div class="main-body">

            <!-- dB scale labels -->
            <div class="db-labels">
                {#each faderMarks as mark}
                    <span class="db-tick" style="bottom:{mark.pct}%;">{mark.label}</span>
                {/each}
            </div>

            <!-- VU indicator columns (L + R) -->
            {#each [0, 1] as ch}
                {@const rawDB  = $audioChannels[ch]?.dB?.value ?? dBmin}
                {@const lvlDB  = Math.max(dBmin, Math.min(dBmax, rawDB))}
                {@const lvlPct = dBtoPct(lvlDB)}
                <div class="vu-col" class:muted={mainMuted}>
                    <!-- faint filled background bar -->
                    <div class="vu-fill" style="height:{lvlPct}%;" />
                    <!-- moving block indicator -->
                    <div class="vu-block"
                         style="bottom:{lvlPct}%; background:{vuColor(lvlDB)};"
                    />
                </div>
            {/each}

            <!-- console fader -->
            <div class="fader-col">
                <!-- fader track line -->
                <div class="fader-track" />
                <!-- styled range input (the cap) -->
                <input
                    type="range"
                    class="console-fader"
                    min={0} max={1} step={0.01}
                    value={mainVolume}
                    on:input={setMainVolume}
                />
            </div>
        </div>
    </div>
</div>

<style>
    /* ── page layout ─────────────────────────────────────────────────────── */
    .audio-page {
        display: flex;
        flex-direction: row;
        height: 100%;
        overflow: hidden;
        gap: 0;
    }

    .left-col {
        flex: 1;
        display: flex;
        flex-direction: column;
        overflow-y: auto;
        gap: 10px;
        padding: 12px;
        min-width: 0;
    }

    /* ── sections ─────────────────────────────────────────────────────────── */
    .section {
        background: rgb(0 0 0 / 0.12);
        border: 1px solid var(--primary-lighter);
        border-radius: 8px;
        overflow: hidden;
        flex-shrink: 0;
    }

    .section-header {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 7px 12px;
        background: var(--primary-darker);
        border-bottom: 1px solid var(--primary-lighter);
        font-size: 0.78em;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        opacity: 0.85;
    }

    /* ── source strips ────────────────────────────────────────────────────── */
    .sources {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 8px 10px;
    }

    .source-strip {
        background: rgb(0 0 0 / 0.15);
        border: 1px solid var(--primary-lighter);
        border-radius: 6px;
        padding: 6px 10px 8px;
        transition: opacity 0.15s;
    }
    .source-strip.muted {
        opacity: 0.5;
    }

    .src-name {
        font-size: 0.78em;
        opacity: 0.85;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        margin-bottom: 5px;
    }

    .meter-wrap {
        margin-bottom: 6px;
    }

    .fader-row {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-top: 2px;
    }

    .fader-row :global(input[type="range"]) {
        flex: 1;
        min-width: 0;
    }

    .pct {
        font-size: 0.75em;
        opacity: 0.65;
        min-width: 34px;
        text-align: right;
    }

    /* ── MAIN vertical strip ─────────────────────────────────────────────── */
    .main-strip {
        width: 130px;
        flex-shrink: 0;
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 10px 8px 12px;
        background: rgb(0 0 0 / 0.22);
        border-left: 1px solid var(--primary-lighter);
        overflow: hidden;
    }

    .main-label {
        font-size: 0.68em;
        text-transform: uppercase;
        letter-spacing: 0.1em;
        opacity: 0.6;
        text-align: center;
        flex-shrink: 0;
    }

    .main-header-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-shrink: 0;
        gap: 4px;
    }

    .main-pct {
        font-size: 0.95em;
        font-weight: 700;
        opacity: 0.95;
        font-variant-numeric: tabular-nums;
    }
    .main-pct.muted { opacity: 0.35; }

    /* body: columns side by side */
    .main-body {
        flex: 1;
        min-height: 0;
        display: flex;
        flex-direction: row;
        gap: 4px;
        position: relative;
    }

    /* dB scale labels */
    .db-labels {
        position: relative;
        width: 26px;
        flex-shrink: 0;
    }

    .db-tick {
        position: absolute;
        right: 2px;
        font-size: 0.58em;
        opacity: 0.5;
        transform: translateY(50%);
        white-space: nowrap;
        line-height: 1;
        font-variant-numeric: tabular-nums;
    }

    /* VU indicator columns */
    .vu-col {
        width: 10px;
        flex-shrink: 0;
        position: relative;
        background: rgb(0 0 0 / 0.35);
        border-radius: 2px;
        overflow: visible;
    }
    .vu-col.muted .vu-fill,
    .vu-col.muted .vu-block {
        filter: grayscale(1) brightness(0.4);
    }

    /* faint fill bar from bottom to current level */
    .vu-fill {
        position: absolute;
        bottom: 0;
        left: 0;
        right: 0;
        background: linear-gradient(to top,
            rgba(0,200,190,0.15) 0%,
            rgba(0,220,80,0.12) 55%,
            rgba(220,180,0,0.18) 84%,
            rgba(200,0,0,0.22) 100%
        );
        transition: height 0.04s linear;
        border-radius: 2px;
    }

    /* moving block indicator — the "cuadro" the user asked for */
    .vu-block {
        position: absolute;
        left: -1px;
        right: -1px;
        height: 4px;
        border-radius: 1px;
        transform: translateY(50%);
        transition: bottom 0.04s linear;
        box-shadow: 0 0 4px currentColor;
    }

    /* console fader column */
    .fader-col {
        flex: 1;
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
    }

    /* the narrow track line */
    .fader-track {
        position: absolute;
        left: 50%;
        top: 0;
        bottom: 0;
        width: 3px;
        transform: translateX(-50%);
        background: rgba(255,255,255,0.1);
        border: 1px solid rgba(255,255,255,0.07);
        border-radius: 2px;
    }

    /* the range input — only the cap is visible */
    .console-fader {
        position: relative;
        writing-mode: vertical-lr;
        direction: rtl;
        -webkit-appearance: none;
        appearance: none;
        background: transparent;
        width: 100%;
        height: 100%;
        cursor: ns-resize;
        padding: 0;
        margin: 0;
        outline: none;
        z-index: 1;
    }

    .console-fader::-webkit-slider-runnable-track {
        -webkit-appearance: none;
        background: transparent;
        width: 3px;
    }

    /* the fader cap — white rectangle like a real console */
    .console-fader::-webkit-slider-thumb {
        -webkit-appearance: none;
        width: 46px;
        height: 18px;
        background: linear-gradient(to right, #b0b0b0 0%, #f0f0f0 30%, #ffffff 50%, #f0f0f0 70%, #b0b0b0 100%);
        border-radius: 2px;
        box-shadow: 0 2px 8px rgba(0,0,0,0.7), inset 0 1px 0 rgba(255,255,255,0.4);
        cursor: ns-resize;
        border: none;
        /* center notch line */
        background-image:
            linear-gradient(to right, #b8b8b8 0%, #f2f2f2 30%, #ffffff 50%, #f2f2f2 70%, #b8b8b8 100%),
            linear-gradient(to bottom, transparent 42%, #999 42%, #999 58%, transparent 58%);
        background-size: 100% 100%, 100% 100%;
    }

    .console-fader::-webkit-slider-thumb:hover {
        background-image:
            linear-gradient(to right, #cccccc 0%, #ffffff 30%, #ffffff 50%, #ffffff 70%, #cccccc 100%),
            linear-gradient(to bottom, transparent 42%, #888 42%, #888 58%, transparent 58%);
        background-size: 100% 100%, 100% 100%;
        box-shadow: 0 2px 10px rgba(0,0,0,0.8), 0 0 6px rgba(255,255,255,0.15);
    }
</style>
