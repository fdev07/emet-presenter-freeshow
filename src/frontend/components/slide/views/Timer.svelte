<script lang="ts">
    import { onDestroy } from "svelte"
    import type { StageItem } from "../../../../types/Stage"
    import type { Item } from "../../../../types/Show"
    import { activeDrawerTab, activeTimers, drawer, timerMessage, timers } from "../../../stores"
    import { DEFAULT_TIMER_CSS, DEFAULT_TIMER_HTML } from "../../drawer/timers/timerTemplate"
    import { getCurrentTimerValue, getTimerDynamicValue } from "../../drawer/timers/timers"
    import { setDrawerTabData } from "../../helpers/historyHelpers"
    import { encodeFilePath } from "../../helpers/media"
    import { getStyles } from "../../helpers/style"
    import { joinTimeBig } from "../../helpers/time"
    import CustomTimerTemplate from "./CustomTimerTemplate.svelte"

    export let item: null | Item | StageItem = null
    export let id: string
    export let today: Date
    export let style = ""
    export let edit = false
    export let showMs = false

    $: ref = { id }
    $: presentationMode = !!item?.timer?.presentationMode
    // Quick output items carry a complete snapshot so the real output does not
    // depend on the timer store arriving before the item definition.
    $: timer = presentationMode ? { ...($timers[id] || {}), ...(item?.timer || {}) } : $timers[id] || item?.timer || {}
    $: visual = presentationMode ? item?.timer?.visual || timer.visual || {} : timer.visual || item?.timer?.visual || {}
    $: templateHTML = visual.html || DEFAULT_TIMER_HTML
    $: templateCSS = visual.css || DEFAULT_TIMER_CSS
    $: templateJS = visual.js || ""
    $: backgroundImage = encodeFilePath(visual.backgroundImage || "")

    let timeValue = "00:00"
    let currentTime = 0
    let ms = 0

    $: if (timer?.type) currentTime = getCurrentTimerValue(timer, ref, today, $activeTimers, updateDynamic)
    else currentTime = 0
    $: timeValue = joinTimeBig(currentTime, item?.timer?.showHours !== false)

    $: startValue = timer.startDynamic !== undefined ? (getTimerDynamicValue(timer.startDynamic) ?? 0) : timer.start || 0
    $: endValue = timer.endDynamic !== undefined ? (getTimerDynamicValue(timer.endDynamic) ?? 0) : timer.end || 0
    $: min = Math.min(startValue, endValue)
    $: max = Math.max(startValue, endValue)
    $: timerRange = max - min
    $: percentage = timerRange ? Math.max(0, Math.min(100, ((currentTime - min) / timerRange) * 100)) : 100
    $: presentationDuration = item?.timer?.presentationDuration || timerRange || 1
    $: remainingPercentage = timer.type === "counter" && timerRange ? Math.max(0, Math.min(100, ((startValue < endValue ? endValue - currentTime : currentTime - endValue) / timerRange) * 100)) : Math.max(0, Math.min(100, (currentTime / presentationDuration) * 100))
    $: progressColor = remainingPercentage > 50 ? "#32D583" : remainingPercentage > 20 ? "#FFAE36" : "#FF4D4F"
    $: itemColor = getStyles(item?.style)?.color || "#ffffff"
    $: alignStyle = (item as any)?.alignX ? "" : (item?.align || "justify-content: center;").replaceAll("text-align", "justify-content")

    $: overflow = timer.overflow && getTimerOverflow(currentTime)
    $: negative = (timer?.start || 0) > (timer?.end || 0) || currentTime < 0
    $: shouldWarn = !!timer.warn && getTimerOverflow(currentTime, (timer.warnOffset || 30) + 1)
    $: timerStateColor = overflow ? timer.overflowColor || "#FF4136" : shouldWarn ? timer.warnColor || "#FF8000" : progressColor

    function getTimerOverflow(time: number, offset = 0) {
        if (currentTime < 0) return true
        if (timer.type !== "counter") return time <= offset

        const start = timer.start || 0
        const end = timer.end || 0
        if (start < end) return time + offset > end
        return time - offset < end
    }

    function openInDrawer() {
        if (!edit) return

        setDrawerTabData("functions", "timer")
        activeDrawerTab.set("functions")
        if ($drawer.height <= 40) drawer.set({ height: $drawer.stored || 300, stored: null })
    }

    let blinkingInterval: NodeJS.Timeout | null = null
    let blinkingOff = false
    const BLINK_INTERVAL = 1200

    $: if (shouldWarn && !overflow && timer.warnFlash) startBlinking()
    else stopBlinking()

    function startBlinking() {
        if (blinkingInterval) return
        blinkingInterval = setInterval(() => {
            blinkingOff = true
            setTimeout(() => (blinkingOff = false), BLINK_INTERVAL * 0.2)
        }, BLINK_INTERVAL)
    }

    function stopBlinking() {
        if (blinkingInterval) clearInterval(blinkingInterval)
        blinkingInterval = null
    }

    $: playingTimer = $activeTimers.find((activeTimer) => activeTimer.id === ref.id)
    $: isPaused = playingTimer?.paused
    $: templatePaused = timer.type === "counter" ? isPaused !== false : false
    $: showTimerValue = !shouldWarn || isPaused || !blinkingOff
    $: templateTime = showTimerValue ? `${overflow && negative ? "-" : ""}${timeValue}${showMs ? "." + ms.toString().padStart(2, "0") : ""}` : ""

    // mensaje escrito desde el panel de Timers: si la plantilla usa {{message}} lo muestra ella,
    // si no, se dibuja la franja de mensaje automática encima del timer
    $: message = ($timerMessage?.text || "").trim()
    $: templateUsesMessage = presentationMode && /\{\{\s*message\s*\}\}|values\.message|data-message|\[data-message/.test(templateHTML + templateCSS + templateJS)
    // solo en el timer enviado al output desde el panel (no en la lista de timers ni en timers dentro de shows)
    $: isQuickTimerItem = !!item && (item as any).timer?.presentationDuration !== undefined
    $: showMessageBanner = !!message && isQuickTimerItem && !templateUsesMessage && item?.timer?.viewType !== "line" && item?.timer?.viewType !== "circle"

    $: hasDynamicValues = timer.startDynamic !== undefined || timer.endDynamic !== undefined
    $: if (hasDynamicValues) startDynamicInterval()
    else stopDynamicInterval()

    let dynamicInterval: NodeJS.Timeout | null = null
    let updateDynamic = 0
    function startDynamicInterval() {
        stopDynamicInterval()
        dynamicInterval = setInterval(() => updateDynamic++, 5000)
    }
    function stopDynamicInterval() {
        if (dynamicInterval) clearInterval(dynamicInterval)
        dynamicInterval = null
    }

    onDestroy(() => {
        stopBlinking()
        stopDynamicInterval()
    })
</script>

{#if presentationMode}
    <CustomTimerTemplate html={templateHTML} css={templateCSS} js={templateJS} time={templateTime} name={timer.name || "Timer"} progress={remainingPercentage} seconds={currentTime} background={backgroundImage} color={timerStateColor} paused={templatePaused} {message} />
{:else if item?.timer?.viewType === "line"}
    <div class="line" style="width: {percentage}%;background-color: {itemColor};" on:dblclick={openInDrawer} />
{:else if item?.timer?.viewType === "circle"}
    <div class="circle" class:mask={item?.timer?.circleMask} style="--percentage: {percentage};--color: {itemColor};" on:dblclick={openInDrawer} />
{:else}
    <div class="align autoFontSize" style="{style}{alignStyle}" on:dblclick={openInDrawer}>
        <div style="display: flex;white-space: nowrap;color: {timerStateColor};">
            {#if showTimerValue}
                {#if overflow && negative}<span>-</span>{/if}
                {timeValue}{#if showMs}.{ms.toString().padStart(2, "0")}{/if}
            {/if}
        </div>
    </div>
{/if}

{#if showMessageBanner}
    <div class="timer-message-layer">
        {#key $timerMessage.stamp}
            <div class="timer-message" style="--message-color: {timerStateColor};">{message}</div>
        {/key}
    </div>
{/if}

<style>
    .align {
        display: flex;
        justify-content: center;
        justify-content: var(--text-align);
        height: 100%;
        align-items: center;
    }

    .timer-message-layer {
        position: absolute;
        inset: 0;
        z-index: 2;
        display: flex;
        align-items: flex-end;
        justify-content: center;
        padding: 0 5% 6%;
        pointer-events: none;
        container-type: size;
    }

    .timer-message {
        max-width: 100%;
        padding: 0.45em 1em;
        border-left: 0.22em solid var(--message-color);
        border-radius: 0.35em;
        background: rgb(0 0 0 / 0.78);
        box-shadow: 0 0.4em 1.6em rgb(0 0 0 / 0.5);
        color: #ffffff;
        font-size: clamp(14px, 7.5cqh, 96px);
        font-weight: 700;
        line-height: 1.15;
        text-align: center;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        animation: timer-message-in 450ms cubic-bezier(0.22, 1, 0.36, 1) both;
    }

    @keyframes timer-message-in {
        from {
            opacity: 0;
            transform: translateY(30%) scale(0.96);
        }
    }

    .line {
        height: 100%;
        background-color: white;
        transition: 1s width linear;
    }

    .circle {
        --percentage: 100;
        --lineWidth: 22px;
        --color: white;

        height: 100%;
        width: 100%;
    }

    .circle:before {
        content: "";
        position: absolute;
        inset: 0;
        background:
            radial-gradient(farthest-side, var(--color) 98%, #0000) top/var(--lineWidth) var(--lineWidth) no-repeat,
            conic-gradient(var(--color) calc(var(--percentage) * 1%), #0000 0);
        background-size:
            0 0,
            auto;
    }

    .circle.mask:before {
        -webkit-mask: radial-gradient(farthest-side, #0000 calc(99% - var(--lineWidth)), #000 calc(100% - var(--lineWidth)));
        mask: radial-gradient(farthest-side, #0000 calc(99% - var(--lineWidth)), #000 calc(100% - var(--lineWidth)));
    }
</style>
