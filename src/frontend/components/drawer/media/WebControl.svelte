<script lang="ts">
    import { activePage, activeShow, outputs, playerVideos } from "../../../stores"
    import Icon from "../../helpers/Icon.svelte"
    import { findMatchingOut } from "../../helpers/output"
    import T from "../../helpers/T.svelte"
    import { addWebLink, getWebName } from "../../helpers/web"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import MaterialTextInput from "../../inputs/MaterialTextInput.svelte"
    import Center from "../../system/Center.svelte"
    import SelectElem from "../../system/SelectElem.svelte"
    import Card from "../Card.svelte"

    let inputUrl = ""

    // web links are kept in the (persisted) playerVideos store with type "web" — like the YouTube tab
    $: links = Object.entries($playerVideos)
        .filter(([, v]) => (v as any).type === "web")
        .map(([rid, v]) => ({ rid, url: (v as any).id as string, name: (v as any).name as string }))

    function add() {
        if (!inputUrl.trim()) return
        addWebLink(inputUrl)
        inputUrl = ""
    }

    // open the link in the center area to navigate/control it
    function open(url: string, name: string) {
        activeShow.set({ id: url, type: "web", data: { url, name } } as any)
        activePage.set("show")
    }

    function favicon(url: string): string {
        try {
            return `https://www.google.com/s2/favicons?domain=${new URL(url).hostname}&sz=128`
        } catch {
            return ""
        }
    }
</script>

<div class="web-tab">
    <div class="add">
        <div style="flex: 1;">
            <MaterialTextInput label="inputs.url" value={inputUrl} placeholder="https://..." on:input={(e) => (inputUrl = e.detail)} on:change={(e) => (inputUrl = e.detail)} on:keydown={(e) => e.key === "Enter" && add()} pasteBtn />
        </div>
        <MaterialButton variant="outlined" icon="add" disabled={!inputUrl.trim()} on:click={add}>
            <T id="settings.add" />
        </MaterialButton>
    </div>

    {#if links.length}
        <div class="cards">
            {#each links as link}
                <Card class="context #web_card" label={link.name || getWebName(link.url)} title={link.url} preview={$activeShow?.id === link.url} active={findMatchingOut(link.url, $outputs) !== null} on:click={() => open(link.url, link.name)} on:dblclick={() => open(link.url, link.name)}>
                    <SelectElem id="web" data={link.rid} style="width: 100%;" draggable>
                        <div class="thumb">
                            {#if favicon(link.url)}
                                <img src={favicon(link.url)} alt="" />
                            {:else}
                                <Icon id="web" size={2} white />
                            {/if}
                        </div>
                    </SelectElem>
                </Card>
            {/each}
        </div>
    {:else}
        <Center faded>
            <T id="empty.general" />
        </Center>
    {/if}
</div>

<style>
    .web-tab {
        display: flex;
        flex-direction: column;
        width: 100%;
        height: 100%;
    }

    .add {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 10px;
    }

    .cards {
        flex: 1;
        overflow-y: auto;
        display: flex;
        flex-wrap: wrap;
        align-content: flex-start;
    }

    .thumb {
        width: 100%;
        height: 100%;
        display: flex;
        align-items: center;
        justify-content: center;
        background-color: var(--primary-darkest);
    }
    .thumb img {
        width: 48px;
        height: 48px;
    }
</style>
