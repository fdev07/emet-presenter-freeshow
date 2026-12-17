<script lang="ts">
    import { onDestroy, tick } from "svelte"
    import { uid } from "uid"
    import { Main } from "../../../../types/IPC/Main"
    import { requestMain } from "../../../IPC/main"
    import { activeProject, activeShow, outLocked, outputs, projects, styles } from "../../../stores"
    import Icon from "../../helpers/Icon.svelte"
    import { getFirstActiveOutput, getResolution } from "../../helpers/output"
    import T from "../../helpers/T.svelte"
    import { getWebName, presentWebLive, relinkWebControl } from "../../helpers/web"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import MaterialDropdown from "../../inputs/MaterialDropdown.svelte"
    import MaterialNumberInput from "../../inputs/MaterialNumberInput.svelte"
    import MaterialTextInput from "../../inputs/MaterialTextInput.svelte"
    import { clearBackground } from "../../output/clear"

    // ---- Navegador interno ----
    // Las páginas viven en ventanas OCULTAS del proceso principal (no en el panel):
    // - no se recargan al cambiar de vista en FreeShow
    // - renderizan a resolución REAL (FHD/QHD/4K) sin importar el tamaño del panel
    // El panel muestra un espejo (capturePage) y reenvía mouse/teclado con sendInputEvent.

    $: projectItem = $projects[$activeProject || ""]?.shows?.[$activeShow?.index ?? -1]
    $: data = (($activeShow as any)?.data || projectItem?.data || {}) as { url?: string; name?: string }
    $: initialUrl = data.url || $activeShow?.id || ""

    type TabState = {
        id: string
        url: string
        title: string
        canGoBack: boolean
        canGoForward: boolean
        loading: boolean
        muted: boolean
        webContentsId: number
        width: number
        height: number
    }

    let tabs: TabState[] = []
    let activeTabId = ""
    let inputUrl = ""

    $: activeTab = tabs.find((a) => a.id === activeTabId)

    // id estable derivado de la URL — al volver a abrir el mismo link se REUSA la ventana viva
    function hashId(str: string): string {
        let h = 0
        for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0
        return "web_" + Math.abs(h).toString(36)
    }

    async function browserAction(msg: any): Promise<any> {
        try {
            return await requestMain(Main.WEB_BROWSER, msg)
        } catch {
            return null
        }
    }

    async function refreshTabs() {
        const list = await browserAction({ action: "list" })
        if (Array.isArray(list)) tabs = list
    }

    // resolución segura en cualquier momento (targetResolution es reactiva y puede
    // no existir aún durante la inicialización del componente)
    function currentResolution(): { width: number; height: number } {
        if (targetResolution?.width && targetResolution?.height) return targetResolution
        return getModeResolution(resolutionMode, getOutputResolution())
    }

    async function openUrlTab(url: string, forceNew = false) {
        const id = forceNew ? "web_" + uid(5) : hashId(url)
        const res = currentResolution()
        const state = await browserAction({ action: "create", id, url, width: res.width, height: res.height })
        await refreshTabs()
        activeTabId = id
        if (state?.url) inputUrl = state.url
        else inputUrl = url
        // si esta página ya estaba en el output (ej. tras reiniciar), re-enlazar el mirror
        if (state?.webContentsId) relinkWebControl(url, state.webContentsId)
    }

    // cargar el link del show al abrir (reusa la ventana si ya existe — sin recargar;
    // si es un link nuevo, se crea su tab junto a las existentes)
    let loadedFor = ""
    $: if (initialUrl && initialUrl !== loadedFor) {
        loadedFor = initialUrl
        openInitial(normalizeUrl(initialUrl))
    }
    async function openInitial(url: string) {
        // esperar a que todas las variables reactivas estén listas (primer render)
        await tick()
        // mostrar las tabs existentes de inmediato, aunque la creación tarde o falle
        refreshTabs()
        if (url) await openUrlTab(url)
    }

    function selectTab(id: string) {
        activeTabId = id
        const tab = tabs.find((a) => a.id === id)
        if (tab) inputUrl = tab.url
        focusFrame()
    }

    function newTab() {
        openUrlTab("https://www.google.com", true)
    }

    async function closeTab(id: string) {
        await browserAction({ action: "destroy", id })
        await refreshTabs()
        if (activeTabId === id) {
            activeTabId = tabs[0]?.id || ""
            if (activeTab) inputUrl = activeTab.url
        }
    }

    // ---- estado (url, título, navegación) ----
    let stateInterval: any = setInterval(updateState, 800)
    refreshTabs()
    let urlEditing = false
    async function updateState() {
        if (!activeTabId) return
        const state = await browserAction({ action: "state", id: activeTabId })
        if (!state) return
        tabs = tabs.map((a) => (a.id === state.id ? state : a))
        if (!urlEditing && state.url && state.url !== "about:blank") inputUrl = state.url
    }

    // accept bare domains and search terms, not just full urls
    function normalizeUrl(value: string): string {
        value = value.trim()
        if (!value) return ""
        if (/^https?:\/\//i.test(value)) return value
        if (!/\s/.test(value) && /\.[a-z]{2,}(\/|$|:)/i.test(value)) return "https://" + value
        return "https://www.google.com/search?q=" + encodeURIComponent(value)
    }
    function go() {
        const url = normalizeUrl(inputUrl)
        if (!url || !activeTabId) return
        inputUrl = url
        urlEditing = false
        browserAction({ action: "navigate", id: activeTabId, url }).then(updateState)
    }

    // ---- resolución REAL de la ventana del navegador ----
    let resolutionMode = "auto"
    const resolutionOptions = [
        { value: "auto", label: "Auto (estilo del output)" },
        { value: "native", label: "Nativa (monitor del output)" },
        { value: "3840x2160", label: "4K (3840×2160)" },
        { value: "2560x1440", label: "QHD (2560×1440)" },
        { value: "1920x1080", label: "Full HD (1920×1080)" },
        { value: "1280x720", label: "HD (1280×720)" }
    ]

    $: outputResolution = getOutputResolution($outputs, $styles)
    function getOutputResolution(..._deps: any[]): { width: number; height: number } {
        const res = getResolution()
        if (!res?.width || !res?.height) return { width: 1920, height: 1080 }
        if (res.width < 500) return { width: 1920, height: Math.round((1920 / res.width) * res.height) }
        return { width: res.width, height: res.height }
    }
    function getModeResolution(mode: string, fallback: { width: number; height: number }, _deps: any = null): { width: number; height: number } {
        if (mode === "native") {
            const bounds = (getFirstActiveOutput() as any)?.bounds
            if (bounds?.width && bounds?.height) return { width: bounds.width, height: bounds.height }
            return fallback
        }
        const match = mode.match(/^(\d+)x(\d+)$/)
        if (match) return { width: Number(match[1]), height: Number(match[2]) }
        return fallback
    }

    let manualWidth = 0
    let manualHeight = 0
    $: targetResolution = manualWidth > 0 && manualHeight > 0 ? { width: manualWidth, height: manualHeight } : getModeResolution(resolutionMode, outputResolution, $outputs)

    $: if (activeTab && targetResolution) applyResolution()
    function applyResolution() {
        if (!activeTab) return
        if (activeTab.width === targetResolution.width && activeTab.height === targetResolution.height) return
        browserAction({ action: "setSize", id: activeTabId, width: targetResolution.width, height: targetResolution.height }).then(updateState)
    }

    // ---- zoom de página (real) ----
    let zoomFactor = 1
    const presets = [
        { value: "1", label: "100% (Normal)" },
        { value: "0.75", label: "75% (Lejos)" },
        { value: "0.5", label: "50% (Muy lejos)" },
        { value: "1.5", label: "150% (Cerca)" },
        { value: "2", label: "200% (Muy cerca)" }
    ]
    function setZoom(z: number) {
        zoomFactor = Math.max(0.1, Math.min(5, z))
        if (activeTabId) browserAction({ action: "setZoom", id: activeTabId, zoom: zoomFactor })
    }

    // ---- espejo (frames) ----
    let imgElem: HTMLImageElement | undefined
    let frameElem: HTMLDivElement | undefined
    let currentBlobUrl: string | null = null
    let destroyed = false
    let frameRequest: number | null = null
    let lastFrameTime = 0
    // en resoluciones grandes (QHD/4K) reducir el fps del preview para no
    // quitarle recursos al stream del output
    $: previewFps = (activeTab?.width || 0) >= 2560 ? 20 : 30

    async function frameLoop(time = 0) {
        if (destroyed) return

        const contentsId = activeTab?.webContentsId
        if (contentsId && time - lastFrameTime >= 1000 / previewFps) {
            lastFrameTime = time
            try {
                // el preview no necesita resolución completa — pedir un frame reducido
                // (mucho más rápido de codificar/transferir que un JPEG 4K)
                const previewWidth = Math.min(1600, Math.round((frameWidth || 960) * (window.devicePixelRatio || 1)))
                const capturePromise = requestMain(Main.NATIVE_WINDOW_CAPTURE, { webContentsId: contentsId, previewWidth })
                const timeoutPromise = new Promise((resolve) => setTimeout(() => resolve(null), 1000))
                const rawData = (await Promise.race([capturePromise, timeoutPromise])) as Uint8Array | null

                if (rawData && imgElem && !destroyed) {
                    const blob = new Blob([rawData], { type: "image/jpeg" })
                    const url = URL.createObjectURL(blob)
                    imgElem.src = url
                    if (currentBlobUrl) URL.revokeObjectURL(currentBlobUrl)
                    currentBlobUrl = url
                }
            } catch {
                // ignore
            }
        }

        if (!destroyed) frameRequest = requestAnimationFrame(frameLoop)
    }
    frameLoop()

    // ---- marco con el aspecto real de la página ----
    let stageWidth = 0
    let stageHeight = 0
    $: aspect = activeTab?.width && activeTab?.height ? activeTab.width / activeTab.height : targetResolution.width / targetResolution.height
    $: frameWidth = stageWidth && stageHeight ? Math.floor(Math.min(stageWidth, stageHeight * aspect)) : 0
    $: frameHeight = frameWidth ? Math.floor(frameWidth / aspect) : 0

    // ---- reenvío de interacción (mouse / teclado / rueda) ----
    function guestPos(e: MouseEvent) {
        if (!frameElem || !activeTab) return { x: 0, y: 0 }
        const rect = frameElem.getBoundingClientRect()
        const x = ((e.clientX - rect.left) / rect.width) * activeTab.width
        const y = ((e.clientY - rect.top) / rect.height) * activeTab.height
        return { x: Math.round(x), y: Math.round(y) }
    }
    function eventModifiers(e: MouseEvent | KeyboardEvent): string[] {
        const mods: string[] = []
        if (e.shiftKey) mods.push("shift")
        if (e.ctrlKey) mods.push("control")
        if (e.altKey) mods.push("alt")
        if (e.metaKey) mods.push("meta")
        return mods
    }
    function sendInput(event: any) {
        if (activeTabId) browserAction({ action: "input", id: activeTabId, event })
    }
    function sendInputs(events: any[]) {
        if (activeTabId) browserAction({ action: "input", id: activeTabId, events })
    }

    const BUTTONS = ["left", "middle", "right"]
    let pressedButton: string | null = null

    function onMouseDown(e: MouseEvent) {
        focusFrame()
        const button = BUTTONS[e.button] || "left"
        pressedButton = button
        sendInput({ type: "down", ...guestPos(e), button, clickCount: e.detail || 1, modifiers: eventModifiers(e) })
    }
    function onMouseUp(e: MouseEvent) {
        const button = BUTTONS[e.button] || "left"
        pressedButton = null
        sendInput({ type: "up", ...guestPos(e), button, clickCount: e.detail || 1, modifiers: eventModifiers(e) })
    }
    let lastMove = 0
    function onMouseMove(e: MouseEvent) {
        const now = performance.now()
        if (now - lastMove < 33) return
        lastMove = now
        sendInput({ type: "move", ...guestPos(e), modifiers: eventModifiers(e) })
    }
    function onMouseLeave(e: MouseEvent) {
        // soltar el botón si se sale arrastrando, para no dejar el click "pegado"
        if (pressedButton) {
            sendInput({ type: "up", ...guestPos(e), button: pressedButton, clickCount: 1 })
            pressedButton = null
        }
    }
    function onWheel(e: WheelEvent) {
        e.preventDefault()
        sendInput({ type: "wheel", ...guestPos(e), deltaX: e.deltaX, deltaY: e.deltaY, modifiers: eventModifiers(e) })
    }

    const KEY_MAP: { [key: string]: string } = { ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right", " ": "Space", Enter: "Return" }
    function onKeyDown(e: KeyboardEvent) {
        if (!activeTabId) return
        e.preventDefault()
        e.stopPropagation()
        const modifiers = eventModifiers(e)
        const keyCode = KEY_MAP[e.key] || e.key
        const events: any[] = [{ type: "keyDown", keyCode, modifiers }]
        if (e.key === "Enter") events.push({ type: "char", keyCode: "\u000d", modifiers })
        else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) events.push({ type: "char", keyCode: e.key, modifiers })
        sendInputs(events)
    }
    function onKeyUp(e: KeyboardEvent) {
        if (!activeTabId) return
        e.preventDefault()
        e.stopPropagation()
        sendInput({ type: "keyUp", keyCode: KEY_MAP[e.key] || e.key, modifiers: eventModifiers(e) })
    }
    function focusFrame() {
        setTimeout(() => frameElem?.focus())
    }

    // ---- output ----
    $: outputContentsIds = getOutputWebIds($outputs)
    function getOutputWebIds(outs: any): number[] {
        const ids: number[] = []
        Object.values(outs || {}).forEach((output: any) => {
            const bg = output?.out?.background
            if (bg?.type === "web" && bg.controlContentsId) ids.push(bg.controlContentsId)
        })
        return ids
    }
    $: isActive = !!activeTab && outputContentsIds.includes(activeTab.webContentsId)

    function present() {
        if ($outLocked || !activeTab) return
        presentWebLive({ url: activeTab.url, controlContentsId: activeTab.webContentsId, name: activeTab.title || data.name || getWebName(activeTab.url) })
    }

    // ---- audio: solo suena la tab activa o las que están en el output ----
    $: applyMuting(tabs, activeTabId, outputContentsIds)
    function applyMuting(tabList: TabState[], activeId: string, outputIds: number[]) {
        tabList.forEach((tab) => {
            const shouldMute = tab.id !== activeId && !outputIds.includes(tab.webContentsId)
            if (tab.muted !== shouldMute) browserAction({ action: "setMuted", id: tab.id, muted: shouldMute })
        })
    }

    onDestroy(() => {
        destroyed = true
        if (frameRequest !== null) cancelAnimationFrame(frameRequest)
        if (currentBlobUrl) URL.revokeObjectURL(currentBlobUrl)
        clearInterval(stateInterval)
        // al salir de la vista: silenciar lo que no esté en el output (la página sigue viva)
        tabs.forEach((tab) => {
            if (!outputContentsIds.includes(tab.webContentsId) && !tab.muted) browserAction({ action: "setMuted", id: tab.id, muted: true })
        })
    })

    function tabLabel(tab: TabState): string {
        const label = tab.title || getWebName(tab.url) || "..."
        return label.length > 22 ? label.slice(0, 22) + "…" : label
    }
</script>

<div class="web">
    <div class="tabbar">
        {#each tabs as tab (tab.id)}
            <div class="tab" class:active={tab.id === activeTabId}>
                <button class="tab-title" title={tab.url} on:click={() => selectTab(tab.id)}>
                    {#if outputContentsIds.includes(tab.webContentsId)}<span class="live">●</span>{/if}
                    {tabLabel(tab)}
                </button>
                <button class="tab-close" title="Cerrar tab" on:click={() => closeTab(tab.id)}>✕</button>
            </div>
        {/each}
        <button class="tab-new" title="Nueva tab" on:click={newTab}>+</button>
    </div>

    <div class="toolbar">
        <MaterialButton title="actions.back" disabled={!activeTab?.canGoBack} on:click={() => browserAction({ action: "back", id: activeTabId }).then(updateState)}>
            <Icon id="back" white={!activeTab?.canGoBack} />
        </MaterialButton>
        <MaterialButton title="web.forward" disabled={!activeTab?.canGoForward} on:click={() => browserAction({ action: "forward", id: activeTabId }).then(updateState)}>
            <Icon id="next" white={!activeTab?.canGoForward} />
        </MaterialButton>
        <MaterialButton title="web.refresh" on:click={() => browserAction({ action: "reload", id: activeTabId })}>
            <Icon id="reset" white />
        </MaterialButton>

        <div class="url">
            <MaterialTextInput
                label="inputs.url"
                value={inputUrl}
                placeholder="https://..."
                on:input={(e) => {
                    urlEditing = true
                    inputUrl = e.detail
                }}
                on:change={(e) => (inputUrl = e.detail)}
                on:keydown={(e) => e.key === "Enter" && go()}
            />
        </div>
        <MaterialButton title="web.go" on:click={go}>
            <Icon id="check" white />
        </MaterialButton>
    </div>

    <div class="sizebar">
        <div class="format">
            <MaterialDropdown label="web.format" options={presets} value={String(zoomFactor)} on:change={(e) => setZoom(Number(e.detail))} />
        </div>
        <div class="format">
            <MaterialDropdown label="Resolución" options={resolutionOptions} value={resolutionMode} on:change={(e) => (resolutionMode = e.detail)} />
        </div>
        <div class="zoom-controls">
            <MaterialButton title="web.zoom_out" on:click={() => setZoom(zoomFactor - 0.1)}>
                <Icon id="remove" white />
            </MaterialButton>
            <span class="zoom-value">{Math.round(zoomFactor * 100)}%</span>
            <MaterialButton title="web.zoom_in" on:click={() => setZoom(zoomFactor + 0.1)}>
                <Icon id="add" white />
            </MaterialButton>
            <MaterialButton title="web.reset_view" on:click={() => setZoom(1)}>
                <Icon id="reset" white />
            </MaterialButton>
        </div>
        <div class="res-inputs">
            <MaterialNumberInput label="Ancho (0 = auto)" value={manualWidth} min={0} max={7680} on:change={(e) => (manualWidth = Number(e.detail) || 0)} />
            <MaterialNumberInput label="Alto (0 = auto)" value={manualHeight} min={0} max={4320} on:change={(e) => (manualHeight = Number(e.detail) || 0)} />
        </div>
    </div>

    <div class="debugbar">
        <span>
            resolución real: <b>{activeTab?.width || 0}×{activeTab?.height || 0}</b> | marco: {frameWidth}×{frameHeight} | tabs: {tabs.length}
            {#if activeTab?.loading}| cargando…{/if}
        </span>
    </div>

    <div class="stage" bind:clientWidth={stageWidth} bind:clientHeight={stageHeight}>
        {#if activeTab && frameWidth}
            <!-- svelte-ignore a11y-no-noninteractive-tabindex a11y-no-noninteractive-element-interactions -->
            <div
                class="frame"
                bind:this={frameElem}
                style="width: {frameWidth}px; height: {frameHeight}px;"
                role="application"
                tabindex="0"
                on:mousedown={onMouseDown}
                on:mouseup={onMouseUp}
                on:mousemove={onMouseMove}
                on:mouseleave={onMouseLeave}
                on:wheel={onWheel}
                on:contextmenu={(e) => e.preventDefault()}
                on:keydown={onKeyDown}
                on:keyup={onKeyUp}
                on:dragstart={(e) => e.preventDefault()}
            >
                <img bind:this={imgElem} alt="" draggable="false" />
            </div>
        {:else}
            <div class="empty">
                <MaterialButton variant="outlined" icon="add" on:click={newTab}>Nueva tab</MaterialButton>
            </div>
        {/if}
    </div>

    <div class="buttons">
        <MaterialButton variant="outlined" icon={isActive ? "clear" : "play"} disabled={$outLocked || !activeTab} on:click={() => (isActive ? clearBackground() : present())} style="width: 100%;max-width: 350px;">
            {#if isActive}
                <T id="clear.background" />
            {:else}
                <T id="web.send_to_output" />
            {/if}
        </MaterialButton>
    </div>
</div>

<style>
    .web {
        display: flex;
        flex-direction: column;
        width: 100%;
        height: 100%;
    }

    .tabbar {
        display: flex;
        align-items: center;
        gap: 2px;
        padding: 4px 6px 0;
        overflow-x: auto;
        flex-shrink: 0;
    }
    .tab {
        display: flex;
        align-items: center;
        background-color: var(--primary-darker);
        border-radius: 6px 6px 0 0;
        overflow: hidden;
        flex-shrink: 0;
    }
    .tab.active {
        background-color: var(--primary-lighter);
    }
    .tab button {
        background: transparent;
        border: none;
        color: var(--text);
        cursor: pointer;
        padding: 6px 8px;
        font-size: 0.85em;
        display: flex;
        align-items: center;
        gap: 4px;
    }
    .tab .tab-close {
        padding: 6px 6px;
        opacity: 0.5;
    }
    .tab .tab-close:hover {
        opacity: 1;
        color: #ff5050;
    }
    .tab .live {
        color: #ff5050;
        font-size: 0.8em;
    }
    .tab-new {
        background: transparent;
        border: none;
        color: var(--text);
        cursor: pointer;
        padding: 4px 10px;
        font-size: 1.1em;
        opacity: 0.7;
    }
    .tab-new:hover {
        opacity: 1;
    }

    .toolbar {
        display: flex;
        align-items: center;
        gap: 4px;
        padding: 6px;
    }
    .toolbar .url {
        flex: 1;
    }

    .stage {
        position: relative;
        flex: 1;
        overflow: hidden;
        background-color: var(--primary-darkest);

        display: flex;
        align-items: center;
        justify-content: center;
    }

    .frame {
        position: relative;
        background-color: black;
        cursor: default;
        outline: none;
        flex-shrink: 0;
    }
    .frame:focus {
        outline: 1px solid var(--secondary);
    }
    .frame img {
        width: 100%;
        height: 100%;
        display: block;
        user-select: none;
        pointer-events: none;
    }

    .empty {
        display: flex;
        align-items: center;
        justify-content: center;
    }

    .zoom-controls {
        display: flex;
        align-items: center;
        gap: 4px;
    }
    .zoom-value {
        min-width: 44px;
        text-align: center;
        font-size: 0.85em;
        opacity: 0.8;
    }

    .sizebar {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        padding: 0 6px 6px;
    }
    .sizebar .format {
        min-width: 180px;
    }
    .sizebar > :global(*) {
        max-width: 200px;
    }
    .res-inputs {
        display: flex;
        gap: 4px;
    }
    .res-inputs > :global(*) {
        max-width: 130px;
    }

    .debugbar {
        display: flex;
        justify-content: center;
        padding: 0 6px 6px;
        font-size: 0.75em;
        opacity: 0.7;
        font-family: monospace;
        text-align: center;
    }
    .debugbar b {
        color: var(--secondary);
    }

    .buttons {
        display: flex;
        justify-content: center;
        padding: 10px;
    }
</style>
