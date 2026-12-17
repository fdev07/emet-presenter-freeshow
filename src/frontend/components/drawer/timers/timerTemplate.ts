export const DEFAULT_TIMER_HTML = `<main class="timer-scene">
    <section class="timer-card">
        <header>
            <span class="timer-label">{{name}}</span>
            <span class="timer-percent">{{progress}}%</span>
        </header>

        <div class="timer-value">{{time}}</div>

        <footer>
            <div class="timer-track"><span class="timer-fill"></span></div>
            <span class="timer-status">TIEMPO RESTANTE</span>
        </footer>
    </section>
</main>`

export const DEFAULT_TIMER_CSS = `:host {
    display: block;
    width: 100%;
    height: 100%;
    color: #f7f2e8;
    font-family: "Avenir Next", "Helvetica Neue", sans-serif;
}

* {
    box-sizing: border-box;
}

.timer-scene {
    width: 100%;
    height: 100%;
    display: grid;
    place-items: center;
    padding: 7%;
    background:
        linear-gradient(115deg, rgb(5 9 16 / 0.9), rgb(5 9 16 / 0.5)),
        var(--timer-background-image),
        radial-gradient(circle at 80% 5%, #26334a, #080b11 68%);
    background-size: cover;
    background-position: center;
}

.timer-card {
    width: min(86%, 1500px);
    padding: 5%;
    border: 1px solid rgb(255 255 255 / 0.15);
    border-radius: 3.4vw;
    background: rgb(4 7 12 / 0.82);
    box-shadow: 0 4vw 12vw rgb(0 0 0 / 0.48);
    backdrop-filter: blur(16px);
}

header,
footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 2vw;
}

.timer-label,
.timer-status {
    font-size: clamp(12px, 2.3vw, 44px);
    font-weight: 700;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    opacity: 0.7;
}

.timer-percent {
    color: var(--timer-color);
    font-size: clamp(16px, 3vw, 58px);
    font-weight: 800;
}

.timer-value {
    margin: 5vh 0 7vh;
    font-size: clamp(72px, 18vw, 340px);
    font-weight: 560;
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.07em;
    line-height: 0.82;
    text-align: center;
}

footer {
    flex-direction: column;
    align-items: stretch;
}

.timer-track {
    overflow: hidden;
    height: clamp(12px, 2.2vh, 34px);
    border-radius: 999px;
    background: rgb(255 255 255 / 0.14);
}

.timer-fill {
    display: block;
    width: calc(var(--timer-progress) * 1%);
    height: 100%;
    border-radius: inherit;
    background: var(--timer-color);
    box-shadow: 0 0 28px var(--timer-color);
    transition: width 500ms linear, background-color 250ms ease;
}

.timer-status {
    align-self: flex-end;
    font-size: clamp(9px, 1.2vw, 22px);
}`

export const DEFAULT_TIMER_JS = `// JavaScript de la plantilla (opcional).
// Se ejecuta dentro de la plantilla: document.querySelector() busca solo en tu HTML.
// También funcionan los <script> pegados en la pestaña HTML.
//
// API disponible:
//   timer.values          -> { time, name, progress, seconds, background, color, state, message }
//   timer.onUpdate(fn)    -> fn(values) se llama en cada tick del timer
//   timer.onCleanup(fn)   -> fn() se llama al recargar o cerrar la plantilla
//
// Ejemplo:
// const value = document.querySelector(".timer-value")
// timer.onUpdate((v) => {
//     value.style.opacity = v.state === "paused" ? "0.5" : "1"
// })
`

// {{message}}: mensaje escrito desde el panel de Timers. Si la plantilla lo usa, la franja de mensaje automática se oculta.
export const TIMER_TEMPLATE_VARIABLES = ["{{time}}", "{{name}}", "{{progress}}", "{{seconds}}", "{{background}}", "{{color}}", "{{state}}", "{{message}}"]
export const TIMER_TEMPLATE_CSS_VARIABLES = ["var(--timer-progress)", "var(--timer-seconds)", "var(--timer-color)", "var(--timer-background-image)"]
export const TIMER_TEMPLATE_JS_SNIPPETS = ["timer.values", "timer.onUpdate((values) => {\n\n})", "timer.onCleanup(() => {\n\n})", 'document.querySelector("")']
export const TIMER_PRESENTATION_ITEM_STYLE = "top:0;left:0;height:1080px;width:1920px;"

export interface TimerTemplateDefinition {
    name: string
    html: string
    css: string
    js?: string
    backgroundImage?: string
}
