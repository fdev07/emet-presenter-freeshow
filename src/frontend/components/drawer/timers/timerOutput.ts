import { sendTimerToOutputById } from "../../helpers/output"

/**
 * Send a timer as an overlay or slide to the output configured in localStorage.
 * This is a standalone function so it can be called from anywhere (not just Timers.svelte).
 */
export function sendTimerToOutput(timerId: string) {
    sendTimerToOutputById(timerId)
}
