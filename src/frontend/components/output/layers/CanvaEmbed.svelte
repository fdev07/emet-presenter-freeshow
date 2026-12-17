<script lang="ts">
    import { createEventDispatcher } from "svelte"
    import type { OutBackground } from "../../../../types/Show"
    import { currentWindow } from "../../../stores"

    export let data: OutBackground

    $: designId = data.id || ""
    $: slug = data.slug || ""
    $: src = designId ? (slug ? `https://www.canva.com/design/${designId}/${slug}/view?embed` : `https://www.canva.com/design/${designId}/view?embed`) : ""

    let webview: any
    let ready = false
    let currentPage = 1

    const dispatch = createEventDispatcher()

    // hides Canva's own embed chrome (arrows, page counter, menu & fullscreen buttons):
    // anything pinned to the bottom edge containing buttons - slide content is not made of buttons.
    // a MutationObserver keeps them hidden when Canva re-renders them after navigating
    const HIDE_CHROME_SCRIPT = `
        (() => {
            const hide = () => {
                document.querySelectorAll("body *").forEach((el) => {
                    if (!(el instanceof HTMLElement) || el.style.display === "none") return
                    if (el.tagName !== "BUTTON" && !el.querySelector("button")) return

                    const style = getComputedStyle(el)
                    if (style.position !== "fixed" && style.position !== "absolute") return

                    const rect = el.getBoundingClientRect()
                    if (rect.height > 0 && rect.height <= 120 && rect.bottom >= innerHeight - 64) el.style.setProperty("display", "none", "important")
                })
            }

            if (window.__fsHideTimeout === undefined && document.body) {
                new MutationObserver(() => {
                    clearTimeout(window.__fsHideTimeout)
                    window.__fsHideTimeout = setTimeout(hide, 100)
                }).observe(document.body, { childList: true, subtree: true })
            }
            hide()
        })()
    `
    function hideEmbedChrome() {
        if (!webview) return
        try {
            webview.executeJavaScript(HIDE_CHROME_SCRIPT)?.catch(() => null)
        } catch (err) {
            console.error("Could not hide Canva embed controls:", err)
        }
    }

    $: if (webview && !listenerAdded) addListener()
    let listenerAdded = false
    function addListener() {
        listenerAdded = true

        webview.addEventListener("dom-ready", () => {
            ready = true
            // don't steal keyboard focus in the main window, arrow keys are handled by FreeShow shortcuts
            if ($currentWindow === "output") webview.focus()
            else webview.setAudioMuted(true)
            dispatch("loaded", true)

            // embed content keeps loading after dom-ready
            hideEmbedChrome()
            setTimeout(hideEmbedChrome, 1500)
            setTimeout(hideEmbedChrome, 4000)

            // catch up if page was changed before the embed finished loading
            if (targetPage !== currentPage) navigate()
        })
    }

    // page is controlled through the outputs store (data.page), so output & previews stay in sync
    $: targetPage = data.page || 1
    $: if (ready && targetPage !== currentPage) navigate()
    function navigate() {
        const delta = targetPage - currentPage
        const keyCode = delta > 0 ? "Right" : "Left"

        for (let i = 0; i < Math.abs(delta); i++) {
            webview.sendInputEvent({ type: "keyDown", keyCode })
            webview.sendInputEvent({ type: "keyUp", keyCode })
        }

        currentPage = targetPage
    }
</script>

<div class="canva">
    <!-- block direct interaction: navigating inside the embed would desync the page counter & other outputs -->
    <div class="overlay" />
    <webview bind:this={webview} {src} />
</div>

<style>
    .canva {
        position: absolute;
        width: 100%;
        height: 100%;

        /* navigation happens through FreeShow to keep all outputs in sync */
        pointer-events: none;
    }

    .overlay {
        position: absolute;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        background-color: transparent;
        z-index: 1;
        pointer-events: initial;
    }

    webview {
        width: 100%;
        height: 100%;
    }
</style>
