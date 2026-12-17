<script lang="ts">
    import type { Item } from "../../../../types/Show"
    import { encodeFilePath } from "../../helpers/media"
    import CustomTemplateRenderer from "./CustomTemplateRenderer.svelte"

    export let item: Item

    $: data = item?.customTemplate
    $: visual = data?.visual || {}
    $: backgroundImage = encodeFilePath(visual.backgroundImage || "")

    $: tokens = data?.tokens || Object.keys(data?.values || {})
    $: apiName = data?.apiName || "template"
    $: freezeAfter = data?.freezeAfter || 0

    $: cssVariables = {
        "--template-background-image": backgroundImage ? `url(${JSON.stringify(backgroundImage)})` : "none"
    }
</script>

{#if data}
    <CustomTemplateRenderer html={visual.html || ""} css={visual.css || ""} js={visual.js || ""} {tokens} values={data.values || {}} dataset={data.dataset || {}} {cssVariables} {apiName} {freezeAfter} />
{/if}
