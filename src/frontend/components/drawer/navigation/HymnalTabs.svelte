<script lang="ts">
    import { onMount, onDestroy } from "svelte"
    import { drawerTabsData, hymnals, labelsDisabled, activeHymn, hymnalsCache } from "../../../stores"
    import { receiveToMain, destroyMain, sendMain } from "../../../IPC/main"
    import { Main } from "../../../../types/IPC/Main"
    import { ToMain } from "../../../../types/IPC/ToMain"
    import { uid } from "uid"
    import Icon from "../../helpers/Icon.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import { invalidateAudioCache } from "../hymnal/hymnal"

    $: activeSubTab = $drawerTabsData.hymnal?.activeSubTab || ""
    $: hymnalEntries = Object.entries($hymnals).map(([id, val]) => ({ id, ...(val as any) }))

    function selectHymnal(id: string) {
        drawerTabsData.update((d) => {
            if (!d.hymnal) d.hymnal = {}
            d.hymnal.activeSubTab = id
            return d
        })
    }

    function deleteHymnal(id: string) {
        // Clear audio caches for this hymnal
        const meta = $hymnals[id] as any
        if (meta?.audioDir) invalidateAudioCache(meta.audioDir)
        if (meta?.tracksDir) invalidateAudioCache(meta.tracksDir)

        // Remove from cache
        hymnalsCache.update((c) => {
            delete c[id]
            return c
        })

        // Remove from store
        hymnals.update((h) => {
            delete h[id]
            return h
        })

        // If it was the active tab, switch to the first remaining
        if (activeSubTab === id) {
            const remaining = Object.keys($hymnals)
            drawerTabsData.update((d) => {
                if (!d.hymnal) d.hymnal = {}
                d.hymnal.activeSubTab = remaining[0] || ""
                return d
            })
        }

        // Clear active hymn if it was from this hymnal
        if ($activeHymn?.hymnalId === id) activeHymn.set(null)
    }

    onMount(() => {
        // Auto-select first hymnal if none is active
        if (!$drawerTabsData.hymnal?.activeSubTab && Object.keys($hymnals).length > 0) {
            selectHymnal(Object.keys($hymnals)[0])
        }
    })

    const PICK_ID = uid()

    let listenerId = receiveToMain(ToMain.OPEN_FILE2, (data) => {
        if (data.id !== PICK_ID || data.channel !== "HYMNAL" || !data.files?.length) return

        const path = data.files[0]
        const nameParts = path.split(/[\/\\]/)
        const filename = nameParts[nameParts.length - 1].replace(".json", "")

        const newId = uid()
        hymnals.update(h => {
            h[newId] = {
                name: filename,
                path: path
            }
            return h
        })
        // Auto-select the newly added hymnal
        setTimeout(() => selectHymnal(newId), 0)
    })

    onDestroy(() => destroyMain(listenerId))

    function newHymnal() {
        sendMain(Main.OPEN_FILE, { channel: "HYMNAL", id: PICK_ID, filter: { name: "JSON files", extensions: ["json"] }, multiple: false })
    }

    function updateName(id: string, value: string) {
        hymnals.update((a) => {
            a[id].name = value
            return a
        })
    }

    let editingId: string | null = null
    let editValue = ""

    function startEdit(id: string, name: string) {
        editingId = id
        editValue = name
    }

    function commitEdit(id: string) {
        if (editValue.trim()) updateName(id, editValue.trim())
        editingId = null
    }
</script>

<div class="hymnal-tabs">
    <div class="section-title">Himnarios Instalados</div>

    {#each hymnalEntries as hymnal}
        <div
            class="hymnal-row"
            class:active={activeSubTab === hymnal.id}
            on:click={() => selectHymnal(hymnal.id)}
            role="none"
        >
            <div class="hymnal-icon">
                <Icon id="hymnal" size={0.9} boxed />
            </div>

            {#if editingId === hymnal.id}
                <input
                    class="rename-input"
                    bind:value={editValue}
                    on:blur={() => commitEdit(hymnal.id)}
                    on:keydown={(e) => { if (e.key === "Enter") commitEdit(hymnal.id); if (e.key === "Escape") editingId = null }}
                    on:click|stopPropagation={() => {}}
                    autofocus
                />
            {:else}
                <span
                    class="hymnal-name"
                    on:dblclick|stopPropagation={() => startEdit(hymnal.id, hymnal.name)}
                    role="none"
                >{hymnal.name}</span>
            {/if}

            <button
                class="delete-btn"
                title="Eliminar himnario"
                on:click|stopPropagation={() => deleteHymnal(hymnal.id)}
            >
                <Icon id="close" size={0.7} white />
            </button>
        </div>
    {/each}

    <div style="padding: 8px;">
        <MaterialButton style="width: 100%;" title="Importar Himnario" variant="outlined" on:click={newHymnal} small>
            <Icon id="add" size={$labelsDisabled ? 0.9 : 1} white={$labelsDisabled} />
            {#if !$labelsDisabled}<span>Nuevo Himnario</span>{/if}
        </MaterialButton>
    </div>
</div>

<style>
    .hymnal-tabs {
        display: flex;
        flex-direction: column;
        padding: 8px 0;
    }

    .section-title {
        font-weight: 500;
        padding: 4px 14px;
        font-size: 0.8rem;
        opacity: 0.8;
        background: var(--primary-darkest);
        border-bottom: 1px solid var(--primary-lighter);
        border-top: 1px solid var(--primary-lighter);
        margin-bottom: 2px;
    }

    .hymnal-row {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 0.2em 0.64em;
        cursor: pointer;
        position: relative;
        transition: background-color 0.1s;
    }
    .hymnal-row:hover {
        background-color: var(--hover);
    }
    .hymnal-row.active {
        background-color: var(--focus);
        border-inline-start: 3px solid var(--secondary);
    }
    .hymnal-row:not(.active) {
        border-inline-start: 3px solid transparent;
    }

    .hymnal-icon {
        flex-shrink: 0;
        display: flex;
        align-items: center;
    }

    .hymnal-name {
        flex: 1;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        font-size: 0.95em;
        padding: 5px 0;
    }

    .rename-input {
        flex: 1;
        background: var(--primary);
        color: var(--text);
        border: 1px solid var(--secondary);
        border-radius: 4px;
        padding: 3px 6px;
        font-size: 0.9em;
        outline: none;
    }

    .delete-btn {
        flex-shrink: 0;
        width: 20px;
        height: 20px;
        border-radius: 50%;
        background-color: rgba(0, 0, 0, 0.4);
        border: none;
        display: none;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        padding: 0;
        transition: background-color 0.15s;
    }
    .delete-btn:hover {
        background-color: var(--secondary);
    }
    .hymnal-row:hover .delete-btn {
        display: flex;
    }
</style>
