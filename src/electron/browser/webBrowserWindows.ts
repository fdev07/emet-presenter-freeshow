// ----- FreeShow -----
// Navegador interno: ventanas ocultas en el proceso principal que renderizan
// páginas web a una resolución REAL (ej. 1920x1080 o 4K) sin importar el tamaño
// del panel de control. El panel y el output solo muestran un espejo (capturePage),
// y la interacción se reenvía con sendInputEvent.
// Al vivir aquí (y no en un <webview> del panel), las páginas NO se recargan
// al cambiar de vista en la interfaz.

import { app, BrowserWindow } from "electron"

const browsers = new Map<string, BrowserWindow>()

// mantener la página "creyendo" que está visible aunque la ventana esté oculta,
// si no, sitios como YouTube pausan el video (visibilityState)
const DEFAULT_SIZE = { width: 1920, height: 1080 }

// ---- Shims inyectados en cada página ----

// fullscreen contenido dentro del viewport (no de la ventana/app)
const FULLSCREEN_SHIM = `
    (function() {
        if (window.__fsFakeFullscreen) return;
        window.__fsFakeFullscreen = true;

        let fsEl = null;
        const style = document.createElement('style');
        style.textContent = '.__fs-fake-fullscreen{position:fixed!important;top:0!important;left:0!important;width:100vw!important;height:100vh!important;max-width:none!important;max-height:none!important;z-index:2147483647!important;background:#000!important;margin:0!important;padding:0!important;transform:none!important;}';
        (document.head || document.documentElement).appendChild(style);

        function change() {
            document.dispatchEvent(new Event('fullscreenchange'));
            document.dispatchEvent(new Event('webkitfullscreenchange'));
        }
        function enter() {
            const el = this === document || !this ? document.documentElement : this;
            if (fsEl) fsEl.classList.remove('__fs-fake-fullscreen');
            fsEl = el;
            el.classList.add('__fs-fake-fullscreen');
            change();
            return Promise.resolve();
        }
        function exit() {
            if (fsEl) fsEl.classList.remove('__fs-fake-fullscreen');
            fsEl = null;
            change();
            return Promise.resolve();
        }

        Element.prototype.requestFullscreen = enter;
        Element.prototype.webkitRequestFullscreen = enter;
        Element.prototype.webkitRequestFullScreen = enter;
        Document.prototype.exitFullscreen = exit;
        Document.prototype.webkitExitFullscreen = exit;
        Object.defineProperty(Document.prototype, 'fullscreenElement', { get: () => fsEl, configurable: true });
        Object.defineProperty(Document.prototype, 'webkitFullscreenElement', { get: () => fsEl, configurable: true });
        Object.defineProperty(Document.prototype, 'webkitCurrentFullScreenElement', { get: () => fsEl, configurable: true });
        Object.defineProperty(Document.prototype, 'fullscreenEnabled', { get: () => true, configurable: true });
        Object.defineProperty(Document.prototype, 'webkitFullscreenEnabled', { get: () => true, configurable: true });

        window.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && fsEl) { e.stopPropagation(); exit(); }
        }, true);
    })()
`

// forzar SDR: los videos HDR/Dolby Vision rompen capturePage (parpadeo gris)
const SDR_SHIM = `
    (function() {
        if (window.__fsForceSDR) return;
        window.__fsForceSDR = true;

        const origMatchMedia = window.matchMedia.bind(window);
        window.matchMedia = function(q) {
            try {
                if (typeof q === 'string' && (q.includes('dynamic-range') || q.includes('color-gamut'))) {
                    const matches = q.includes('dynamic-range') ? q.includes('standard') : q.includes('srgb');
                    return {
                        matches, media: q, onchange: null,
                        addListener() {}, removeListener() {},
                        addEventListener() {}, removeEventListener() {},
                        dispatchEvent() { return false; }
                    };
                }
            } catch (e) {}
            return origMatchMedia(q);
        };

        function isHdrCodec(s) {
            if (typeof s !== 'string') return false;
            s = s.toLowerCase();
            if (/dvh1|dvhe|dva1|dvav|dav1/.test(s)) return true;
            if (/(vp09|av01)\\./.test(s) && /\\.(16|18)\\./.test(s)) return true;
            if (/(hev1|hvc1)\\.2/.test(s)) return true;
            return false;
        }

        if (navigator.mediaCapabilities && navigator.mediaCapabilities.decodingInfo) {
            const origDecodingInfo = navigator.mediaCapabilities.decodingInfo.bind(navigator.mediaCapabilities);
            navigator.mediaCapabilities.decodingInfo = function(cfg) {
                try {
                    const v = cfg && cfg.video;
                    const tf = v && v.transferFunction;
                    if (v && (v.hdrMetadataType || tf === 'pq' || tf === 'hlg' || isHdrCodec(v.contentType || ''))) {
                        return Promise.resolve({ supported: false, smooth: false, powerEfficient: false, keySystemAccess: null, configuration: cfg });
                    }
                } catch (e) {}
                return origDecodingInfo(cfg);
            };
        }
        if (window.MediaSource && MediaSource.isTypeSupported) {
            const origIsTypeSupported = MediaSource.isTypeSupported.bind(MediaSource);
            MediaSource.isTypeSupported = function(type) {
                try { if (isHdrCodec(type)) return false; } catch (e) {}
                return origIsTypeSupported(type);
            };
        }
        const origCanPlayType = HTMLMediaElement.prototype.canPlayType;
        HTMLMediaElement.prototype.canPlayType = function(type) {
            try { if (isHdrCodec(type)) return ''; } catch (e) {}
            return origCanPlayType.call(this, type);
        };
    })()
`

function injectShims(contents: Electron.WebContents) {
    contents.executeJavaScript(FULLSCREEN_SHIM).catch(() => null)
    contents.executeJavaScript(SDR_SHIM).catch(() => null)
}

// ---- gestión de ventanas ----

function createBrowser(id: string, url: string, width: number, height: number): BrowserWindow {
    const win = new BrowserWindow({
        width: width || DEFAULT_SIZE.width,
        height: height || DEFAULT_SIZE.height,
        show: false,
        frame: false,
        skipTaskbar: true,
        // seguir renderizando aunque la ventana nunca se muestre
        // (document.visibilityState = "visible" → YouTube no pausa)
        paintWhenInitiallyHidden: true,
        webPreferences: {
            backgroundThrottling: false,
            autoplayPolicy: "no-user-gesture-required",
            // sesión persistente: logins/cookies sobreviven reinicios
            partition: "persist:webbrowser",
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false
        }
    })

    win.webContents.setBackgroundThrottling(false)

    // links target=_blank / window.open → navegar en la misma "tab"
    win.webContents.setWindowOpenHandler(({ url: newUrl }) => {
        if (/^https?:\/\//i.test(newUrl)) win.webContents.loadURL(newUrl).catch(() => null)
        return { action: "deny" }
    })

    win.webContents.on("dom-ready", () => injectShims(win.webContents))

    win.on("closed", () => browsers.delete(id))

    win.loadURL(url).catch(() => null)

    browsers.set(id, win)
    return win
}

function getState(id: string) {
    const win = browsers.get(id)
    if (!win || win.isDestroyed()) return null

    const contents: any = win.webContents
    const [width, height] = win.getContentSize()
    return {
        id,
        url: contents.getURL(),
        title: contents.getTitle(),
        canGoBack: contents.navigationHistory ? contents.navigationHistory.canGoBack() : contents.canGoBack(),
        canGoForward: contents.navigationHistory ? contents.navigationHistory.canGoForward() : contents.canGoForward(),
        loading: contents.isLoading(),
        muted: contents.isAudioMuted(),
        webContentsId: contents.id,
        width,
        height
    }
}

function forwardInput(contents: Electron.WebContents, ev: any) {
    const modifiers = Array.isArray(ev.modifiers) ? ev.modifiers : []

    switch (ev.type) {
        case "move":
            contents.sendInputEvent({ type: "mouseMove", x: ev.x, y: ev.y, modifiers } as any)
            break
        case "down":
            contents.focus()
            contents.sendInputEvent({ type: "mouseDown", x: ev.x, y: ev.y, button: ev.button || "left", clickCount: ev.clickCount || 1, modifiers } as any)
            break
        case "up":
            contents.sendInputEvent({ type: "mouseUp", x: ev.x, y: ev.y, button: ev.button || "left", clickCount: ev.clickCount || 1, modifiers } as any)
            break
        case "wheel":
            contents.sendInputEvent({ type: "mouseWheel", x: ev.x, y: ev.y, deltaX: -(ev.deltaX || 0), deltaY: -(ev.deltaY || 0), canScroll: true, modifiers } as any)
            break
        case "keyDown":
            contents.sendInputEvent({ type: "keyDown", keyCode: ev.keyCode, modifiers } as any)
            break
        case "keyUp":
            contents.sendInputEvent({ type: "keyUp", keyCode: ev.keyCode, modifiers } as any)
            break
        case "char":
            contents.sendInputEvent({ type: "char", keyCode: ev.keyCode, modifiers } as any)
            break
        default:
            break
    }
}

export function webBrowserControl(data: any): any {
    const id: string = data?.id || ""
    const win = browsers.get(id)
    const exists = !!win && !win.isDestroyed()

    switch (data?.action) {
        case "create": {
            // si ya existe NO se recarga — ese es el punto: la página sigue viva
            if (!exists) createBrowser(id, data.url || "about:blank", data.width, data.height)
            return getState(id)
        }
        case "list":
            return [...browsers.keys()].map((key) => getState(key)).filter(Boolean)
        case "state":
            return getState(id)
        case "navigate": {
            if (exists && data.url) win!.webContents.loadURL(data.url).catch(() => null)
            return getState(id)
        }
        case "back": {
            if (exists) {
                const c: any = win!.webContents
                c.navigationHistory ? c.navigationHistory.goBack() : c.goBack()
            }
            return getState(id)
        }
        case "forward": {
            if (exists) {
                const c: any = win!.webContents
                c.navigationHistory ? c.navigationHistory.goForward() : c.goForward()
            }
            return getState(id)
        }
        case "reload":
            if (exists) win!.webContents.reload()
            return getState(id)
        case "setSize": {
            if (exists && data.width && data.height) win!.setContentSize(Math.round(data.width), Math.round(data.height))
            return getState(id)
        }
        case "setZoom":
            if (exists) win!.webContents.setZoomFactor(data.zoom || 1)
            return getState(id)
        case "setMuted":
            if (exists) win!.webContents.setAudioMuted(!!data.muted)
            return getState(id)
        case "input": {
            if (exists) {
                const events = Array.isArray(data.events) ? data.events : [data.event]
                events.forEach((ev: any) => ev && forwardInput(win!.webContents, ev))
            }
            return null
        }
        case "destroy":
            if (exists) win!.destroy()
            browsers.delete(id)
            return true
        case "destroyAll":
            destroyAllWebBrowsers()
            return true
        default:
            return null
    }
}

export function destroyAllWebBrowsers() {
    browsers.forEach((win) => {
        if (!win.isDestroyed()) win.destroy()
    })
    browsers.clear()
}

// no dejar ventanas ocultas vivas al cerrar la app
app.on("before-quit", () => destroyAllWebBrowsers())
