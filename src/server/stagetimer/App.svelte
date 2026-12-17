<script lang="ts">
    import { onMount } from "svelte"
    import { io } from "socket.io-client"

    let config = {
        mainTimerId: "",
        secTimerId: "",
        progressStyle: "bottom",
        bgColor: "#000000",
        textColor: "#ffffff",
        progressColor: "#f0008c",
        title: "",
        message: ""
    }

    let allTimers: any = {}
    let activeTimers: any[] = []
    let currentTimeMs = Date.now()
    
    // Time format helpers
    function pad(num: number) {
        return num < 10 ? "0" + num : num.toString()
    }

    function formatTime(seconds: number, type: string) {
        if (seconds < 0) seconds = 0
        const h = Math.floor(seconds / 3600)
        const m = Math.floor((seconds % 3600) / 60)
        const s = Math.floor(seconds % 60)

        if (type === "clock") {
            return `${pad(h)}:${pad(m)}:${pad(s)}`
        }

        if (h > 0) return `${h}:${pad(m)}:${pad(s)}`
        return `${pad(m)}:${pad(s)}`
    }

    // Timer calculation logic based on FreeShow timers.ts
    function getTimerValue(id: string) {
        if (!id || !allTimers[id]) return null

        const timer = allTimers[id]
        let val = 0

        if (timer.type === "counter") {
            const active = activeTimers.find(a => a.id === id)
            if (active) {
                // FreeShow updates currentTime in activeTimers roughly every second or when paused
                // If it's playing, we should calculate the exact time if possible, but for simplicity,
                // if it's counting down, we can approximate, or just use `currentTime` and let FreeShow updates sync it.
                // FreeShow actually sends updates very frequently to STAGE.
                // Wait, FreeShow's activeTimers has `startTime` and `paused`.
                val = active.currentTime || 0
                if (!active.paused && active.startTime) {
                    const elapsed = (Date.now() - active.startTime) / 1000
                    val += elapsed
                }
            } else {
                val = timer.start || 0
            }
        } else if (timer.type === "clock") {
            const d = new Date()
            const timeParts = (timer.time || "00:00").split(":")
            const target = new Date(d.getFullYear(), d.getMonth(), d.getDate(), parseInt(timeParts[0]||"0"), parseInt(timeParts[1]||"0"))
            val = (target.getTime() - d.getTime()) / 1000
        }
        
        if (val < 0 && !timer.overflow) val = 0
        return val
    }

    $: mainTimer = allTimers[config.mainTimerId]
    $: secTimer = allTimers[config.secTimerId]

    $: mainVal = getTimerValue(config.mainTimerId)
    $: secVal = getTimerValue(config.secTimerId)

    $: mainFormatted = mainVal !== null ? formatTime(mainVal, mainTimer?.type) : "00:00"
    $: secFormatted = secVal !== null ? formatTime(secVal, secTimer?.type) : ""

    // Calculate progress (0 to 1)
    $: progress = (() => {
        if (!mainTimer || mainTimer.type !== "counter") return 0
        const start = mainTimer.start || 0
        const end = mainTimer.end || 0
        const current = mainVal || 0
        
        if (start === end) return 0
        const range = Math.abs(end - start)
        const p = Math.abs(current - start) / range
        return Math.min(Math.max(p, 0), 1)
    })()

    onMount(() => {
        // We use setInterval just to force re-evaluation of mainVal if it depends on Date.now()
        const interval = setInterval(() => {
            currentTimeMs = Date.now()
        }, 100)

        const socket = io()
        let socketId = ""

        socket.on("connect", () => {
            socketId = socket.id || ""
            console.log("StageTimer Connected!")
            socket.emit("STAGE", { id: socketId, channel: "GET_TIMERS" })
            socket.emit("STAGE", { id: socketId, channel: "GET_ACTIVE_TIMERS" })
        })

        socket.on("STAGE", (msg) => {
            if (msg.channel === "STAGE_TIMER_CONFIG") {
                config = { ...config, ...msg.data }
            } else if (msg.channel === "TIMERS") {
                allTimers = msg.data || {}
            } else if (msg.channel === "ACTIVE_TIMERS") {
                activeTimers = msg.data || []
            }
        })

        return () => clearInterval(interval)
    })
</script>

<main style="background-color: {config.bgColor}; color: {config.textColor};">
    {#if config.progressStyle === "background"}
        <div class="progress-bg" style="width: {progress * 100}%; background-color: {config.progressColor};"></div>
    {/if}

    {#if config.progressStyle === "top"}
        <div class="progress-bar progress-top" style="width: {progress * 100}%; background-color: {config.progressColor};"></div>
    {/if}

    {#if config.progressStyle === "bottom"}
        <div class="progress-bar progress-bottom" style="width: {progress * 100}%; background-color: {config.progressColor};"></div>
    {/if}

    <div class="content">
        {#if config.title}
            <div class="title">{config.title}</div>
        {/if}

        {#if config.mainTimerId && mainTimer}
            <div class="main-timer">{mainFormatted}</div>
        {:else}
            <div class="main-timer empty">—:—</div>
        {/if}

        {#if config.secTimerId && secTimer}
            <div class="sec-timer">{secFormatted}</div>
        {/if}

        {#if config.message}
            <div class="message-container">
                <div class="message">{config.message}</div>
            </div>
        {/if}
    </div>
</main>

<style>
    :global(body), :global(html) {
        margin: 0;
        padding: 0;
        width: 100%;
        height: 100%;
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen, Ubuntu, Cantarell, "Open Sans", "Helvetica Neue", sans-serif;
        overflow: hidden;
    }

    main {
        position: relative;
        width: 100%;
        height: 100%;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: background-color 0.3s ease, color 0.3s ease;
    }

    .progress-bg {
        position: absolute;
        left: 0;
        top: 0;
        height: 100%;
        transition: width 1s linear, background-color 0.3s ease;
        opacity: 0.3;
        z-index: 0;
    }

    .progress-bar {
        position: absolute;
        left: 0;
        height: 2vh;
        transition: width 1s linear, background-color 0.3s ease;
        z-index: 10;
    }

    .progress-top { top: 0; }
    .progress-bottom { bottom: 0; }

    .content {
        position: relative;
        z-index: 5;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        width: 100%;
        height: 100%;
    }

    .title {
        font-size: 8vh;
        font-weight: 700;
        opacity: 0.8;
        margin-bottom: 2vh;
        text-transform: uppercase;
        letter-spacing: 0.05em;
    }

    .main-timer {
        font-size: 35vh;
        font-weight: 800;
        line-height: 1;
        font-variant-numeric: tabular-nums;
        text-shadow: 0 4px 10px rgba(0,0,0,0.3);
    }
    
    .main-timer.empty {
        opacity: 0.3;
    }

    .sec-timer {
        font-size: 10vh;
        font-weight: 600;
        opacity: 0.6;
        margin-top: 2vh;
        font-variant-numeric: tabular-nums;
    }

    .message-container {
        position: absolute;
        bottom: 8vh;
        width: 90%;
        display: flex;
        justify-content: center;
    }

    .message {
        background: rgba(0,0,0,0.8);
        color: white;
        padding: 2vh 4vh;
        border-radius: 2vh;
        font-size: 6vh;
        font-weight: 700;
        box-shadow: 0 10px 30px rgba(0,0,0,0.5);
        border: 4px solid #f0008c; /* Optional accent border */
    }
</style>
