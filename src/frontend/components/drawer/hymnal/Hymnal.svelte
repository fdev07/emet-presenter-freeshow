<script lang="ts">
    import { onMount, onDestroy } from "svelte"
    import { activeHymn, drawerTabsData, hymnals, hymnalsCache, outLocked, outputs, scriptureSettings } from "../../../stores"
    import { translateText } from "../../../utils/language"
    import Icon from "../../helpers/Icon.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import TextInput from "../../inputs/TextInput.svelte"
    import Loader from "../../main/Loader.svelte"
    import { ensureDefaultHymnal, loadHymnalData, playHymnal, stopHymnAudio, invalidateAudioCache } from "./hymnal"
    import { receiveToMain, destroyMain, sendMain } from "../../../IPC/main"
    import { Main } from "../../../../types/IPC/Main"
    import { ToMain } from "../../../../types/IPC/ToMain"
    import { uid } from "uid"

    export let active: string | null = null
    export let searchValue: string = ""

    // The left nav sets drawerTabsData.hymnal.activeSubTab to the hymnal ID when clicked
    $: activeTabId = $drawerTabsData.hymnal?.activeSubTab || ""
    $: activeHymnalId = activeTabId && activeTabId !== "all" ? activeTabId : Object.keys($hymnals)[0] || ""

    // Raw parsed array from JSON
    $: rawHymns = ($hymnalsCache[activeHymnalId] as any[]) || null

    // Filter
    $: filteredHymns = Array.isArray(rawHymns) ? rawHymns.filter((h: any) => !searchValue || h.number?.includes(searchValue) || h.title?.toLowerCase().includes(searchValue.toLowerCase())) : []

    // Load data when active hymnal changes
    $: if (activeHymnalId && !$hymnalsCache[activeHymnalId]) {
        loadHymnalData(activeHymnalId)
    }

    // Ensure default hymnal is registered
    onMount(() => {
        ensureDefaultHymnal()
    })

    // When the hymnal first loads and we have no selection, load data
    $: if (activeHymnalId && rawHymns === null) {
        loadHymnalData(activeHymnalId)
    }

    function selectHymn(hymn: any) {
        activeHymn.set({
            hymnalId: activeHymnalId,
            hymn,
            selectedSlideIndex: 0
        })
    }

    function selectSlide(index: number) {
        if (!$activeHymn) return
        activeHymn.update((h) => ({ ...h, selectedSlideIndex: index }))
        // call after store settles
        setTimeout(playHymnal, 0)
    }

    function onHymnDblClick(hymn: any) {
        selectHymn(hymn)
        // give store time to update, then play slide 0
        setTimeout(() => {
            activeHymn.update((h) => ({ ...h, selectedSlideIndex: 0 }))
            setTimeout(playHymnal, 0)
        }, 0)
    }

    function search(e: KeyboardEvent) {
        if (e.key === "Enter" && filteredHymns.length > 0) {
            onHymnDblClick(filteredHymns[0])
        }
    }

    function moveSelection(previous: boolean) {
        if (!$activeHymn?.hymn?.slides) return
        const currentIndex = $activeHymn.selectedSlideIndex ?? 0
        const newIndex = previous ? Math.max(0, currentIndex - 1) : Math.min($activeHymn.hymn.slides.length - 1, currentIndex + 1)
        selectSlide(newIndex)
    }

    function keydown(e: KeyboardEvent) {
        if (!$activeHymn?.hymn?.slides) return
        if (e.key === "ArrowDown" || e.key === "ArrowRight") {
            if (e.ctrlKey || e.metaKey) return
            e.preventDefault()
            e.stopImmediatePropagation()
            moveSelection(false)
        } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
            if (e.ctrlKey || e.metaKey) return
            e.preventDefault()
            e.stopImmediatePropagation()
            moveSelection(true)
        }
    }

    function handleAudioModeChange() {
        if ($scriptureSettings.hymnalAudioMode === "lyrics") {
            stopHymnAudio()
        } else {
            if (isActiveInOutput) {
                playHymnal()
            }
        }
    }

    function handleInput(e: Event) {
        searchValue = (e.target as HTMLInputElement).value
    }

    $: isActiveInOutput =
        $outputs &&
        Object.values($outputs).some((o: any) => {
            const slide = o?.out?.slide
            if (slide?.id !== "temp") return false
            const catId = slide?.categoryId || ""
            return $hymnals[catId] !== undefined || catId.includes("hymn") || catId.includes("himn")
        })

    // ---- Audio directory pickers ----
    const AUDIO_PICK_ID = uid()
    const TRACKS_PICK_ID = uid()

    let audioDirListenerId = receiveToMain(ToMain.OPEN_FOLDER2, (data) => {
        if (!data.path) return
        if (data.channel !== AUDIO_PICK_ID && data.channel !== TRACKS_PICK_ID) return
        const isTrack = data.channel === TRACKS_PICK_ID
        const field = isTrack ? "tracksDir" : "audioDir"
        const oldDir = $hymnals[activeHymnalId]?.[field]
        if (oldDir) invalidateAudioCache(oldDir)
        hymnals.update((h) => {
            if (!h[activeHymnalId]) return h
            h[activeHymnalId] = { ...h[activeHymnalId], [field]: data.path }
            return h
        })
    })
    onDestroy(() => destroyMain(audioDirListenerId))

    function pickAudioDir() {
        const currentDir = $hymnals[activeHymnalId]?.audioDir
        sendMain(Main.OPEN_FOLDER, { channel: AUDIO_PICK_ID, title: "Carpeta de audio cantado", path: currentDir })
    }

    function pickTracksDir() {
        const currentDir = $hymnals[activeHymnalId]?.tracksDir
        sendMain(Main.OPEN_FOLDER, { channel: TRACKS_PICK_ID, title: "Carpeta de pistas", path: currentDir })
    }

    $: activeAudioDir = $hymnals[activeHymnalId]?.audioDir || ""
    $: activeTracksDir = $hymnals[activeHymnalId]?.tracksDir || ""
</script>

<svelte:window on:keydown={keydown} />

<div class="main">
    <!-- Column 1: Hymn list -->
    <div class="col hymns border-end">
        <div class="search-bar">
            <TextInput placeholder="Buscar himno..." value={searchValue} on:input={handleInput} on:keydown={search} style="flex: 1; margin-inline-end: 8px;" autofocus />
            <select bind:value={$scriptureSettings.hymnalAudioMode} on:change={handleAudioModeChange} class="audio-mode-select" title="Modo de reproducción de audio">
                <option value="lyrics">Solo Letra</option>
                <option value="track">Pista</option>
                <option value="vocals">Cantado</option>
            </select>
        </div>

        <div class="audio-config">
            <span class="config-title">Carpetas de audio</span>
            <div class="audio-folders">
                <div class="dir-row" title={activeAudioDir || "Sin configurar"}>
                    <span class="dir-label">Cantado</span>
                    <span class="dir-path">{activeAudioDir ? activeAudioDir.split("/").pop() : "Sin carpeta"}</span>
                    <MaterialButton title="Seleccionar carpeta de audio cantado" on:click={pickAudioDir} style="padding: 2px 6px; min-height: 0; flex-shrink: 0;">
                        <Icon id="folder" size={0.8} />
                    </MaterialButton>
                </div>
                <div class="dir-row" title={activeTracksDir || "Sin configurar"}>
                    <span class="dir-label">Pistas</span>
                    <span class="dir-path">{activeTracksDir ? activeTracksDir.split("/").pop() : "Sin carpeta"}</span>
                    <MaterialButton title="Seleccionar carpeta de pistas" on:click={pickTracksDir} style="padding: 2px 6px; min-height: 0; flex-shrink: 0;">
                        <Icon id="folder" size={0.8} />
                    </MaterialButton>
                </div>
            </div>
        </div>

        <div class="list-container">
            {#if rawHymns === null}
                <Loader />
            {:else if filteredHymns.length === 0}
                <div class="empty"><p>No se encontraron himnos.</p></div>
            {:else}
                {#each filteredHymns as hymn (hymn.number)}
                    <div class="list-item" class:isActive={$activeHymn?.hymn?.number === hymn.number} on:click={() => selectHymn(hymn)} on:dblclick={() => onHymnDblClick(hymn)} role="none">
                        <span class="v">{hymn.number}</span>
                        <span class="item-text">{hymn.title}</span>
                    </div>
                {/each}
            {/if}
        </div>
    </div>

    <!-- Column 2: Slides/Verses -->
    <div class="col verses border-end">
        <div class="list-container">
            {#if !$activeHymn?.hymn}
                <div class="empty">
                    <Icon id="slide" size={3} style="opacity: 0.2;" />
                </div>
            {:else if $activeHymn.hymn.slides?.length}
                {#each $activeHymn.hymn.slides as slideText, i}
                    <div class="slide-item" class:isActive={($activeHymn.selectedSlideIndex ?? 0) === i} on:click={() => selectSlide(i)} on:dblclick={() => selectSlide(i)} role="none">
                        <span class="v">{i + 1}</span>
                        <span class="slide-text">{slideText}</span>
                    </div>
                {/each}
            {:else}
                <div class="empty"><p>No hay texto para este himno.</p></div>
            {/if}
        </div>
        <div class="verses-footer">
            <MaterialButton disabled={($activeHymn?.selectedSlideIndex ?? 0) <= 0} title="{translateText('preview._previous_slide')} [Arrow Left]" on:click={() => moveSelection(true)} style="min-width: 44px; padding: 6px 12px; height: 36px; border-radius: 8px;">
                <Icon size={1.1} id="previous" white={!isActiveInOutput} />
            </MaterialButton>

            <MaterialButton disabled={$outLocked || !$activeHymn} title={isActiveInOutput ? "preview._update [Ctrl+R]" : "menu._title_display"} on:click={() => playHymnal(isActiveInOutput)} style="min-width: 44px; padding: 6px 12px; height: 36px; border-radius: 8px;">
                <Icon size={isActiveInOutput ? 1.0 : 1.1} id={isActiveInOutput ? "refresh" : "play"} white={!isActiveInOutput} />
            </MaterialButton>

            <MaterialButton disabled={($activeHymn?.selectedSlideIndex ?? 0) >= ($activeHymn?.hymn?.slides?.length ?? 1) - 1} title="{translateText('preview._next_slide')} [Arrow Right]" on:click={() => moveSelection(false)} style="min-width: 44px; padding: 6px 12px; height: 36px; border-radius: 8px;">
                <Icon size={1.1} id="next" white={!isActiveInOutput} />
            </MaterialButton>
        </div>
    </div>
</div>

<style>
    .main {
        display: flex;
        flex-direction: row;
        height: 100%;
        width: 100%;
        background-color: var(--primary-darker);
    }
    .col {
        display: flex;
        flex-direction: column;
        flex: 1;
        overflow: hidden;
    }
    .border-end {
        border-inline-end: 2px solid var(--primary-lighter);
    }
    .audio-mode-select {
        background-color: var(--primary);
        color: var(--text);
        border: 1px solid var(--primary-lighter);
        border-radius: 4px;
        padding: 6px 12px;
        font-size: 0.9em;
        outline: none;
        cursor: pointer;
        transition:
            border-color 0.2s,
            background-color 0.2s;
    }
    .audio-mode-select:hover {
        border-color: var(--secondary);
        background-color: var(--hover);
    }
    .audio-config {
        padding: 7px 12px 9px;
        border-bottom: 2px solid var(--primary-lighter);
        display: flex;
        flex-direction: column;
        gap: 5px;
        background: var(--primary-darkest);
    }
    .config-title {
        font-size: 0.78em;
        font-weight: bold;
        text-transform: uppercase;
        opacity: 0.5;
        letter-spacing: 0.05em;
        margin-bottom: 1px;
    }
    .audio-folders {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 6px;
    }
    .dir-row {
        display: flex;
        align-items: center;
        gap: 4px;
        min-width: 0;
        padding: 4px 5px 4px 8px;
        border: 1px solid var(--primary-lighter);
        border-radius: 6px;
        background: var(--primary);
    }
    .dir-label {
        font-size: 0.78em;
        opacity: 0.7;
        flex-shrink: 0;
        width: auto;
    }
    .dir-path {
        flex: 1;
        font-size: 0.78em;
        opacity: 0.55;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        min-width: 0;
    }
    .search-bar {
        display: flex;
        align-items: center;
        padding: 8px 12px;
        background-color: var(--primary-darker);
        border-bottom: 2px solid var(--primary-lighter);
        position: sticky;
        top: 0;
        z-index: 10;
    }
    .list-container {
        flex: 1;
        overflow-y: auto;
    }
    .list-item,
    .slide-item {
        display: flex;
        align-items: flex-start;
        padding: 8px 15px;
        cursor: pointer;
        border-bottom: 1px solid rgba(255, 255, 255, 0.03);
        transition: background-color 0.1s;
        gap: 8px;
    }
    .list-item:hover,
    .slide-item:hover {
        background-color: var(--hover);
    }
    .list-item.isActive,
    .slide-item.isActive {
        background-color: var(--focus);
    }
    .v {
        color: var(--secondary);
        font-weight: bold;
        min-width: 38px;
        text-align: center;
        white-space: nowrap;
        font-size: 0.88em;
        padding-top: 1px;
    }
    .item-text {
        flex: 1;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        font-size: 0.95em;
    }
    .slide-text {
        flex: 1;
        white-space: pre-wrap;
        font-size: 0.9em;
        line-height: 1.5;
    }
    .empty {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        height: 100%;
        opacity: 0.5;
        gap: 10px;
    }
    .verses-footer {
        display: flex;
        justify-content: center;
        align-items: center;
        gap: 12px;
        padding: 10px;
        background-color: var(--primary-darkest);
        border-top: 2px solid var(--primary-lighter);
        box-sizing: border-box;
    }
</style>
