<script lang="ts">
    import { onDestroy } from "svelte"
    import { activePopup, activeTimers, disableDragging, labelsDisabled, timers, activeTimerTagFilter, outputs, linkingTimerId, timerMessage } from "../../../stores"
    import { translateText } from "../../../utils/language"
    import { getAccess } from "../../../utils/profile"
    import Icon from "../../helpers/Icon.svelte"
    import T from "../../helpers/T.svelte"
    import { clone, keysToID, sortByName } from "../../helpers/array"
    import { joinTime, secondsToTime } from "../../helpers/time"
    import FloatingInputs from "../../input/FloatingInputs.svelte"
    import Button from "../../inputs/Button.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import Slider from "../../inputs/Slider.svelte"
    import Timer from "../../slide/views/Timer.svelte"
    import Center from "../../system/Center.svelte"
    import SelectElem from "../../system/SelectElem.svelte"
    import { getCurrentTimerValue, getTimerDynamicValue, playPauseGlobal, resetTimer } from "./timers"
    import { promptCustom } from "../../../utils/popup"
    import { select } from "../../helpers/select"
    import { sendTimerToOutputById } from "../../helpers/output"
    import { ondrop } from "../../helpers/drop"

    export let searchValue
    export let onlyPlaying: boolean = false

    const profile = getAccess("timers")
    const readOnly = profile.global === "read"

    // $: sortedTimers = getSortedTimers($timers)
    const typeOrder = { counter: 1, clock: 2, event: 3 }
    $: sortedTimers = sortByName(keysToID(clone($timers)), "name", true)
        .filter((a) => (onlyPlaying ? a.type === "counter" && $activeTimers.some((at) => a.id === at.id) : true))
        .sort((a, b) => {
            const typeDifference = typeOrder[a.type] - typeOrder[b.type]
            if (typeDifference) return typeDifference

            const aOrder = typeof a.order === "number" ? a.order : Number.MAX_SAFE_INTEGER
            const bOrder = typeof b.order === "number" ? b.order : Number.MAX_SAFE_INTEGER
            return aOrder - bOrder
        })
    $: filteredTimersTags = sortedTimers.filter((a) => !$activeTimerTagFilter.length || (a.tags?.length && !$activeTimerTagFilter.find((tagId) => !a.tags?.includes(tagId)))).filter((a) => !a.tags?.some((tagId) => profile[tagId] === "none"))
    $: sortedTimersWithProject = filteredTimersTags.sort((a, b) => (list.includes(a.id) && !list.includes(b.id) ? -1 : 1))
    $: filteredTimers = searchValue.length > 1 ? sortedTimersWithProject.filter((a) => a.name.toLowerCase().includes(searchValue.toLowerCase())) : sortedTimersWithProject

    // place timers in shows in project first
    let list: string[] = []
    // $: projectShows = $projects[$activeProject!]?.shows || []
    // $: if (projectShows.length || $showsCache || $timers) getList()
    // async function getList() {
    //     list = (await loadProjectTimers(projectShows)).filter((id) => $timers[id])
    // }

    let today = new Date()
    const interval = setInterval(() => (today = new Date()), 1000)
    onDestroy(() => clearInterval(interval))

    function getCurrentValue(timer: any, ref: any, _updater: any) {
        let currentTime = getCurrentTimerValue(timer, ref, today)
        // if (timer.end < timer.start) currentTime = timer.start - currentTime
        return currentTime
    }

    function adjustTimer(delta: number, ref: any, minVal: number, maxVal: number) {
        activeTimers.update((a) => {
            let index = a.findIndex((t) => (ref.showId ? ref.showId === t.showId && ref.slideId === t.slideId && ref.id === t.id : t.id === ref.id))
            if (index < 0) return a
            let current = a[index].currentTime ?? minVal
            a[index].currentTime = Math.max(minVal, Math.min(maxVal, current + delta))
            delete a[index].startTime
            return a
        })
    }

    function updateActiveTimer(e: any, ref: any, timer: any) {
        let time = Number(e.target.value)
        activeTimers.update((a) => {
            let index = a.findIndex((timer) => (ref.showId ? ref.showId === timer.showId && ref.slideId === timer.slideId && ref.id === timer.id : timer.id === ref.id))
            if (index < 0) a.push({ ...timer, ...ref, currentTime: time, paused: true })
            else {
                a[index].currentTime = time
                delete a[index].startTime
            }

            return a
        })
    }

    async function editTitle(timer: any, isReadOnly: boolean) {
        if (isReadOnly) return
        const newName = await promptCustom(translateText("inputs.name"), "text", timer.name)
        timers.update((t) => {
            if (t[timer.id]) t[timer.id].name = newName
            return t
        })
    }

    async function editTime(timer: any, isReadOnly: boolean) {
        if (isReadOnly) return
        if (timer.type === "counter") {
            const currentSeconds = timer.start || 0
            const newTime = await promptCustom(translateText("timer.seconds"), "number", String(currentSeconds))
            timers.update((t) => {
                if (t[timer.id]) t[timer.id].start = Number(newTime)
                return t
            })
        } else {
            openSettings(timer)
        }
    }

    function openSettings(timer: any) {
        select("timer", timer)
        activePopup.set("timer")
    }

    function toggleLinkMode(timerId: string) {
        if ($linkingTimerId === timerId) {
            linkingTimerId.set("")
        } else {
            linkingTimerId.set(timerId)
            activePopup.set("select_media")
        }
    }

    const timerTypeNames = {
        counter: "timer.from_to",
        clock: "timer.to_time",
        event: "timer.to_event"
    }

    function keydown(e: KeyboardEvent) {
        if (e.key === "Enter" && searchValue.length > 1 && e.target?.closest(".search")) {
            let timer = filteredTimers[0]
            if (!timer) return

            // play
            if (e.ctrlKey || e.metaKey) {
                playPauseGlobal(timer.id, timer, true)
                return
            }

            // add to project (no need)
        }
    }
    let timerOutputId = localStorage.getItem("timerOutputId") || ""
    let timerDisplayMode = localStorage.getItem("timerDisplayMode") || "overlay"
    const timerAdjustmentOptions = [1, 5, 10, 15, 30, 60, 300]
    let timerAdjustment = Number(localStorage.getItem("timerAdjustment")) || 10

    $: {
        if (timerOutputId) localStorage.setItem("timerOutputId", timerOutputId)
        if (timerDisplayMode) localStorage.setItem("timerDisplayMode", timerDisplayMode)
        if (timerAdjustment) localStorage.setItem("timerAdjustment", String(timerAdjustment))
    }

    // MENSAJE: se muestra junto al timer en los outputs (franja automática o {{message}} en la plantilla)
    const DEFAULT_MESSAGES = ["Ve concluyendo", "Queda 1 minuto", "Tiempo cumplido", "Habla más fuerte, por favor"]
    let messageDraft = ""
    let recentMessages: string[] = loadRecentMessages()

    function loadRecentMessages() {
        try {
            const stored = JSON.parse(localStorage.getItem("timerMessageRecents") || "null")
            if (Array.isArray(stored) && stored.length) return stored.filter((a) => typeof a === "string")
        } catch {
            // ignore invalid data
        }
        return [...DEFAULT_MESSAGES]
    }

    function sendMessage(text = messageDraft) {
        const value = text.trim()
        if (!value) return
        timerMessage.set({ text: value, stamp: Date.now() })
        recentMessages = [value, ...recentMessages.filter((a) => a !== value)].slice(0, 10)
        localStorage.setItem("timerMessageRecents", JSON.stringify(recentMessages))
        messageDraft = ""
    }

    function clearMessage() {
        timerMessage.set({ text: "", stamp: Date.now() })
    }

    function messageKeydown(e: KeyboardEvent) {
        e.stopPropagation()
        if (e.key === "Enter") sendMessage()
        else if (e.key === "Escape") messageDraft = ""
    }

    function toggleTimer(timer: any, isPlaying: boolean) {
        if (!isPlaying) {
            sendTimerToOutputById(timer.id)
        }
        playPauseGlobal(timer.id, timer)
    }
</script>

<svelte:window on:keydown={keydown} on:mouseup={() => disableDragging.set(false)} />

{#if filteredTimers.length}
    {#if !onlyPlaying}
        <div class="timer-controls">
            <div class="control-group">
                <p><T id="remote.output" /></p>
                <select bind:value={timerOutputId}>
                    <option value="none"><T id="settings.none" /></option>
                    <option value="active"><T id="settings.active_output" /></option>
                    {#each Object.keys($outputs).filter((id) => !$outputs[id].stageOutput) as id}
                        <option value={id}>{$outputs[id].name || "Output " + id}</option>
                    {/each}
                </select>
            </div>
            <div class="control-group">
                <p><T id="tabs.overlays" /> / <T id="tabs.shows" /></p>
                <select bind:value={timerDisplayMode}>
                    <option value="overlay">Overlay</option>
                    <option value="slide">Slide</option>
                </select>
            </div>
        </div>
        <div class="message-bar" class:live={!!$timerMessage.text}>
            <p>Mensaje</p>
            <input type="text" bind:value={messageDraft} list="timer-message-recents" placeholder={$timerMessage.text ? "Escribe otro mensaje y presiona Enter" : "Escribe un mensaje para el timer y presiona Enter"} on:keydown={messageKeydown} />
            <datalist id="timer-message-recents">
                {#each recentMessages as recent}
                    <option value={recent} />
                {/each}
            </datalist>
            <button class="message-send" disabled={!messageDraft.trim()} on:click={() => sendMessage()}>Enviar</button>
            {#if $timerMessage.text}
                <span class="message-live" title={$timerMessage.text}><i />{$timerMessage.text}</span>
                <button class="message-clear" on:click={clearMessage} title="Quitar mensaje de la pantalla">Quitar</button>
            {/if}
        </div>
    {/if}

    <div class="timers context #timers{readOnly ? '_readonly' : ''}" style={onlyPlaying ? "" : "padding-bottom: 60px;"} on:drop|preventDefault={(e) => ondrop(e, "timers")} on:dragover|preventDefault>
        {#each filteredTimers as timer, i}
            {@const isReadOnly = readOnly || !!timer.tags?.some((tagId) => profile[tagId] === "read")}
            {@const title = timer.type === filteredTimers[i - 1]?.type ? "" : timer.type}
            {@const isActive = $activeTimers.find((a) => a.id === timer.id)}
            {@const isPlaying = timer.type !== "counter" || $activeTimers.find((a) => a.id === timer.id && a.paused !== true)}
            {@const startTime = timer.startDynamic !== undefined ? (getTimerDynamicValue(timer.startDynamic) ?? 0) : timer.start || 0}
            {@const endTime = timer.endDynamic !== undefined ? (getTimerDynamicValue(timer.endDynamic) ?? 0) : timer.end || 0}

            {#if i === 0 && list.length}
                <h5><T id="remote.project" /></h5>
            {:else if title && i > 0}
                <h5><T id={timerTypeNames[title]} /></h5>
            {/if}

            <SelectElem id="global_timer" data={timer} draggable={!onlyPlaying} selectable={!onlyPlaying} trigger={onlyPlaying ? null : "column"} borders="edges" dropAbove={i === 0 || timer.type !== filteredTimers[i - 1]?.type}>
                <div class="timer-row {onlyPlaying ? '' : `context #global_timer${isReadOnly ? '_readonly' : ''}`}" class:outline={!onlyPlaying && isActive} class:project={list.includes(timer.id)} class:playing={!!isActive && !!isPlaying}>
                    <div class="timer-identity">
                        {#if !onlyPlaying}
                            <Button disabled={isReadOnly} on:click={() => toggleLinkMode(timer.id)} title="Link to Item" style={$linkingTimerId === timer.id ? "background-color: var(--secondary); border-radius: 4px;" : ""}>
                                <Icon id="link" white />
                            </Button>
                        {/if}
                        <Button disabled={isReadOnly || timer.type !== "counter"} on:click={() => toggleTimer(timer, isPlaying)} title={translateText(isPlaying ? "media.pause" : "media.play")}>
                            <Icon id={isPlaying ? "pause" : "play"} white={!isPlaying} />
                        </Button>
                        {#if !onlyPlaying}
                            <p class="timer-name" data-title={timer.name} on:click={() => editTitle(timer, isReadOnly)}>
                                {#if timer.name}
                                    {timer.name}
                                {:else}
                                    <span style="opacity: 0.5;">
                                        <T id="main.unnamed" />
                                    </span>
                                {/if}
                            </p>
                        {/if}
                    </div>

                    <div class="timer-progress">
                        {#if timer.type === "counter"}
                            <Slider disabled={isReadOnly} style="background: var(--primary);" on:input={(e) => updateActiveTimer(e, { id: timer.id }, timer)} on:mousedown={() => disableDragging.set(true)} value={getCurrentValue(timer, { id: timer.id }, $activeTimers)} min={Math.min(startTime, endTime)} max={Math.max(startTime, endTime)} invert={endTime < startTime} />
                        {/if}
                    </div>

                    <div class="timer-actions">
                        <span class="timer-value" role="none" on:click={() => editTime(timer, isReadOnly)}>
                            <Timer id={timer.id} {today} />
                            <!-- {getTimes(list[active].timer.start, list[active].timer.format)} -->

                            {#if timer.type === "counter" && endTime && endTime !== 0}
                                <span class="end">
                                    {joinTime(secondsToTime(endTime))}
                                </span>
                            {/if}
                        </span>

                        {#if timer.type === "counter" && isActive}
                            {@const currentVal = getCurrentValue(timer, { id: timer.id }, $activeTimers)}
                            {@const minVal = Math.min(startTime, endTime)}
                            {@const maxVal = Math.max(startTime, endTime)}
                            {#if !onlyPlaying}
                                <button class="step-button" disabled={isReadOnly || currentVal <= minVal} on:click={() => adjustTimer(-timerAdjustment, { id: timer.id }, minVal, maxVal)} title={translateText("timer.subtract_time").replace("{}", String(timerAdjustment))}>−{timerAdjustment < 60 ? `${timerAdjustment}s` : `${timerAdjustment / 60}m`}</button>
                                <select class="step-amount" bind:value={timerAdjustment} disabled={isReadOnly} aria-label={translateText("timer.adjust_amount")} title={translateText("timer.adjust_amount")} on:mousedown|stopPropagation on:click|stopPropagation>
                                    {#each timerAdjustmentOptions as seconds}
                                        <option value={seconds}>{seconds < 60 ? `${seconds}s` : `${seconds / 60}m`}</option>
                                    {/each}
                                </select>
                                <button class="step-button" disabled={isReadOnly || currentVal >= maxVal} on:click={() => adjustTimer(timerAdjustment, { id: timer.id }, minVal, maxVal)} title={translateText("timer.add_time").replace("{}", String(timerAdjustment))}>+{timerAdjustment < 60 ? `${timerAdjustment}s` : `${timerAdjustment / 60}m`}</button>
                            {/if}

                            <Button on:click={() => resetTimer(timer.id)} title={translateText("media.stop")} disabled={isReadOnly || !isActive}>
                                <Icon id="stop" white={!isPlaying} />
                            </Button>
                        {/if}

                        {#if !onlyPlaying}
                            <Button on:click={() => openSettings(timer)} title={translateText("actions.edit")} disabled={isReadOnly}>
                                <Icon id="settings" white />
                            </Button>
                        {/if}
                    </div>
                </div>
            </SelectElem>
        {/each}
    </div>
{:else}
    <Center faded>
        <T id="empty.general" />
    </Center>
{/if}

{#if !onlyPlaying}
    <FloatingInputs onlyOne>
        <MaterialButton disabled={readOnly} icon="add" title="new.timer" on:click={() => activePopup.set("timer")}>
            {#if !$labelsDisabled}<T id="new.timer" />{/if}
        </MaterialButton>
    </FloatingInputs>
{/if}

<style>
    .timer-controls {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 9px 12px;
        border-bottom: 1px solid var(--primary-lighter);
        background: linear-gradient(180deg, var(--primary-darkest), rgb(7 11 18 / 0.82));
    }
    .control-group {
        display: flex;
        align-items: center;
        gap: 7px;
        min-width: 0;
    }
    .control-group p {
        opacity: 0.58;
        font-size: 0.68rem;
        font-weight: 750;
        letter-spacing: 0.08em;
        text-transform: uppercase;
    }
    .control-group select {
        min-width: 80px;
        max-width: 180px;
        padding: 6px 24px 6px 8px;
        border: 1px solid var(--primary-lighter);
        border-radius: 7px;
        color: var(--text);
        background: var(--primary);
    }
    .message-bar {
        display: flex;
        align-items: center;
        gap: 7px;
        padding: 7px 12px;
        border-bottom: 1px solid var(--primary-lighter);
        background: var(--primary-darkest);
    }
    .message-bar.live {
        box-shadow: inset 3px 0 0 #ffae36;
    }
    .message-bar p {
        opacity: 0.58;
        font-size: 0.68rem;
        font-weight: 750;
        letter-spacing: 0.08em;
        text-transform: uppercase;
    }
    .message-bar input {
        flex: 1;
        min-width: 120px;
        padding: 6px 9px;
        border: 1px solid var(--primary-lighter);
        border-radius: 7px;
        color: var(--text);
        background: var(--primary);
        font-size: 0.85rem;
    }
    .message-bar input:focus {
        outline: none;
        border-color: var(--secondary);
    }
    .message-bar button {
        height: 30px;
        padding: 0 11px;
        border: 1px solid var(--primary-lighter);
        border-radius: 7px;
        color: var(--text);
        background: var(--primary-darker);
        font-size: 0.75rem;
        font-weight: 800;
        cursor: pointer;
    }
    .message-bar .message-send:not(:disabled) {
        border-color: var(--secondary);
        color: var(--secondary);
    }
    .message-bar .message-clear:hover {
        border-color: #ff4d4f;
        color: #ff4d4f;
    }
    .message-bar button:disabled {
        opacity: 0.35;
        cursor: default;
    }
    .message-live {
        max-width: 32%;
        overflow: hidden;
        padding: 4px 9px;
        border-radius: 999px;
        background: rgb(255 174 54 / 0.14);
        color: #ffae36;
        font-size: 0.72rem;
        font-weight: 700;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .message-live i {
        display: inline-block;
        width: 6px;
        height: 6px;
        margin-right: 6px;
        border-radius: 50%;
        background: currentColor;
        vertical-align: middle;
    }

    .timers {
        flex: 1;
        overflow: auto;
        padding: 6px;
    }
    .timers :global(.selectElem:not(.isSelected):nth-child(even)) {
        background-color: rgb(0 0 20 / 0.08);
    }

    .timer-row {
        position: relative;
        display: grid;
        grid-template-columns: minmax(190px, 0.9fr) minmax(150px, 1.35fr) auto;
        align-items: center;
        gap: 12px;
        min-height: 58px;
        padding: 7px 9px;
        border: 1px solid transparent;
        border-radius: 9px;
        background: rgb(255 255 255 / 0.018);
        transition:
            border-color 150ms ease,
            background-color 150ms ease;
    }
    .timer-row:hover {
        border-color: var(--primary-lighter);
        background: rgb(255 255 255 / 0.04);
    }
    .timer-row.playing::before {
        content: "";
        position: absolute;
        inset: 9px auto 9px 0;
        width: 3px;
        border-radius: 99px;
        background: #32d583;
        box-shadow: 0 0 12px rgb(50 213 131 / 0.55);
    }
    .timer-identity,
    .timer-actions {
        display: flex;
        align-items: center;
        min-width: 0;
    }
    .timer-name {
        min-width: 0;
        overflow: hidden;
        padding: 0 7px;
        cursor: pointer;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-weight: 580;
    }
    .timer-progress {
        min-width: 0;
    }
    .timer-actions {
        justify-content: flex-end;
        flex-shrink: 0;
        gap: 3px;
    }
    .timer-value {
        display: flex;
        align-items: baseline;
        min-width: 98px;
        padding: 0 7px;
        cursor: pointer;
        font-variant-numeric: tabular-nums;
    }
    .end {
        align-self: center;
        margin-left: 5px;
        opacity: 0.55;
        font-size: 0.72em;
    }
    .step-button {
        height: 30px;
        min-width: 43px;
        padding: 0 7px;
        border: 1px solid var(--primary-lighter);
        border-radius: 6px;
        color: var(--text);
        background: var(--primary-darker);
        font-size: 0.72rem;
        font-weight: 800;
        font-variant-numeric: tabular-nums;
    }
    .step-button:hover:not(:disabled) {
        border-color: var(--secondary);
        color: var(--secondary);
    }
    .step-amount {
        height: 30px;
        min-width: 52px;
        padding: 0 20px 0 7px;
        border: 1px solid var(--secondary);
        border-radius: 6px;
        color: var(--secondary);
        background: var(--primary-darkest);
        font-size: 0.72rem;
        font-weight: 800;
        font-variant-numeric: tabular-nums;
        cursor: pointer;
    }
    .step-amount:disabled {
        cursor: default;
        opacity: 0.32;
    }
    .step-button:disabled {
        opacity: 0.32;
    }

    .timers div.outline {
        outline-offset: -2px;
        outline: 2px solid var(--secondary) !important;
    }

    .timers div.project {
        background-color: var(--primary-darkest);
    }

    h5 {
        overflow: visible;
        text-align: center;
        padding: 5px;
        background-color: var(--primary-darkest);
        color: var(--text);
        font-size: 0.8em;
        text-transform: uppercase;
    }

    @media (max-width: 1100px) {
        .timer-row {
            grid-template-columns: minmax(170px, 1fr) minmax(120px, 0.8fr) auto;
            gap: 7px;
        }
        .timer-controls {
            flex-wrap: wrap;
        }
    }
</style>
