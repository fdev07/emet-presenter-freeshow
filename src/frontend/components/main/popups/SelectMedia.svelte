<script lang="ts">
    import { activePopup, linkingTimerId, media, timers } from "../../../stores"
    import { formatSearch } from "../../../utils/search"
    import VirtualList from "../../drawer/VirtualList.svelte"
    import { getFileName } from "../../helpers/media"
    import T from "../../helpers/T.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import MaterialTextInput from "../../inputs/MaterialTextInput.svelte"
    import Center from "../../system/Center.svelte"

    $: mediaPaths = Object.keys($media)
    $: mediaItems = mediaPaths.map(path => {
        let name = $media[path]?.name || getFileName(path)
        return { path, name }
    }).sort((a, b) => a.name.localeCompare(b.name))

    let searchValue = ""
    $: searchedItems = searchValue.length < 2 ? mediaItems : mediaItems.filter(m => formatSearch(m.name).includes(searchValue))

    function search(value: string | null = null) {
        searchValue = formatSearch(value || "")
        document.querySelector("svelte-virtual-list-viewport")?.scrollTo(0, 0)
    }

    function selectMedia(item: any) {
        if ($linkingTimerId) {
            media.update(m => {
                if (!m[item.path]) m[item.path] = {}
                if (m[item.path].linkedTimerId === $linkingTimerId) {
                    delete m[item.path].linkedTimerId // Toggle off
                } else {
                    m[item.path].linkedTimerId = $linkingTimerId // Link to current timer
                }
                return m
            })
            linkingTimerId.set("")
            activePopup.set(null)
        }
    }
</script>

<MaterialTextInput label="main.search" value="" on:input={(e) => search(e.detail)} autofocus />

<div class="list">
    {#if mediaItems.length}
        {#if searchValue.length > 1 && searchedItems.length === 0}
            <Center size={1.2} faded><T id="empty.search" /></Center>
        {:else}
            <VirtualList items={searchedItems} let:item={mediaItem}>
                <MaterialButton style="width: 100%;font-weight: normal;justify-content: start;padding: 4px 12px;display: flex;justify-content: space-between;" on:click={() => selectMedia(mediaItem)}>
                    <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">{mediaItem.name}</span>
                    {#if $media[mediaItem.path]?.linkedTimerId}
                        <span style="opacity: 0.5; font-size: 0.8em; white-space: nowrap; margin-left: 10px;">
                            (Linked to: {$timers[$media[mediaItem.path].linkedTimerId]?.name || "Unknown"})
                        </span>
                    {/if}
                </MaterialButton>
            </VirtualList>
        {/if}
    {:else}
        <Center size={1.2} faded>
            No Media Found
        </Center>
    {/if}
</div>

<style>
    .list {
        display: flex;
        flex-direction: column;
        width: 50vw;
        max-height: 50vh;
        margin-top: 10px;
        overflow: auto;

        background-color: var(--primary-darker);
        border-radius: 8px;
        border: 2px solid var(--primary-lighter);
    }

    .list :global(svelte-virtual-list-viewport) {
        height: 100vh !important;
        padding: 10px 0;
    }
    .list :global(svelte-virtual-list-row:nth-child(odd)) {
        background-color: rgb(0 0 20 / 0.12);
    }
</style>
