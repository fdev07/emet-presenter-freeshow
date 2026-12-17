<script lang="ts">
    import { onDestroy } from "svelte"
    import { activeTimers, timers } from "../../../stores"
    import { playPauseGlobal, resetTimer, getCurrentTimerValue } from "./timers"
    import { STAGE } from "../../../../types/Channels"
    import { send } from "../../../utils/request"
    import Button from "../../inputs/Button.svelte"
    import Icon from "../../helpers/Icon.svelte"
    import T from "../../helpers/T.svelte"
    import FloatingInputs from "../../input/FloatingInputs.svelte"
    import SelectElem from "../../system/SelectElem.svelte"
    import Center from "../../system/Center.svelte"
    import { translateText } from "../../../utils/language"

    let mainTimerId = localStorage.getItem("stageMainTimerId") || ""
    let secTimerId = localStorage.getItem("stageSecTimerId") || ""
    let progressStyle = localStorage.getItem("stageProgressStyle") || "bottom"
    let bgColor = localStorage.getItem("stageBgColor") || "#000000"
    let textColor = localStorage.getItem("stageTextColor") || "#ffffff"
    let progressColor = localStorage.getItem("stageProgressColor") || "#f0008c"
    let title = ""
    let message = ""

    $: {
        if (mainTimerId) localStorage.setItem("stageMainTimerId", mainTimerId)
        if (secTimerId) localStorage.setItem("stageSecTimerId", secTimerId)
        if (progressStyle) localStorage.setItem("stageProgressStyle", progressStyle)
        if (bgColor) localStorage.setItem("stageBgColor", bgColor)
        if (textColor) localStorage.setItem("stageTextColor", textColor)
        if (progressColor) localStorage.setItem("stageProgressColor", progressColor)
        
        // Push state to the stage timer web view whenever it changes
        pushState()
    }

    function pushState() {
        const payload = {
            mainTimerId,
            secTimerId,
            progressStyle,
            bgColor,
            textColor,
            progressColor,
            title,
            message
        }
        send(STAGE, ["STAGE_TIMER_CONFIG"], payload)
    }

    $: mainTimer = $timers[mainTimerId]
    $: isMainActive = $activeTimers.find((a) => a.id === mainTimerId)
    $: isMainPlaying = mainTimer && (mainTimer.type !== "counter" || $activeTimers.find((a) => a.id === mainTimerId && a.paused !== true))

    function adjust(delta: number) {
        if (!mainTimerId) return
        const start = mainTimer.start || 0
        const end = mainTimer.end || 0
        const minVal = Math.min(start, end)
        const maxVal = Math.max(start, end)
        
        activeTimers.update((a) => {
            let index = a.findIndex((t) => t.id === mainTimerId)
            if (index < 0) return a
            let current = a[index].currentTime ?? minVal
            a[index].currentTime = Math.max(minVal, Math.min(maxVal, current + delta))
            delete a[index].startTime
            return a
        })
    }

    function clearMessage() {
        message = ""
    }
</script>

<div class="stage-timer-control" style="padding: 10px; display: flex; flex-direction: column; gap: 15px; overflow-y: auto; height: 100%;">
    <div class="section">
        <h4>Stage Timer URL</h4>
        <div style="display: flex; gap: 10px; align-items: center; background: var(--primary-darkest); padding: 10px; border-radius: 6px;">
            <span style="flex: 1; font-family: monospace; opacity: 0.8;">http://[IP_ADDRESS]:5511/timer</span>
        </div>
    </div>

    <div class="section">
        <h4>Timer Sources</h4>
        <div class="field">
            <label>Main Timer</label>
            <select bind:value={mainTimerId} class="styled-select">
                <option value="">None</option>
                {#each Object.values($timers) as t}
                    <option value={t.id}>{t.name || 'Unnamed'}</option>
                {/each}
            </select>
        </div>
        <div class="field">
            <label>Secondary Timer (e.g. Clock)</label>
            <select bind:value={secTimerId} class="styled-select">
                <option value="">None</option>
                {#each Object.values($timers) as t}
                    <option value={t.id}>{t.name || 'Unnamed'}</option>
                {/each}
            </select>
        </div>
    </div>

    {#if mainTimerId && mainTimer}
        <div class="section controls-section">
            <h4>Main Timer Controls</h4>
            <div style="display: flex; gap: 10px; justify-content: center; margin-bottom: 10px;">
                <Button on:click={() => playPauseGlobal(mainTimerId, mainTimer)} title={translateText(isMainPlaying ? "media.pause" : "media.play")}>
                    <Icon id={isMainPlaying ? "pause" : "play"} white={!isMainPlaying} />
                </Button>
                <Button on:click={() => resetTimer(mainTimerId)} title={translateText("media.stop")} disabled={!isMainActive}>
                    <Icon id="stop" white={!isMainPlaying} />
                </Button>
            </div>

            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
                <div style="display: flex; flex-direction: column; gap: 5px;">
                    <Button on:click={() => adjust(-1)}>-1s</Button>
                    <Button on:click={() => adjust(-5)}>-5s</Button>
                    <Button on:click={() => adjust(-10)}>-10s</Button>
                    <Button on:click={() => adjust(-30)}>-30s</Button>
                    <Button on:click={() => adjust(-60)}>-1m</Button>
                    <Button on:click={() => adjust(-300)}>-5m</Button>
                </div>
                <div style="display: flex; flex-direction: column; gap: 5px;">
                    <Button on:click={() => adjust(1)}>+1s</Button>
                    <Button on:click={() => adjust(5)}>+5s</Button>
                    <Button on:click={() => adjust(10)}>+10s</Button>
                    <Button on:click={() => adjust(30)}>+30s</Button>
                    <Button on:click={() => adjust(60)}>+1m</Button>
                    <Button on:click={() => adjust(300)}>+5m</Button>
                </div>
            </div>
        </div>
    {/if}

    <div class="section">
        <h4>Text & Overlay</h4>
        <div class="field">
            <label>Title</label>
            <input type="text" bind:value={title} placeholder="e.g. Sermon" class="styled-input" />
        </div>
        <div class="field">
            <label>Message</label>
            <div style="display: flex; gap: 5px;">
                <input type="text" bind:value={message} placeholder="e.g. Wrap up!" class="styled-input" style="flex: 1;" />
                <Button on:click={clearMessage} title="Clear Message"><Icon id="close" size={1} /></Button>
            </div>
        </div>
    </div>

    <div class="section">
        <h4>Styling</h4>
        <div class="field">
            <label>Progress Bar Style</label>
            <select bind:value={progressStyle} class="styled-select">
                <option value="none">None</option>
                <option value="top">Top Line</option>
                <option value="bottom">Bottom Line</option>
                <option value="background">Background Fill</option>
            </select>
        </div>
        <div class="field color-field">
            <label>Background Color</label>
            <input type="color" bind:value={bgColor} />
        </div>
        <div class="field color-field">
            <label>Text Color</label>
            <input type="color" bind:value={textColor} />
        </div>
        <div class="field color-field">
            <label>Progress Bar Color</label>
            <input type="color" bind:value={progressColor} />
        </div>
    </div>
</div>

<style>
    .section {
        background: rgb(0 0 20 / 0.1);
        padding: 15px;
        border-radius: 8px;
        display: flex;
        flex-direction: column;
        gap: 10px;
    }
    h4 {
        margin: 0 0 5px 0;
        font-size: 0.9em;
        text-transform: uppercase;
        opacity: 0.7;
        color: var(--text);
    }
    .field {
        display: flex;
        flex-direction: column;
        gap: 5px;
    }
    .color-field {
        flex-direction: row;
        justify-content: space-between;
        align-items: center;
    }
    label {
        font-size: 0.85em;
        opacity: 0.8;
    }
    .styled-input, .styled-select {
        background: var(--primary);
        color: var(--text);
        border: 1px solid rgba(255, 255, 255, 0.1);
        padding: 8px;
        border-radius: 4px;
        width: 100%;
        box-sizing: border-box;
    }
</style>
