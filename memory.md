# Memoria de Desarrollo - FreeShow

Este archivo sirve como memoria principal para registrar aprendizajes, decisiones de diseño, evitar repetición de errores y mantener el contexto de los cambios realizados en el proyecto.

## Historial de Errores y Soluciones

### Bug de navegación al arrastrar archivos multimedia externos en la ventana de previsualización (Preview) y en la ventana física de Output

*   **Problema**: Al arrastrar un archivo de video o imagen desde el sistema de archivos del sistema operativo ( Finder en macOS) directamente a la sección de previsualización del Output (`MultiOutputs.svelte`), se comenzaba a reproducir el video, pero los controles de reproducción (play/pause, barra de progreso, volumen, mute, clear) no funcionaban. Al hacer clic en "clear", el preview se limpiaba en la ventana de control, pero el video y audio continuaban reproduciéndose en la pantalla de salida física.
*   **Causa**: 
    1. El componente `MultiOutputs.svelte` retornaba tempranamente en sus manejadores de eventos `dragover` y `drop` si la propiedad `$selected.id` no formaba parte de los identificadores internos conocidos (`slide`, `media`, `player`, `show`). Como el drag era un archivo externo del SO, `$selected.id` era indefinido.
    2. Al retornar tempranamente, no se ejecutaba `e.preventDefault()`. Chromium, por defecto, maneja el evento de drop navegando la ventana o el iframe actual hacia la URL del archivo local (`file:///...`).
    3. Como el iframe/ventana de salida física se navegaba por completo al archivo de video nativo de Chromium, la aplicación Svelte de FreeShow dejaba de ejecutarse en esa ventana, perdiendo la conexión IPC y quedando fuera del control de la ventana principal.
*   **Solución**:
    1. Prevenir el comportamiento por defecto de navegación de Chromium a nivel global interceptando los eventos `dragover` y `drop` en `svelte:window` dentro de `App.svelte` (que se carga en todas las ventanas de la aplicación).
    2. Habilitar la detección de arrastre de archivos del sistema operativo (`e.dataTransfer.types.includes("Files")`) en los manejadores `handleDragOver` y `handleDrop` de `MultiOutputs.svelte`.
    3. Cuando ocurra un drop de archivos del SO en `MultiOutputs.svelte`, obtener la ruta absoluta (`file.path` proporcionada por Electron) y el tipo de medio correspondiente (a través de `getMediaType` e `isMediaExtension`), y pasarlo a `sendMediaToOutput` para que se registre e inicialice correctamente en el estado de la aplicación Svelte, asegurando que los controles y la opción de limpieza funcionen correctamente.

### Bug de control y limpieza de reproducción de archivos multimedia locales desde el drawer de carpetas

*   **Problema**: Al hacer clic o arrastrar un archivo de video local desde el drawer inferior de carpetas (dentro de la aplicación) hacia la pantalla/preview de salida, el video se reproducía, pero los controles (reproducir/pausar, mute, volumen, timeline) no funcionaban y la limpieza de pantalla ("clear") borraba el preview de la ventana principal pero dejaba el video/audio reproduciéndose en la pantalla física de salida.
*   **Causa**:
    1. En producción, con `webSecurity: true`, Chromium bloquea por CORS la conexión de elementos de video locales (`file://`) al `AudioContext` de Web Audio en `AudioAnalyser.ts`. Esto hacía que `AudioAnalyser.attach` fallara silenciosamente y desviara el audio nativamente al navegador.
    2. Aunque el reproductor nativo del elemento de video de Chromium soporta los controles habituales, las actualizaciones del volumen y el estado de reproducción dependen de la reactividad del objeto `videoData` en `BackgroundMedia.svelte`.
    3. En `BackgroundMedia.svelte`, la función `updateValues()` y otras sentencias de mirror/preview modificaban las propiedades de `videoData` de forma mutable (ej. `videoData.paused = data.paused`). En Svelte 3, la mutación directa de propiedades no activa la reactividad de Svelte, impidiendo que los cambios se envíen a los reproductores nativos hijos o de vuelta a la ventana principal del controlador vía IPC (`MAIN_DATA`).
*   **Solución**:
    1. Modificar `BackgroundMedia.svelte` para tratar el objeto `videoData` de manera inmutable mediante reasignaciones (usando el operador de propagación `{ ...videoData, paused: ... }` y tipando el objeto como `any` en su declaración). Esto obliga a Svelte 3 a compilar instrucciones de invalidación reactiva.
    2. Resolver la limitación de Svelte 3 en la propagación de dos vías en `Video.svelte`: Svelte 3 compila los enlaces bidireccionales en propiedades de objetos (como `bind:paused={videoData.paused}`) usando una verificación de igualdad de referencia (`parentVar !== (parentVar = childVar)`). Dado que el elemento nativo mutaba la propiedad del objeto sin alterar la referencia del mismo, la invalidación nunca se propagaba al componente padre (`BackgroundMedia.svelte`), bloqueando el envío de `MAIN_DATA` e impidiendo que el controlador conociera el estado real de reproducción y duración (quedando en `00:00` y con controles inoperantes).
    3. Para solucionarlo, eliminamos los enlaces de dos vías en propiedades de `videoData` y pasamos a controlar el elemento `<video>` de forma explícita y directa:
       - Control del controlador al video: Mediante una sentencia reactiva `$: if (video && videoData && video.paused !== videoData.paused) { ... }` que invoca programáticamente los métodos nativos `video.play()` o `video.pause()`.
       - Control del video al controlador: Capturando los eventos nativos del navegador (`on:play`, `on:pause`, `on:loadedmetadata`) para reasignar de forma inmutable el objeto `videoData` con sus nuevos valores, lo que propaga correctamente la referencia actualizada y activa la sincronización IPC (`MAIN_DATA` / `MAIN_TIME`).
    4. **Fuga de recursos al desmontar (Clear / Stop Presentation)**: Cuando un elemento `<video>` local es reproducido, y luego se detiene la presentación, Svelte desmonta el componente del DOM. Sin embargo, Chromium no detiene la decodificación ni detiene el audio nativo (debido al desvío por error de CORS o referencias del AudioContext/Svelte stores). Para solucionarlo, se agregaron instrucciones explícitas en el bloque `onDestroy` de `Video.svelte` y `MediaItem.svelte` que pausan el elemento nativo (`.pause()`), vacían su origen (`.src = ""`) y fuerzan la recarga (`.load()`), liberando inmediatamente los decodificadores y deteniendo cualquier sonido.

### Arrastre de multimedia/diapositivas a un output específico (Drag-to-Play) y Limpieza individual por capa

*   **Problema / Requerimiento**:
    1. **Drag-to-Play**: El usuario necesitaba poder arrastrar archivos multimedia locales (`media`), reproductores en línea de YouTube/Vimeo (`player`), o diapositivas (`slide`) desde su lista correspondiente en la aplicación directamente sobre una de las pantallas de salida específicas (en `MultiOutputs.svelte`) para que se presentaran únicamente en esa salida.
    2. **Limpieza individual**: Al limpiar capas comunes (Background, Slide, Overlays, Timers), si hay múltiples salidas que están mostrando contenido en esa capa, el usuario quería ver una lista desplegable al pasar el mouse por encima del botón de limpieza rápido. Al hacer clic en un output de la lista, este debe limpiar la capa correspondiente solo en esa salida específica.
*   **Causa y Soluciones**:
    1. **Drag-to-Play específico**:
       - Modificamos `MultiOutputs.svelte` para agregar `"media"`, `"player"` y `"show"` al conjunto `SLIDE_DROP_IDS` habilitando la interfaz de drop tanto desde el drawer de media como desde la lista de elementos del proyecto/show (panel lateral izquierdo).
       - En `handleDrop`, determinamos el tipo de elemento arrastrado usando `$selected.id`.
       - Para `"media"`, llamamos a `setOutput("background", { path, type, loop, muted, startAt: 0, ...currentMediaStyle, ignoreLayer: videoType === "foreground" }, false, outputId)`, pasándole el `outputId` específico (cuarto parámetro). Si es de tipo "foreground", primero limpiamos el slide del output llamando a `clearSlideOutput(outputId)`.
       - Para `"player"`, realizamos un flujo similar utilizando `setOutput("background", { id, type: "player", ... }, false, outputId)`.
       - Para `"slide"`, obtenemos el `showId` e `index` y actualizamos el output a través de `setOutput("slide", ..., false, outputId)` y `updateOut(showId, index, slideRef, true, outputId)`.
       - Para `"show"`, obtenemos el elemento del proyecto (`showItem`) y determinamos su tipo interno (`showType`):
         - Si es `"show"` (diapositivas): Cargamos su primer slide habilitado y ejecutamos `setOutput("slide")` y `updateOut()` dirigidos al `outputId`.
         - Si es `"image"` o `"video"`: Lo reproducimos como background (o foreground) mediante `setOutput("background")` con `outputId`.
         - Si es `"player"`, `"overlay"`, o `"pdf"`: Despachamos al output específico usando sus respectivos formateadores.
         - Si es `"audio"`, `"camera"`, `"screen"`, o `"ndi"`: Despachamos globalmente o al output específico según corresponda.
    2. **Limpieza individual en ClearButtons**:
       - En `ClearButtons.svelte`, creamos declaraciones reactivas (`activeBgOutputs`, `activeSlideOutputs`, etc.) filtrando cuáles salidas tienen activos elementos en cada capa (ej. `out?.background` para background, `out?.slide` para slide, etc.).
       - Envolvimos los botones correspondientes en un contenedor con clase `.dropdown-container` que monitorea eventos de mouse (`on:mouseenter`, `on:mouseleave`).
       - Para evitar que el menú flotante desaparezca al mover el mouse, posicionamos el `.output-dropdown` hacia abajo (`top: 100%`) y removimos el margen superior (`margin-top: 0`), eliminando cualquier "brecha" transparente que hiciera perder el foco del hover.
       - Si el mouse está sobre el botón y hay más de una salida activa para esa capa, renderizamos un menú absoluto `.output-dropdown` listando las salidas correspondientes. Al hacer clic, se llama a los métodos de limpieza específicos pasándoles el `outputId`: `clearBackground(outputId)`, `clearSlideOutput(outputId)`, `clearOverlays(outputId)`, y `clearTimers(outputId)`.
       - Para prevenir recortes del menú absoluto por herencia de CSS, modificamos `Preview.svelte` estableciendo `overflow: visible` en la sección contenedora de `ClearButtons.svelte`.

### Controles multimedia individuales por Salida (Per-Media Controls)

*   **Problema / Requerimiento**: Al reproducir videos en múltiples salidas de forma simultánea (ej. un video local en el Output 1 y un video de YouTube en el Output 2), el panel de control de multimedia solo mostraba los controles para una sola salida (debido a que se renderizaba un único componente global de `<MediaControls>`). Además, cualquier acción de reproducción o pausa afectaba globalmente a todas las salidas activas.
*   **Solución**:
    1. **Múltiples Paneles en Preview.svelte**:
       - Modificamos [Preview.svelte](file:///Users/devumch/f-dev/FreeShow/src/frontend/components/output/preview/Preview.svelte) para detectar si hay más de una salida activa reproduciendo un background (`allOutputsWithBackground.length > 1`).
       - En ese caso, realizamos un bucle `{#each}` que renderiza un panel de `<MediaControls>` por cada salida con background activo.
       - Diseñamos cada panel dentro de una tarjeta `.media-controls-card` con bordes laterales y puntos de color reactivos correspondientes a la salida física (`$outputs[outId]?.color`), permitiendo identificar visualmente a qué pantalla pertenece cada barra de controles.
    2. **Aislamiento de Señales en MediaControls.svelte**:
       - Modificamos [MediaControls.svelte](file:///Users/devumch/f-dev/FreeShow/src/frontend/components/output/tools/MediaControls.svelte) para cambiar `activeOutputIds` de ser una lista reactiva global a ser un arreglo con el id de salida propio: `$: activeOutputIds = [outputId]`.
       - Esto asegura que las llamadas de reproducción (`DATA` en IPC) y de barra de progreso/timeline (`TIME` en IPC a través de `VideoSlider.svelte`) se envíen de manera aislada al reproductor de esa salida específica, evitando interferir con el resto de las proyecciones.
    3. **Control de volumen y Mute por hover en MediaControls**:
       - En `MediaControls.svelte`, modificamos el botón de mute para que al hacer hover (`on:mouseenter`/`on:mouseleave` en un contenedor `.volume-container`) se despliegue un control deslizante (`input[type="range"]`) horizontal de volumen hacia la izquierda.
       - Este slider permite ajustar el volumen de `0` a `100` reactivamente. Si el volumen es `0`, el estado de `muted` se establece automáticamente en `true`, y si se arrastra por encima de `0`, se desmutea.
       - Los cambios se transmiten al output a través de `sendToOutput()` (que propaga los valores mutados de `videoData.volume` y `videoData.muted` por IPC).
       - En `BackgroundMedia.svelte`, tipamos `videoData` como `any` y añadimos la sincronización del volumen reactivo (`videoData.volume = data.volume ?? 100`) para que el reproductor multimedia final reciba el volumen deseado y actualice las propiedades nativas del elemento `<video>`.
    4. **Solución a pérdidas de Hover (Flicker / Gap Bug) y Estilo Premium**:
       - **Debounce de Cierre (Buffer de 300ms)**: En `ClearButtons.svelte` y `MediaControls.svelte` implementamos funciones auxiliares (`setHoverBg`, `setHoverVolume`, etc.) que demoran el ocultado 300ms mediante un `setTimeout`. Si el mouse vuelve a entrar en el elemento antes de expirar el temporizador, el cierre se cancela, lo que evita cierres accidentales al mover el cursor rápidamente.
       - **Puentes Pseudo-Elementos CSS (`::before`)**: Agregamos pseudo-elementos transparentes absolutos en `.output-dropdown::before` y `.volume-slider-wrapper::before` que se extienden a lo largo del gap de margen vacío (5px-8px). De esta forma, el cursor siempre permanece sobre un área interactiva del elemento al pasar del botón a la barra o lista, previniendo el evento `mouseleave` nativo.
       - **Diseño Premium**: Se implementó una estética "glassmorphism" real con `background: rgba(20, 20, 28, 0.85)` y un desenfoque de fondo `backdrop-filter: blur(16px)`, bordes semitransparentes sutiles y sombras suavizadas. En la lista de outputs, se incorporaron círculos de color luminiscentes (`box-shadow` reactiva sobre la variable de color CSS del output).

### Swap de Contenido entre Outputs (Intercambio sin interrupción)

*   **Requerimiento**: Botón en la esquina superior derecha de cada preview de output (solo en vista múltiple, no en stage outputs ni en fullscreen). Al hacer clic en uno entra en modo "selección" (botón pulsa en cyan); al hacer clic en otro, todos sus contenidos se intercambian sin pausar video/timer.
*   **Solución**:
    - Se añadió `swapSourceId: string | null` y `handleSwapClick(outputId)` en `MultiOutputs.svelte`.
    - El swap usa `outputs.update()` directo haciendo un deep `clone()` del `out` de cada output y cruzándolos. **No se llama a `setOutput()`** para evitar efectos secundarios.
    - **Fix de reinicio de video**: Antes del swap se lee el tiempo actual de cada output desde `get(videosTime)[outputId]` y se inyecta como `startAt` en el `background` clonado. El `startAt` fluye por `BackgroundMedia.svelte` → `Player.svelte` / `Video.svelte` → se aplica como `video.currentTime` o parámetro de seek en YouTube, logrando que el video retome desde donde estaba.
    - Automáticamente el subscriber en `listeners.ts` detecta el cambio del store y propaga `send(OUTPUT, ["OUTPUTS"], data)` a las ventanas físicas.
    - Estilos: botón glassmorphism invisible por defecto, visible al hover. Estado `.swap-active` → glow cyan pulsante. Estado `.swap-pending` (el otro output) → glow amber.
*   **Archivo modificado**: `src/frontend/components/output/preview/MultiOutputs.svelte`


