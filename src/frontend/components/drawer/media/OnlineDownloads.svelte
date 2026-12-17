<script lang="ts">
    import { onDestroy } from "svelte"
    import { Main, type OnlineDownloadAnalysis, type OnlineDownloadOption, type OnlineDownloadSelection } from "../../../../types/IPC/Main"
    import { ToMain } from "../../../../types/IPC/ToMain"
    import { destroyMain, receiveToMain, requestMain } from "../../../IPC/main"
    import { drawerTabsData, mediaFolders } from "../../../stores"
    import Icon from "../../helpers/Icon.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"

    const FOLDER_ID = "online_downloads"
    const ONLINE_DOWNLOAD_TIMEOUT = 2 * 60 * 60 * 1000

    let url = ""
    let status: "idle" | "analyzing" | "ready" | "downloading" | "done" | "error" = "idle"
    let message = ""
    let progress = -1
    let recentDownloads: { name: string; path: string }[] = []
    let analysis: OnlineDownloadAnalysis | null = null
    let selectedOptionId = ""

    const ERROR_MESSAGES: { [key: string]: string } = {
        invalid_url: "El enlace no es válido — debe empezar con http(s)://",
        not_direct: "Ese enlace es una página web, no un archivo. Necesitas el enlace directo al archivo (clic derecho sobre la imagen/video → Copiar dirección).",
        unknown_type: "No se reconoce el tipo de archivo. Se admiten imágenes, videos, audio y PDF.",
        empty_response: "El servidor no devolvió contenido.",
        ytdlp_missing: "No se pudo preparar el descargador de video (se necesita internet la primera vez). Intenta de nuevo.",
        ffmpeg_missing: "Este video entrega el audio y la imagen por separado. Instala FFmpeg para poder unirlos (en macOS: brew install ffmpeg).",
        video_failed: "No se pudo descargar el video. Verifica que sea público y que el enlace sea correcto.",
        video_process_failed: "No se pudo iniciar el descargador de video.",
        download_failed: "La descarga se interrumpió por un error de red o de escritura.",
        download_timeout: "La descarga dejó de responder. Revisa tu conexión e inténtalo de nuevo."
    }

    // progreso en vivo del video (yt-dlp)
    let downloadingUrl = ""
    const progressListenerId = receiveToMain(ToMain.MEDIA_DOWNLOAD_PROGRESS, (data) => {
        if (!downloadingUrl || data.url !== downloadingUrl) return
        if (data.status === "preparing") message = "Preparando el descargador de video (solo la primera vez)…"
        else if (data.status === "downloading") {
            progress = data.progress
            message = `Descargando video… ${data.progress}%`
        }
    })
    onDestroy(() => destroyMain(progressListenerId))

    function friendlyError(error = "", detail = "") {
        let base = ""
        if (ERROR_MESSAGES[error]) base = ERROR_MESSAGES[error]
        else if (error.startsWith("status_")) base = `El servidor respondió con error ${error.replace("status_", "")}.`
        else base = "No se pudo descargar: " + (error || "error desconocido")

        return detail ? `${base} Detalle: ${detail}` : base
    }

    function resetAnalysis() {
        if (!analysis || url.trim() === analysis.url) return
        analysis = null
        selectedOptionId = ""
        if (status === "ready") {
            status = "idle"
            message = ""
        }
    }

    function selectedOption(): OnlineDownloadOption | undefined {
        return analysis?.options.find((option) => option.id === selectedOptionId)
    }

    function selectionFromOption(option: OnlineDownloadOption): OnlineDownloadSelection {
        if (option.type === "video") return { type: "video", formatId: option.formatId || "" }
        if (option.type === "audio") return { type: "audio", format: option.format || "mp3", quality: option.quality }
        return { type: "original" }
    }

    function kindLabel(kind: OnlineDownloadAnalysis["kind"]) {
        return { video: "Video", audio: "Audio", image: "Imagen", pdf: "PDF", file: "Archivo" }[kind]
    }

    async function analyze() {
        const value = url.trim()
        if (!value || status === "analyzing" || status === "downloading") return

        status = "analyzing"
        message = ""
        progress = -1
        downloadingUrl = value

        // yt-dlp puede tardar más de los 15 segundos genéricos al consultar
        // formatos, pero este paso no descarga el contenido todavía.
        const result = await requestMain(Main.ANALYZE_URL_MEDIA, { url: value }, undefined, ONLINE_DOWNLOAD_TIMEOUT)
        downloadingUrl = ""
        progress = -1

        if (!result) {
            status = "error"
            message = "El análisis dejó de responder. Revisa tu conexión e inténtalo de nuevo."
            return
        }

        if (result.error || !result.options?.length) {
            status = "error"
            message = friendlyError(result.error, result.detail)
            return
        }

        analysis = result
        selectedOptionId = result.options[0].id
        status = "ready"
        message = `Listo para descargar: ${result.title}`
    }

    async function download() {
        const value = url.trim()
        const option = selectedOption()
        if (!value || !analysis || !option || status === "analyzing" || status === "downloading") return

        status = "downloading"
        message = "Preparando descarga…"
        progress = -1
        downloadingUrl = value

        const result = await requestMain(Main.DOWNLOAD_URL_MEDIA, { url: value, selection: selectionFromOption(option) }, undefined, ONLINE_DOWNLOAD_TIMEOUT)
        downloadingUrl = ""
        progress = -1

        if (!result) {
            status = "error"
            message = friendlyError("download_timeout")
            return
        }

        if (!result.path) {
            status = "error"
            message = friendlyError(result.error, result.detail)
            return
        }

        status = "done"
        message = `Descargado: ${result.name}`
        recentDownloads = [{ name: result.name || "", path: result.path }, ...recentDownloads].slice(0, 10)
        url = ""
        analysis = null
        selectedOptionId = ""

        registerFolder(result.folder || "")
    }

    function primaryAction() {
        if (analysis && url.trim() === analysis.url && status === "ready") download()
        else analyze()
    }

    // registra la carpeta "Descargas" en el panel de Media (una sola vez)
    function registerFolder(folderPath: string) {
        if (!folderPath) return
        mediaFolders.update((a) => {
            if (!a[FOLDER_ID]) a[FOLDER_ID] = { name: "Descargas", icon: "download", path: folderPath }
            else a[FOLDER_ID].path = folderPath
            return a
        })
    }

    function openDownloadsFolder() {
        drawerTabsData.update((a) => {
            if (!a.media) a.media = { enabled: true, activeSubTab: FOLDER_ID }
            else a.media.activeSubTab = FOLDER_ID
            return a
        })
    }

    let inputElement: HTMLInputElement

    function replaceSelection(text: string) {
        const start = inputElement.selectionStart ?? url.length
        const end = inputElement.selectionEnd ?? start
        url = url.slice(0, start) + text + url.slice(end)

        requestAnimationFrame(() => {
            const caret = start + text.length
            inputElement.focus()
            inputElement.setSelectionRange(caret, caret)
        })
    }

    // los atajos globales de FreeShow capturan Cmd+C/V/X/A antes de que
    // lleguen al input, así que el portapapeles se maneja a mano
    async function keydown(event: KeyboardEvent) {
        event.stopPropagation()

        if (event.key === "Enter") {
            primaryAction()
            return
        }

        if (!(event.metaKey || event.ctrlKey) || event.altKey) return

        const key = event.code.startsWith("Key") ? event.code.slice(3).toLowerCase() : event.key.toLowerCase()
        const start = inputElement.selectionStart ?? 0
        const end = inputElement.selectionEnd ?? start

        if (key === "a") {
            event.preventDefault()
            inputElement.setSelectionRange(0, url.length)
            return
        }

        if (key === "c" || key === "x") {
            event.preventDefault()
            if (start === end) return
            try {
                await navigator.clipboard.writeText(url.slice(start, end))
                if (key === "x") replaceSelection("")
            } catch (error) {
                console.warn("Could not write to clipboard:", error)
            }
            return
        }

        if (key === "v") {
            event.preventDefault()
            pasteFromClipboard()
        }
    }

    // el portapapeles se lee por IPC (Electron), que funciona siempre;
    // navigator.clipboard queda como respaldo
    async function pasteFromClipboard() {
        let text = ""

        try {
            text = (await requestMain(Main.READ_CLIPBOARD_TEXT)) || ""
        } catch (error) {
            console.warn("IPC clipboard read failed:", error)
        }

        if (!text) {
            try {
                text = await navigator.clipboard.readText()
            } catch (error) {
                console.warn("Could not read clipboard:", error)
            }
        }

        if (!text.trim()) {
            status = "error"
            message = "No se pudo leer el portapapeles (¿está vacío?)."
            return
        }

        replaceSelection(text.trim())
        resetAnalysis()
    }

    function paste(event: ClipboardEvent) {
        event.stopPropagation()
        const text = event.clipboardData?.getData("text/plain")
        if (text === undefined) return
        event.preventDefault()
        replaceSelection(text.trim())
        resetAnalysis()
    }
</script>

<div class="downloads">
    <div class="box">
        <h3><Icon id="download" size={1.1} white right />Descargar recurso online</h3>
        <p class="hint">Pega un enlace y primero analízalo. En videos se mostrarán las calidades y formatos que realmente estén disponibles; en archivos directos se conserva el formato original. Descarga solo contenido propio o autorizado.</p>

        <div class="row">
            <input type="text" placeholder="https://ejemplo.com/imagen.jpg" bind:this={inputElement} bind:value={url} disabled={status === "analyzing" || status === "downloading"} on:input={resetAnalysis} on:keydown={keydown} on:keyup|stopPropagation on:paste={paste} on:copy|stopPropagation on:cut|stopPropagation />
            <MaterialButton variant="outlined" disabled={status === "analyzing" || status === "downloading"} title="Pegar enlace del portapapeles" on:click={pasteFromClipboard}>
                <Icon id="paste" size={1} white />
            </MaterialButton>
            <MaterialButton variant="contained" disabled={status === "analyzing" || status === "downloading" || !url.trim()} on:click={primaryAction}>
                {#if status === "analyzing"}
                    Analizando…
                {:else if status === "downloading"}
                    Descargando…
                {:else if analysis && status === "ready"}
                    <Icon id="download" size={1} right white />Descargar
                {:else}
                    Analizar enlace
                {/if}
            </MaterialButton>
        </div>

        {#if message}
            <p class="status" class:error={status === "error"} class:done={status === "done"}>{message}</p>
        {/if}

        {#if status === "downloading" && progress > -1}
            <div class="progress-track"><span class="progress-fill" style="width: {progress}%;" /></div>
        {/if}

        {#if analysis && status === "ready"}
            <section class="analysis">
                <div class="analysis-title">
                    <span>{kindLabel(analysis.kind)}</span>
                    <strong>{analysis.title}</strong>
                </div>
                {#if analysis.detail}<p>{analysis.detail}</p>{/if}
                <label for="online-download-option">Formato y calidad</label>
                <select id="online-download-option" bind:value={selectedOptionId}>
                    {#each analysis.options as option}
                        <option value={option.id}>{option.label}{option.detail ? ` — ${option.detail}` : ""}</option>
                    {/each}
                </select>
                {#if !analysis.ffmpegAvailable && analysis.kind === "video"}
                    <p class="notice">Las calidades que combinan video y audio requieren FFmpeg.</p>
                {/if}
            </section>
        {/if}

        {#if recentDownloads.length}
            <div class="recent">
                <span class="recent-title">Descargas de esta sesión</span>
                {#each recentDownloads as file}
                    <div class="recent-item"><Icon id="media" size={0.9} white right />{file.name}</div>
                {/each}
            </div>
        {/if}

        {#if $mediaFolders[FOLDER_ID]}
            <MaterialButton variant="outlined" style="margin-top: 14px;" on:click={openDownloadsFolder}>
                <Icon id="folder" size={1} right white />Abrir carpeta Descargas
            </MaterialButton>
        {/if}
    </div>
</div>

<style>
    .downloads {
        display: flex;
        justify-content: center;
        width: 100%;
        padding: 30px 20px;
    }

    .box {
        width: min(680px, 100%);
        padding: 20px;
        border: 1px solid var(--primary-lighter);
        border-radius: 12px;
        background: var(--primary-darker);
    }

    h3 {
        display: flex;
        align-items: center;
        margin-bottom: 6px;
        font-size: 1rem;
    }

    .hint {
        margin-bottom: 14px;
        font-size: 0.78rem;
        line-height: 1.5;
        opacity: 0.6;
        white-space: normal;
    }

    .row {
        display: flex;
        gap: 8px;
    }

    input {
        flex: 1;
        min-width: 0;
        height: 40px;
        padding: 0 12px;
        border: 1px solid var(--primary-lighter);
        border-radius: 8px;
        outline: 0;
        color: var(--text);
        background: var(--primary-darkest);
        font: inherit;
        font-size: 0.82rem;
    }

    input:focus {
        border-color: var(--secondary);
    }

    .status {
        margin-top: 10px;
        font-size: 0.78rem;
        white-space: normal;
    }

    .status.error {
        color: #ff6c6c;
    }

    .status.done {
        color: #6cd97e;
    }

    .analysis {
        margin-top: 14px;
        padding: 14px;
        border: 1px solid var(--primary-lighter);
        border-radius: 9px;
        background: var(--primary-darkest);
    }

    .analysis-title {
        display: flex;
        flex-direction: column;
        gap: 3px;
        margin-bottom: 8px;
    }

    .analysis-title span,
    .analysis label {
        color: var(--secondary);
        font-size: 0.64rem;
        font-weight: 700;
        letter-spacing: 0.09em;
        text-transform: uppercase;
    }

    .analysis-title strong {
        overflow: hidden;
        font-size: 0.9rem;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .analysis p {
        margin: 0 0 12px;
        font-size: 0.76rem;
        line-height: 1.4;
        opacity: 0.65;
        white-space: normal;
    }

    .analysis select {
        display: block;
        width: 100%;
        height: 40px;
        margin-top: 6px;
        padding: 0 10px;
        border: 1px solid var(--primary-lighter);
        border-radius: 7px;
        outline: 0;
        color: var(--text);
        background: var(--primary-darker);
        font: inherit;
        font-size: 0.8rem;
    }

    .analysis .notice {
        margin: 10px 0 0;
        color: #ffcb6c;
        opacity: 1;
    }

    .progress-track {
        margin-top: 10px;
        height: 6px;
        border-radius: 999px;
        overflow: hidden;
        background: var(--primary-darkest);
    }

    .progress-fill {
        display: block;
        height: 100%;
        border-radius: inherit;
        background: var(--secondary);
        transition: width 300ms linear;
    }

    .recent {
        margin-top: 14px;
        padding-top: 10px;
        border-top: 1px solid var(--primary-lighter);
    }

    .recent-title {
        display: block;
        margin-bottom: 6px;
        font-size: 0.66rem;
        font-weight: 700;
        letter-spacing: 0.1em;
        text-transform: uppercase;
        opacity: 0.5;
    }

    .recent-item {
        display: flex;
        align-items: center;
        padding: 3px 0;
        font-size: 0.78rem;
        opacity: 0.85;
    }
</style>
