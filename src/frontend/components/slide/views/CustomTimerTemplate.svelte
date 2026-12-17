<script lang="ts">
    import { DEFAULT_TIMER_CSS, DEFAULT_TIMER_HTML } from "../../drawer/timers/timerTemplate"
    import CustomTemplateRenderer from "./CustomTemplateRenderer.svelte"

    // Thin timer-flavored wrapper around the generic custom template engine.

    export let html = DEFAULT_TIMER_HTML
    export let css = DEFAULT_TIMER_CSS
    export let js = ""
    export let time = "00:00"
    export let name = "Timer"
    export let progress = 100
    export let seconds = 0
    export let background = ""
    export let color = "#32D583"
    export let paused = true
    export let message = ""

    const TIMER_TOKENS = ["time", "name", "progress", "seconds", "background", "color", "state", "message"]

    $: state = paused ? "paused" : "running"

    $: values = {
        time,
        name,
        progress: String(Math.round(progress)),
        seconds: String(Math.round(seconds)),
        background,
        color,
        state,
        message
    }

    $: dataset = {
        progress: String(Math.round(progress)),
        state,
        message: message ? "on" : "off",
        tone: progress > 50 ? "green" : progress > 20 ? "orange" : "red"
    }

    $: cssVariables = {
        "--timer-progress": String(progress),
        "--timer-seconds": String(seconds),
        "--timer-color": color,
        "--timer-background-image": background ? `url(${JSON.stringify(background)})` : "none"
    }
</script>

<CustomTemplateRenderer html={html || DEFAULT_TIMER_HTML} css={css || DEFAULT_TIMER_CSS} {js} tokens={TIMER_TOKENS} {values} {dataset} {cssVariables} apiName="timer" />
