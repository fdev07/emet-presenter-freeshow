<script lang="ts">
    import { createEventDispatcher, onDestroy, onMount } from "svelte"
    import { Main } from "../../../types/IPC/Main"
    import { requestMain } from "../../IPC/main"

    // mirrors the interactive web control view (its webContents) onto the output,
    // by streaming captured frames at ~60fps — the same approach used to clone outputs
    export let webContentsId: number | undefined

    let imgElem: HTMLImageElement | undefined
    let isDestroyed = false
    let currentFrameRequest: number | null = null
    let currentBlobUrl: string | null = null

    const dispatch = createEventDispatcher()

    onMount(() => {
        dispatch("loaded", true)
        requestNextFrame()
    })

    onDestroy(() => {
        isDestroyed = true
        if (currentFrameRequest !== null) cancelAnimationFrame(currentFrameRequest)
        if (currentBlobUrl) URL.revokeObjectURL(currentBlobUrl)
    })

    // adaptive pacing: heavy frames (QHD/4K) saturate the main process at 60fps —
    // when captures get slow, cap the stream at ~30fps so everything stays smooth
    let heavyScore = 0

    async function requestNextFrame() {
        if (isDestroyed) return

        let elapsed = 0
        try {
            if (webContentsId) {
                const started = performance.now()
                const capturePromise = requestMain(Main.NATIVE_WINDOW_CAPTURE, { webContentsId })
                const timeoutPromise = new Promise((resolve) => setTimeout(() => resolve(null), 1000))
                const rawData = (await Promise.race([capturePromise, timeoutPromise])) as Uint8Array | null
                elapsed = performance.now() - started

                // keep the last frame if a capture fails (e.g. the control view is momentarily unmounted)
                if (rawData && imgElem && !isDestroyed) {
                    const blob = new Blob([rawData], { type: "image/jpeg" })
                    const url = URL.createObjectURL(blob)
                    imgElem.src = url

                    // revoke old URL to avoid memory leaks
                    if (currentBlobUrl) URL.revokeObjectURL(currentBlobUrl)
                    currentBlobUrl = url
                }
            }
        } catch (e) {
            console.error("Web stream capture failed", e)
        }

        if (isDestroyed) return

        heavyScore = elapsed > 12 ? Math.min(heavyScore + 1, 60) : Math.max(heavyScore - 1, 0)
        const targetInterval = heavyScore > 5 ? 33 : 0
        const wait = Math.max(0, targetInterval - elapsed)

        if (wait > 0) setTimeout(() => (currentFrameRequest = requestAnimationFrame(requestNextFrame)), wait)
        else currentFrameRequest = requestAnimationFrame(requestNextFrame)
    }
</script>

<!-- svelte-ignore a11y-missing-attribute -->
<img bind:this={imgElem} class={$$props.class} style="{$$props.style || ''};object-fit: contain;" />
