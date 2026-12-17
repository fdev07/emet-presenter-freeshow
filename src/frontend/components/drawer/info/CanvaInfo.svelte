<script context="module" lang="ts">
    // cache fetched slide previews per design so re-selecting a presentation is instant
    const slidesCache = new Map<string, { url?: string; thumbnail?: string; name?: string }[]>()
</script>

<script lang="ts">
    import { Main } from "../../../../types/IPC/Main"
    import { addCanvaPresentationAsShow } from "../../../converters/canvaPresentation"
    import { addProjectItem } from "../../../converters/project"
    import { requestMain } from "../../../IPC/main"
    import { activeCanvaPresentation, outLocked } from "../../../stores"
    import { newToast } from "../../../utils/common"
    import { parseCanvaUrl, presentCanvaLive } from "../../helpers/canva"
    import T from "../../helpers/T.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import MaterialTextInput from "../../inputs/MaterialTextInput.svelte"
    import InfoMetadata from "./InfoMetadata.svelte"
    import Loader from "../../main/Loader.svelte"

    $: selectedPresentation = $activeCanvaPresentation
    $: presentationInfo = [
        { label: "export.slides", value: selectedPresentation?.slideCount },
        { label: "ID", value: selectedPresentation?.designId },
        { label: "inputs.url", value: selectedPresentation ? (selectedPresentation.slug ? `https://canva.com/design/${selectedPresentation.designId}/${selectedPresentation.slug}/view` : `https://canva.com/design/${selectedPresentation.designId}/view`) : "", type: "url" }
    ]

    function convertPresentation() {
        if (!selectedPresentation) return
        addCanvaPresentationAsShow(selectedPresentation)
    }

    // static preview thumbnail of every slide (fast — uses page metadata, no export wait),
    // so the whole presentation can be reviewed at a glance before adding it / presenting
    let slides: { url?: string; thumbnail?: string; name?: string }[] = []
    let loadingSlides = false
    $: loadSlides(selectedPresentation?.designId)
    async function loadSlides(designId: string | undefined) {
        if (!designId) {
            slides = []
            loadingSlides = false
            return
        }
        if (slidesCache.has(designId)) {
            slides = slidesCache.get(designId)!
            loadingSlides = false
            return
        }

        slides = []
        loadingSlides = true
        const result = await requestMain(Main.GET_PROVIDER_CONTENT, { providerId: "canva", key: `presentation:${designId}` }).catch(() => null)
        // the selection may have changed while we were loading
        if (selectedPresentation?.designId !== designId) return

        loadingSlides = false
        if (Array.isArray(result) && result.length) {
            slides = result as any[]
            slidesCache.set(designId, slides)
        }
    }

    // the URL slug works as a public access token for link-shared designs,
    // for private designs the embed relies on the Canva session login instead
    let loadingEmbed = false
    async function getSlug(): Promise<string> {
        const presentation = selectedPresentation
        if (!presentation) return ""
        if (presentation.slug) return presentation.slug

        loadingEmbed = true
        const embedData = await requestMain(Main.GET_PROVIDER_CONTENT, { providerId: "canva", key: `presentation-embed:${presentation.designId}` }).catch(() => null)
        loadingEmbed = false

        const slug = (embedData?.[0] as any)?.slug || ""
        if (slug) activeCanvaPresentation.update((a) => (a?.designId === presentation.designId ? { ...a, slug } : a))
        return slug
    }

    // present the live Canva embed (animations included), controlled from the output preview
    async function presentLive() {
        if (!selectedPresentation || $outLocked || loadingEmbed) return
        const presentation = selectedPresentation
        const slug = await getSlug()

        presentCanvaLive({ designId: presentation.designId, slug, name: presentation.presentationName, pageCount: presentation.slideCount })
    }

    // keep the presentation at hand in the project list
    async function addToProject() {
        if (!selectedPresentation || loadingEmbed) return
        const presentation = selectedPresentation
        const slug = await getSlug()

        addProjectItem({
            id: presentation.designId,
            type: "canva",
            name: presentation.presentationName || "Canva",
            data: { designId: presentation.designId, slug, name: presentation.presentationName, pageCount: presentation.slideCount, thumbnail: presentation.thumbnail }
        })
    }

    // private designs need a Canva browser session in the embedded webviews to avoid 403
    let loggingIn = false
    async function canvaLogin() {
        if (loggingIn) return
        loggingIn = true

        const result = await requestMain(Main.CANVA_SESSION_LOGIN).catch(() => null)
        loggingIn = false

        if (result?.loggedIn) newToast("main.finished")
    }

    // present any (publicly shared) Canva design from a pasted link
    let pastedUrl = ""
    $: parsedLink = parseCanvaUrl(pastedUrl)
    // canva.link short URLs (and links without a slug) get resolved by following their redirect
    $: linkUsable = !!parsedLink?.slug || /canva\.(link|com|cn)\//.test(pastedUrl)

    let resolvingLink = false
    async function resolveLink(): Promise<{ designId: string; slug: string } | null> {
        if (parsedLink?.slug) return parsedLink

        resolvingLink = true
        const resolved = await requestMain(Main.GET_PROVIDER_CONTENT, { providerId: "canva", key: `canva-link:${pastedUrl.trim()}` }).catch(() => null)
        resolvingLink = false

        const item = resolved?.[0] as any
        if (item?.mediaId) return { designId: item.mediaId, slug: item.slug || "" }

        // no slug found, still works for logged in sessions / own designs
        if (parsedLink) return parsedLink

        newToast("Could not resolve the Canva link")
        return null
    }

    async function presentFromLink() {
        if (!linkUsable || $outLocked || resolvingLink) return
        const link = await resolveLink()
        if (!link) return

        presentCanvaLive({ designId: link.designId, slug: link.slug, name: "Canva" })
    }

    async function addLinkToProject() {
        if (!linkUsable || resolvingLink) return
        const link = await resolveLink()
        if (!link) return

        addProjectItem({
            id: link.designId,
            type: "canva",
            name: "Canva",
            data: { designId: link.designId, slug: link.slug, name: "Canva" }
        })
    }
</script>

<div class="scroll">
    {#if selectedPresentation}
        {#if selectedPresentation.thumbnail}
            <img class="thumbnail" src={selectedPresentation.thumbnail} alt={selectedPresentation.presentationName} draggable="false" />
        {/if}

        <div style="padding: 5px;padding-top: 0;">
            <InfoMetadata title={selectedPresentation.presentationName} info={presentationInfo} />

            <div class="actions">
                <MaterialButton variant="outlined" icon="play" disabled={$outLocked || loadingEmbed} on:click={presentLive}>
                    <T id="canva.present_live" />
                </MaterialButton>
                <MaterialButton variant="outlined" icon="project" disabled={loadingEmbed} on:click={addToProject}>
                    <T id="context.addToProject" />
                </MaterialButton>
                <MaterialButton variant="outlined" icon="slide" title="new.show_convert" on:click={convertPresentation}>
                    <T id="new.show_convert" />
                </MaterialButton>
                <MaterialButton variant="outlined" icon="login" disabled={loggingIn} on:click={canvaLogin}>
                    <T id="canva.login" />
                </MaterialButton>
            </div>
        </div>

        {#if loadingSlides || slides.length}
            <div class="slides">
                <p class="slides-title"><T id="export.slides" />{slides.length ? ` (${slides.length})` : ""}</p>

                {#if loadingSlides && !slides.length}
                    <div class="slides-loading"><Loader size={0.8} /></div>
                {:else}
                    <div class="slides-grid">
                        {#each slides as slide, i}
                            <div class="slide" title={slide.name || `Slide ${i + 1}`}>
                                <img src={slide.thumbnail || slide.url} alt={slide.name || `Slide ${i + 1}`} loading="lazy" draggable="false" />
                                <span class="slide-num">{i + 1}</span>
                            </div>
                        {/each}
                    </div>
                {/if}
            </div>
        {/if}
    {:else}
        <div style="padding: 10px;">
            <p class="link-title"><T id="canva.from_link" /></p>

            <MaterialTextInput label="inputs.url" value={pastedUrl} placeholder="canva.com/design/..." on:change={(e) => (pastedUrl = e.detail)} pasteBtn />

            <div class="actions" style="margin-top: 10px;">
                <MaterialButton variant="outlined" icon="play" disabled={!linkUsable || $outLocked || resolvingLink} on:click={presentFromLink}>
                    <T id="canva.present_live" />
                </MaterialButton>
                <MaterialButton variant="outlined" icon="project" disabled={!linkUsable || resolvingLink} on:click={addLinkToProject}>
                    <T id="context.addToProject" />
                </MaterialButton>
            </div>
        </div>
    {/if}
</div>

<style>
    .scroll {
        flex: 1;
        overflow-y: auto;
        overflow-x: hidden;
    }

    .thumbnail {
        width: 100%;
        object-fit: cover;
    }

    .actions {
        display: flex;
        flex-direction: column;
        margin: 0 5px;
    }

    .link-title {
        font-weight: 600;
        margin-bottom: 8px;
        opacity: 0.8;
    }

    .slides {
        padding: 0 10px 15px;
    }
    .slides-title {
        font-weight: 600;
        opacity: 0.8;
        margin: 10px 0 8px;
    }
    .slides-loading {
        display: flex;
        justify-content: center;
        padding: 20px 0;
    }
    .slides-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(110px, 1fr));
        gap: 6px;
    }
    .slide {
        position: relative;
        aspect-ratio: 16 / 9;
        background-color: var(--primary-darkest);
        border-radius: 4px;
        overflow: hidden;
    }
    .slide img {
        width: 100%;
        height: 100%;
        object-fit: contain;
    }
    .slide-num {
        position: absolute;
        bottom: 2px;
        inset-inline-start: 4px;
        font-size: 0.7em;
        padding: 1px 5px;
        border-radius: 4px;
        background-color: rgb(0 0 0 / 0.6);
        color: #fff;
    }
</style>
