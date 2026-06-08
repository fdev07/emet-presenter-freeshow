<script lang="ts">
    import { createEventDispatcher, onDestroy, onMount } from "svelte"
    import { requestMain } from "../../IPC/main"
    import { Main } from "../../../types/IPC/Main"

    export let id: string

    let imgElem: HTMLImageElement | undefined
    let isDestroyed = false
    let currentFrameRequest: number | null = null

    onMount(() => {
        dispatch("loaded", true)
        requestNextFrame()
    })

    onDestroy(() => {
        isDestroyed = true
        if (currentFrameRequest !== null) cancelAnimationFrame(currentFrameRequest)
        if (currentBlobUrl) URL.revokeObjectURL(currentBlobUrl)
    })

    let dispatch = createEventDispatcher()

    let currentBlobUrl: string | null = null

    async function requestNextFrame() {
        if (isDestroyed) return

        try {
            // Using requestMain instead of polling manually, allows async flow
            // Add a 1000ms timeout to prevent hanging if capturePage stalls during a video change
            const capturePromise = requestMain(Main.NATIVE_WINDOW_CAPTURE, { windowId: id })
            const timeoutPromise = new Promise((resolve) => setTimeout(() => resolve(null), 1000))
            
            const rawData = await Promise.race([capturePromise, timeoutPromise]) as Uint8Array | null
            
            if (rawData && imgElem && !isDestroyed) {
                const blob = new Blob([rawData], { type: "image/jpeg" })
                const url = URL.createObjectURL(blob)
                imgElem.src = url
                
                // Revoke old URL to avoid memory leaks
                if (currentBlobUrl) URL.revokeObjectURL(currentBlobUrl)
                currentBlobUrl = url
            }
        } catch (e) {
            console.error("Native window capture failed", e)
        }

        if (!isDestroyed) {
            // requestAnimationFrame natively targets 60fps (or monitor refresh rate)
            currentFrameRequest = requestAnimationFrame(requestNextFrame)
        }
    }
</script>

<!-- svelte-ignore a11y-missing-attribute -->
<img bind:this={imgElem} class={$$props.class} style={$$props.style} />
