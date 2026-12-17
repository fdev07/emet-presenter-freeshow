<script lang="ts">
    import { onDestroy, onMount } from "svelte"

    // Generic custom template engine: shadow DOM isolation, sanitized HTML,
    // {{token}} bindings updated in place, and scoped JS execution.
    // Timer, scripture and hymnal templates all render through this.

    export let html = ""
    export let css = ""
    export let js = ""
    export let tokens: string[] = [] // allowed {{token}} names (static per area)
    export let values: { [key: string]: string } = {}
    export let cssVariables: { [key: string]: string } = {}
    export let dataset: { [key: string]: string } = {}
    export let apiName = "template" // global object name exposed to template JS
    // thumbnails/previews: stop the template's timers and animation frames after this many ms
    // so dozens of animated templates in a list don't eat the CPU (0 = keep running)
    export let freezeAfter = 0

    const BLOCKED_ELEMENTS = "script,iframe,object,embed,link,meta,base,style"
    const TEMPLATE_BASE_CSS = `
:host {
    display: block;
    width: 100%;
    height: 100%;
    overflow: hidden;
}

.template-root {
    width: 100%;
    height: 100%;
    container-type: size;
}
`

    type TextBinding = { type: "text"; node: Text; token: string }
    type AttributeBinding = { type: "attribute"; element: Element; attribute: string; template: string }
    type Binding = TextBinding | AttributeBinding
    type GlobalListener = { target: EventTarget; type: string; listener: any; options?: any }

    let host: HTMLDivElement
    let shadowRoot: ShadowRoot | null = null
    let styleElement: HTMLStyleElement | null = null
    let contentElement: HTMLDivElement | null = null
    let bindings: Binding[] = []
    let extractedScripts: string[] = []
    let renderedHTML: string | null = null
    let renderedCSS: string | null = null
    let renderedJS: string | null = null
    let scriptCleanups: (() => void)[] = []
    let updateCallbacks: ((values: { [key: string]: string }) => void)[] = []
    let templateApi: { values: { [key: string]: string }; onUpdate: (callback: any) => void; onCleanup: (callback: any) => void } | null = null

    $: escapedTokens = (tokens.length ? tokens : ["_none_"]).map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    $: tokenPattern = new RegExp(`{{(${escapedTokens.join("|")})}}`, "g")

    onMount(() => {
        shadowRoot = host.shadowRoot || host.attachShadow({ mode: "open" })
        styleElement = document.createElement("style")
        contentElement = document.createElement("div")
        // "timer-template-root" kept for backwards compatibility with existing timer template CSS
        contentElement.className = "template-root timer-template-root"
        shadowRoot.replaceChildren(styleElement, contentElement)

        renderMarkup()
        updateStyles()
        updateValues()
    })

    onDestroy(cleanupScripts)

    $: if (shadowRoot && html !== renderedHTML) renderMarkup()
    $: if (styleElement && css !== renderedCSS) updateStyles()
    $: if (contentElement && js !== renderedJS) runScripts()
    $: valuesKey = JSON.stringify([values, cssVariables, dataset])
    $: if (contentElement && valuesKey) updateValues()

    function renderMarkup() {
        if (!contentElement) return

        const template = document.createElement("template")
        template.innerHTML = html || ""

        // inline <script> pasted along with the HTML runs through the same
        // scoped executor as the JS tab (external src scripts are skipped)
        extractedScripts = []
        template.content.querySelectorAll("script").forEach((script) => {
            if (!script.getAttribute("src")) extractedScripts.push(script.textContent || "")
        })

        template.content.querySelectorAll(BLOCKED_ELEMENTS).forEach((element) => element.remove())

        bindings = []
        template.content.querySelectorAll("*").forEach((element) => {
            Array.from(element.attributes).forEach((attribute) => {
                const attributeName = attribute.name.toLowerCase()
                const attributeValue = attribute.value.trim()

                if (attributeName.startsWith("on") || attributeName === "srcdoc") {
                    element.removeAttribute(attribute.name)
                    return
                }

                if (["href", "src", "xlink:href"].includes(attributeName) && /^(javascript|vbscript):/i.test(attributeValue)) {
                    element.removeAttribute(attribute.name)
                    return
                }

                if (tokenPattern.test(attribute.value)) {
                    tokenPattern.lastIndex = 0
                    bindings.push({ type: "attribute", element, attribute: attribute.name, template: attribute.value })
                }
                tokenPattern.lastIndex = 0
            })
        })

        const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT)
        const textNodes: Text[] = []
        while (walker.nextNode()) textNodes.push(walker.currentNode as Text)

        textNodes.forEach((textNode) => {
            if (!tokenPattern.test(textNode.data)) {
                tokenPattern.lastIndex = 0
                return
            }
            tokenPattern.lastIndex = 0

            const fragment = document.createDocumentFragment()
            let lastIndex = 0
            for (const match of textNode.data.matchAll(tokenPattern)) {
                if (match.index! > lastIndex) fragment.append(document.createTextNode(textNode.data.slice(lastIndex, match.index)))
                const valueNode = document.createTextNode("")
                bindings.push({ type: "text", node: valueNode, token: match[1] })
                fragment.append(valueNode)
                lastIndex = match.index! + match[0].length
            }
            if (lastIndex < textNode.data.length) fragment.append(document.createTextNode(textNode.data.slice(lastIndex)))
            textNode.replaceWith(fragment)
        })

        contentElement.replaceChildren(template.content)
        renderedHTML = html
        updateValues()
        runScripts()
    }

    function updateStyles() {
        if (!styleElement) return
        styleElement.textContent = TEMPLATE_BASE_CSS + scopeViewportUnits(css || "")
        renderedCSS = css
    }

    function scopeViewportUnits(value: string) {
        // Templates live inside a scaled 1920x1080 canvas. Browser viewport
        // units would otherwise resolve against two different windows (control
        // and output), so scope them to the template container for WYSIWYG parity.
        const units = { vw: "cqw", vh: "cqh", vmin: "cqmin", vmax: "cqmax" }
        return value.replace(/(-?(?:\d+|\d*\.\d+))(vmin|vmax|vw|vh)\b/g, (_match, amount, unit) => `${amount}${units[unit]}`)
    }

    function updateValues() {
        if (!contentElement) return

        bindings.forEach((binding) => {
            if (binding.type === "text") {
                binding.node.data = values[binding.token] ?? ""
                return
            }

            const value = binding.template.replace(tokenPattern, (_match, token) => values[token] ?? "")
            if (["href", "src", "xlink:href"].includes(binding.attribute.toLowerCase()) && /^(javascript|vbscript):/i.test(value.trim())) binding.element.removeAttribute(binding.attribute)
            else binding.element.setAttribute(binding.attribute, value)
        })

        Object.entries(dataset).forEach(([key, value]) => {
            contentElement!.dataset[key] = value
        })

        Object.entries(cssVariables).forEach(([key, value]) => {
            host.style.setProperty(key, value)
        })

        if (templateApi) templateApi.values = values
        updateCallbacks.forEach((callback) => {
            try {
                callback(values)
            } catch (error) {
                console.warn("Custom template onUpdate error:", error)
            }
        })
    }

    function runScripts() {
        if (!contentElement || !shadowRoot) return

        cleanupScripts()
        renderedJS = js

        const code = [...extractedScripts, js || ""].filter((part) => part.trim()).join("\n;\n")
        if (!code) return

        templateApi = {
            values: { ...values },
            onUpdate: (callback: any) => {
                if (typeof callback === "function") updateCallbacks.push(callback)
            },
            onCleanup: (callback: any) => {
                if (typeof callback === "function") scriptCleanups.push(callback)
            }
        }

        // timers and listeners are tracked so reloading the template can't leak them
        const intervals: any[] = []
        const timeouts: any[] = []
        const frames: any[] = []
        const globalListeners: GlobalListener[] = []

        let frozen = false
        const stopTimers = () => {
            intervals.splice(0).forEach((id) => clearInterval(id))
            timeouts.splice(0).forEach((id) => clearTimeout(id))
            frames.splice(0).forEach((id) => cancelAnimationFrame(id))
        }

        const scopedSetInterval = (handler: any, timeout?: any, ...args: any[]) => {
            if (frozen) return 0
            const id = setInterval(handler, timeout, ...args)
            intervals.push(id)
            return id
        }
        const scopedSetTimeout = (handler: any, timeout?: any, ...args: any[]) => {
            if (frozen) return 0
            const id = setTimeout(handler, timeout, ...args)
            timeouts.push(id)
            return id
        }
        const scopedRequestFrame = (callback: FrameRequestCallback) => {
            if (frozen) return 0
            const id = requestAnimationFrame(callback)
            frames.push(id)
            return id
        }

        let freezeTimeout: any = null
        if (freezeAfter > 0) {
            freezeTimeout = setTimeout(() => {
                frozen = true
                stopTimers()
            }, freezeAfter)
        }

        scriptCleanups.push(() => {
            if (freezeTimeout) clearTimeout(freezeTimeout)
            stopTimers()
            globalListeners.forEach(({ target, type, listener, options }) => target.removeEventListener(type, listener, options))
        })

        const scopedDocument = createScopedDocument(globalListeners)
        const scopedWindow = createScopedWindow(scopedDocument, globalListeners, { setInterval: scopedSetInterval, setTimeout: scopedSetTimeout, requestAnimationFrame: scopedRequestFrame })

        const safeApiName = /^[A-Za-z_$][\w$]*$/.test(apiName) ? apiName : "template"

        try {
            const run = new Function("document", "window", "self", "globalThis", "root", safeApiName, "setInterval", "setTimeout", "requestAnimationFrame", code)
            const cleanup = run.call(scopedWindow, scopedDocument, scopedWindow, scopedWindow, scopedWindow, contentElement, templateApi, scopedSetInterval, scopedSetTimeout, scopedRequestFrame)
            if (typeof cleanup === "function") scriptCleanups.push(cleanup)
        } catch (error) {
            console.warn("Custom template script error:", error)
        }

        // paint registered onUpdate handlers right away instead of waiting a tick
        templateApi.values = { ...values }
        updateCallbacks.forEach((callback) => {
            try {
                callback(templateApi!.values)
            } catch (error) {
                console.warn("Custom template onUpdate error:", error)
            }
        })
    }

    function cleanupScripts() {
        updateCallbacks = []
        templateApi = null

        const cleanups = scriptCleanups
        scriptCleanups = []
        cleanups.forEach((cleanup) => {
            try {
                cleanup()
            } catch (error) {
                console.warn("Custom template cleanup error:", error)
            }
        })
    }

    function createScopedDocument(globalListeners: GlobalListener[]) {
        // document.querySelector etc. in template scripts should find the
        // template's own elements, which live inside the shadow root
        const overrides: { [key: string]: any } = {
            querySelector: (selector: string) => contentElement!.querySelector(selector),
            querySelectorAll: (selector: string) => contentElement!.querySelectorAll(selector),
            getElementById: (id: string) => shadowRoot!.getElementById(id),
            getElementsByClassName: (names: string) =>
                contentElement!.querySelectorAll(
                    names
                        .trim()
                        .split(/\s+/)
                        .map((name) => `.${name}`)
                        .join("")
                ),
            getElementsByTagName: (tag: string) => contentElement!.querySelectorAll(tag),
            addEventListener: (type: string, listener: any, options?: any) => {
                // pasted snippets often wait for page load; the template DOM is already built
                if (type === "DOMContentLoaded" || type === "load" || type === "readystatechange") return queueMicrotask(() => listener(new Event(type)))
                document.addEventListener(type, listener, options)
                globalListeners.push({ target: document, type, listener, options })
            },
            removeEventListener: (type: string, listener: any, options?: any) => document.removeEventListener(type, listener, options)
        }

        return new Proxy(overrides, {
            get(target, property) {
                if (typeof property === "string" && property in target) return target[property]
                if (property === "body" || property === "documentElement") return contentElement
                if (property === "head") return shadowRoot
                const value = Reflect.get(document, property)
                return typeof value === "function" ? value.bind(document) : value
            },
            set(target, property, value) {
                target[property as string] = value
                return true
            }
        })
    }

    function createScopedWindow(scopedDocument: any, globalListeners: GlobalListener[], scopedTimers: { [key: string]: any }) {
        const overrides: { [key: string]: any } = {
            document: scopedDocument,
            setInterval: scopedTimers.setInterval,
            setTimeout: scopedTimers.setTimeout,
            requestAnimationFrame: scopedTimers.requestAnimationFrame,
            addEventListener: (type: string, listener: any, options?: any) => {
                if (type === "DOMContentLoaded" || type === "load") return queueMicrotask(() => listener(new Event(type)))
                window.addEventListener(type, listener, options)
                globalListeners.push({ target: window, type, listener, options })
            },
            removeEventListener: (type: string, listener: any, options?: any) => window.removeEventListener(type, listener, options)
        }

        const proxy: any = new Proxy(overrides, {
            get(target, property) {
                if (property === "window" || property === "self" || property === "globalThis" || property === "top" || property === "parent") return proxy
                if (typeof property === "string" && property in target) return target[property]
                const value = Reflect.get(window, property)
                return typeof value === "function" ? value.bind(window) : value
            },
            set(target, property, value) {
                // template globals stay scoped so a reload starts clean
                target[property as string] = value
                return true
            }
        })
        return proxy
    }
</script>

<div class="custom-template-host" bind:this={host} />

<style>
    .custom-template-host {
        display: block;
        width: 100%;
        height: 100%;
        overflow: hidden;
    }
</style>
