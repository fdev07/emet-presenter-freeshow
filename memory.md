# Memoria de Desarrollo - FreeShow

Este archivo sirve como memoria principal para registrar aprendizajes, decisiones de diseño, evitar repetición de errores y mantener el contexto de los cambios realizados en el proyecto.

## Historial de Errores y Soluciones

### Canva Embed 403 Forbidden (Acceso denegado al presentar en vivo)

*   **Problema**: Al presionar el botón "Present live" dentro del panel Canva, la ventana física y de preview del Output mostraba un error "Forbidden (403)" de Canva y no permitía ver la presentación. Sin embargo, al abrir la URL del diseño en el navegador principal, la página cargaba correctamente después de redireccionarse.
*   **Causa**: FreeShow construía el embed a partir del ID corto del diseño (ej. `DAHMOHLFCL8`) usando la estructura `https://www.canva.com/design/${designId}/view?embed`. Canva bloquea la inserción pública en iframes si se solicita a través del enlace corto sin contar con cookies de sesión de un usuario autenticado. Para embeddings públicos en webs, Canva requiere el token de vista pública o "slug" (ej. `CHpeXCvqjG2nfRGl5OkY1g`) en el path de la URL para autorizar el acceso al recurso.
*   **Solución**:
    1. Modificar el tipo `OutBackground` en [Show.ts](src/types/Show.ts) para agregar el parámetro opcional `slug?: string`.
    2. En [Canva.svelte](src/frontend/components/drawer/media/Canva.svelte), actualizar `getContentCategory` para que extraiga el slug público de la URL original del diseño (`item.url`) mediante la expresión regular `/\/design\/([^/]+)\/([^/]+)\/view/`, y lo incorpore al `key` de la categoría de Svelte (ej. `presentation:designId:slug`).
    3. En [Canva.svelte](src/frontend/components/drawer/media/Canva.svelte), adaptar `getPresentationData` para decodificar esta llave compuesta y poblar tanto `designId` como `slug` en la información de la presentación seleccionada.
    4. En [CanvaInfo.svelte](src/frontend/components/drawer/info/CanvaInfo.svelte), propagar el `slug` dentro del objeto enviado a `setOutput("background")` en `presentLive()`, y corregir la visualización del URL en los metadatos para reflejar el URL slugificado que funciona.
    5. En [CanvaEmbed.svelte](src/frontend/components/output/layers/CanvaEmbed.svelte), recibir `data.slug` y generar condicionalmente la URL del `<webview>` usando la estructura con slug `https://www.canva.com/design/${designId}/${slug}/view?embed` si está disponible, resolviendo por completo el bloqueo de acceso.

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
       - Modificamos [Preview.svelte](src/frontend/components/output/preview/Preview.svelte) para detectar si hay más de una salida activa reproduciendo un background (`allOutputsWithBackground.length > 1`).
       - En ese caso, realizamos un bucle `{#each}` que renderiza un panel de `<MediaControls>` por cada salida con background activo.
       - Diseñamos cada panel dentro de una tarjeta `.media-controls-card` con bordes laterales y puntos de color reactivos correspondientes a la salida física (`$outputs[outId]?.color`), permitiendo identificar visualmente a qué pantalla pertenece cada barra de controles.
    2. **Aislamiento de Señales en MediaControls.svelte**:
       - Modificamos [MediaControls.svelte](src/frontend/components/output/tools/MediaControls.svelte) para cambiar `activeOutputIds` de ser una lista reactiva global a ser un arreglo con el id de salida propio: `$: activeOutputIds = [outputId]`.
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


### Bug: Texto del Himnario no se enviaba a la pantalla de salida (Output)

*   **Problema**: Al hacer clic en el texto de un himno desde la pestaña "Hymnal", el texto no se mostraba en la pantalla de salida. Sin embargo, usando la pestaña "Scripture" (Biblia), hacer clic en un versículo sí mostraba el texto en pantalla.
*   **Causa**: 
    1. En `Hymnal.svelte`, la función `sendSlide` inicializaba la variable `tempItems` como un arreglo vacío (`const tempItems: any[] = []`) esperando que la función `setTemplateStyle` rellenara el template dinámicamente.
    2. Sin embargo, `setTemplateStyle` requiere que los `items` iniciales ya contengan las cajas de texto base del template para poder fusionarlos. Si recibe un arreglo vacío y detecta variables dinámicas (como `{scripture_text}`), deduce que no hay bloques de texto disponibles en el "slide" y elimina los bloques de texto del template (`sortedTemplateItems.text.slice(0, slideTextboxes)` donde `slideTextboxes` resultaba en 0).
    3. En `scripture.ts`, este problema no ocurría porque en lugar de enviar un arreglo vacío, generaba e instanciaba previamente el template usando `_template.createSlides(slidesCount, onlyOne)` y pasaba la primera diapositiva con todos sus items de texto ya formados a `tempItems`.
*   **Solución**:
    1. Exportamos la función `getScriptureTemplateId` desde `scripture.ts` para poder obtener el ID de la plantilla de escritura/himnario actual desde `Hymnal.svelte`.
    2. Actualizamos `sendSlide` en `Hymnal.svelte` para instanciar la clase `TemplateHelper` con el ID del template y generar una diapositiva temporal llamando a `_template.createSlides(1, true)`.
    3. Pasamos `slides[0]` a `tempItems`, logrando que la llamada posterior a `setOutput` cuente con la estructura de texto necesaria para que `setTemplateStyle` fusione correctamente la plantilla y reemplace los valores dinámicos.

### Bug: Los Himnos no cargaban (Loader infinito en la pestaña Hymnal) y falta de persistencia en Himnarios

*   **Problema**: Al abrir la pestaña "Hymnal", la lista de himnos se quedaba cargando indefinidamente con un spinner rosa en la columna central. Además, los himnarios importados por el usuario no persistían al reiniciar la aplicación.
*   **Causa**:
    1. **Bloqueo de archivos por Sandbox/TCC en macOS**: La base de datos por defecto (`hymns_db.json`) estaba ubicada en una ruta externa (`hymns_db.json`). En macOS, Electron a menudo tiene bloqueada la lectura de archivos en directorios de usuario externos que no han sido explícitamente autorizados mediante cuadros de diálogo, por lo que `fs.readFileSync` fallaba silenciosamente devolviendo `""`.
    2. **Manejo de errores silenciosos en IPC**: `readFile` en el Main Process captura cualquier error de lectura en un try/catch y devuelve `""`. El Renderer Process recibe `""`, evalúa `if (!fileData?.content)` y retorna `null` sin actualizar `$hymnalsCache["himnario_adventista"]`. Al quedarse como `undefined`, el componente `Hymnal.svelte` se quedaba en estado `null` mostrando el Loader permanentemente.
    3. **Falta de resguardo contra no-arrays**: Si `$hymnalsCache[activeHymnalId]` no era un array, `filteredHymns` fallaba al llamar a `.filter()`, arrojando una excepción TypeError uncaught que rompía el ciclo de renderizado reactivo de Svelte y congelaba la interfaz.
    4. **Falta de persistencia**: El store `hymnals` no estaba declarado en la lista de persistencia de `src/frontend/utils/save.ts` (`saveList` / `getSyncedSettings`), por lo que cualquier himnario importado se borraba al reiniciar.
*   **Solución**:
    1. **Copia a carpeta segura de documentos**: Copiamos el archivo `hymns_db.json` al directorio interno de importaciones de FreeShow: `~/Documents/FreeShow/Imports/hymns_db.json`, el cual tiene permisos totales de lectura/escritura asegurados.
    2. **Actualización de ruta por defecto**: Modificamos `DEFAULT_HYMNAL_PATH` en `hymnal.ts` para que apunte a la nueva ruta en la carpeta de documentos de la aplicación.
    3. **Resguardo de reactividad**: Modificamos `Hymnal.svelte` usando `Array.isArray(rawHymns)` para proteger la evaluación reactiva de `filteredHymns` de excepciones de tipo.
    4. **Habilitación de persistencia**: Añadimos el tipo `"hymnals"` a `SaveListSyncedSettings` in `src/types/Save.ts` y registramos el store `hymnals` en `saveList` y `getSyncedSettings` en `src/frontend/utils/save.ts` para asegurar que los himnarios importados persistan.

### Bug / Feature: Sonido de Himnos se quedaba reproduciéndose tras limpiar el slide ("Clear") y fallos de emparejamiento de caracteres especiales en macOS

*   **Problema**: Al proyectar un himno, si se tenía activo el audio del himno, la canción MP3 correspondiente empezaba a reproducirse. Sin embargo:
    1. Si el usuario quitaba la proyección de la pantalla ("Clear" o proyectando otra cosa), el audio seguía reproduciéndose de fondo indefinidamente.
    2. Si el usuario cambiaba de pestaña en el panel inferior (ej: a Scripture), los manejadores de ciclo de vida de Svelte (`onDestroy`) no capturaban la acción de limpiar posterior porque el componente ya no estaba montado en la UI, dejando el video/audio sin detener.
    3. Los nombres de los archivos MP3 en macOS contienen caracteres extraños debido a la codificación (ej. `Seคor`, `esp¡ritu`), lo que causaba que comparaciones de cadenas exactas para el nombre del himno fallaran al emparejarse con el título del JSON.
*   **Causa**:
    1. No había una conexión directa entre el limpiador de diapositiva (que quita el slide de la proyección) y el audio del himnario cuando se desmontaba el panel de control.
    2. Las dependencias reactivas locales dentro de un componente de Svelte solo se ejecutan mientras el componente está en el DOM.
    3. La codificación no estandarizada de nombres de archivos en la carpeta local de audios rompe las búsquedas por título.
*   **Solución**:
    1. **Búsqueda por Prefijo Numérico de 3 Dígitos**: En `hymnal.ts`, implementamos `getHymnMp3Path(hymnNumber)` que lista los archivos de la carpeta mediante `requestMain(Main.READ_FOLDER)` una sola vez (cajeándola en una variable local en memoria `hymnsAudioFilesCache`) y busca el archivo MP3 que empiece exactamente con el número de 3 dígitos del himno (ej: `"001"`, `"010"`), evitando depender del texto corrupto restante del nombre de archivo.
    2. **Cleanup Reactivo mediante Suscripción Global de Store**: En lugar de depender de manejadores de eventos o reactividad local de Svelte (que mueren al cambiar de pestaña en el Drawer), nos suscribimos globalmente al store `outputs` dentro del módulo controlador `hymnal.ts` (`outputs.subscribe(...)`). Cada vez que la salida se actualiza, verificamos si hay algún slide de tipo himno proyectado en pantalla.
       - *Bug detectado:* Al cambiar de estrofa, el audio se reiniciaba desde el principio. Esto ocurría porque la validación original `categoryId.includes("hymn")` daba un falso negativo, ya que el ID del himnario por defecto es `"himnario_adventista"` (con `i` de español) y no contiene `"hymn"` (con `y` de inglés). Como el detector de salidas creía que la proyección ya no era de un himno, invocaba a `stopHymnAudio()`, y luego `playHymnal()` volvía a encender la música.
       - *Solución:* Modificamos la validación en `hymnal.ts` y en `Hymnal.svelte` para verificar si `categoryId` es una clave existente en el store `hymnals`, o si contiene `"hymn"` o `"himn"`. Esto hace que el estado de proyección se reconozca correctamente como activo al cambiar de estrofa, impidiendo que el audio se detenga e inicie de nuevo.
    3. **Botón de Silenciado Interactivo y Persistente**: Agregamos un botón en `Hymnal.svelte` al lado de la barra de búsqueda para alternar la reproducción de música. Este botón se conecta a `scriptureSettings.hymnalPlayAudio`, lo que asegura que la preferencia (Muted/Unmuted) se almacene en la base de datos de configuraciones locales y persista al reiniciar.

### Error de Compilación en Electron por Falta de Propiedades en defaultSyncedSettings (TS2741)

*   **Problema**: Al correr `npm start` o transpilar electron con `tsc`, fallaba con el error `TS2741: Property 'hymnals' is missing in type ... but required in type ...` en `src/electron/data/defaults.ts`.
*   **Causa**: Previamente se había añadido el tipo `"hymnals"` como requerido a la firma `SaveListSyncedSettings` en `Save.ts` para posibilitar la persistencia de los himnarios, pero no se había registrado su valor inicial por defecto en el objeto `defaultSyncedSettings`.
*   **Solución**: Se inicializó `hymnals: {}` dentro del objeto `defaultSyncedSettings` en `src/electron/data/defaults.ts`, satisfaciendo la firma del tipo y resolviendo por completo el error del compilador.

### Bug: La música del himno se reiniciaba al cambiar de estrofa o diapositiva

*   **Problema**: Al proyectar un himno con el audio habilitado, si el usuario navegaba a la siguiente estrofa o usaba las flechas del teclado, la música del himno se detenía y volvía a empezar desde el principio.
*   **Causa**:
    1. **Identificación errónea de la categoría (categoryId)**: En `playHymnal()`, el slide temporal se creaba asignándole como `categoryId` la expresión `get(drawerTabsData).scripture?.activeSubTab || get(drawerTabsData).hymnal?.activeSubTab || ""`. Si el usuario había abierto previamente la pestaña "Scripture", `scripture?.activeSubTab` estaba establecido con el ID de la traducción bíblica (ej. `"RVR1960"`), por lo que se usaba ese valor en lugar del ID del himnario (`"himnario_adventista"`).
    2. **Falso negativo en la detección de salida**: El suscriptor global `outputs.subscribe` evalúa si el output proyectado corresponde a un himnario verificando si `catId` es una clave del store `hymnals` o si contiene `"hymn"` o `"himn"`. Como `categoryId` se establecía en `"RVR1960"`, la validación de pertenencia al himnario fallaba (`isActive` resultaba en `false`).
    3. **Ciclo de Stop e Inicio**: Al evaluarse `isActive` como `false`, el suscriptor llamaba a `stopHymnAudio()`, lo que detenía la reproducción actual y reiniciaba la variable en caché `lastPlayedAudioPath` a `null`. Seguidamente, `playHymnal()` continuaba su ejecución, detectaba que `lastPlayedAudioPath` era `null` (por ende, diferente de la ruta MP3 del himno), y llamaba nuevamente a `AudioPlayer.start()`, provocando que el audio se reiniciara.
    4. **Doble procesamiento por Arrow Keys**: El manejador de teclado `keydown` de `Hymnal.svelte` interceptaba las teclas de dirección pero no invocaba `e.stopImmediatePropagation()`. Esto hacía que los eventos de teclado se propagaran al manejador global de atajos en `shortcuts.ts` (`OutputHelper.advanceOutputs`), desencadenando lógica de avance redundante.
*   **Solución**:
    1. **Asignación directa de `categoryId`**: Corregimos `playHymnal` en `hymnal.ts` para que defina `categoryId = hymnalId` de forma directa, garantizando que el ID de la categoría del slide sea exactamente el ID del himnario activo (ej: `"himnario_adventista"`).
    2. **Evitar doble manejo de teclas**: Añadimos `e.stopImmediatePropagation()` a los manejadores de `keydown` de `Hymnal.svelte` para evitar que el manejador global de visualización procese de forma paralela los eventos de navegación de estrofas.

### Selector de Audio Trimodal y Panel de Fondos Personalizados para Himnario

*   **Problema / Requerimiento**:
    1. Reemplazar la opción binaria de reproducir/silenciar música por un selector trimodal: "Solo Letra" (sin música), "Pista" (instrumental) y "Cantado" (con voz).
    2. Agregar una tercera columna ("Fondos") en la sección del Himnario para gestionar fondos personalizados (imágenes o videos) asociados con la proyección del himno, permitiendo arrastrar y soltar archivos locales, eliminarlos o seleccionar uno para sobrescribir el fondo por defecto del template.
*   **Solución**:
    1. **Estructura de Carpetas de Audio Separadas**:
       - Definimos `HYMNS_AUDIO_DIR` para la música cantada con voz (`/himnos`) y `HYMNS_TRACKS_DIR` para las pistas instrumentales (`/pistas`).
       - En `hymnal.ts`, adaptamos `getHymnMp3Path(hymnNumber, isTrack)` para listar y buscar los archivos MP3 en la carpeta correspondiente según el modo seleccionado.
    2. **Persistencia y UI Trimodal**:
       - En `stores.ts` y `defaults.ts`, creamos `hymnalAudioMode` con valor inicial `"vocals"`.
       - En `Hymnal.svelte`, colocamos un elemento `<select>` interactivo al lado del buscador para alternar entre `"lyrics"`, `"track"` y `"vocals"`, disparando `playHymnal()` de forma reactiva si el himno está en proyección.
    3. **Columna "Fondos"**:
       - Añadimos la columna en `Hymnal.svelte` con gestores de eventos `dragover`, `dragleave` y `drop`.
       - Importamos `isMediaExtension` y `getExtension` desde `helpers/media` para validar que solo se agreguen imágenes o videos válidos al store persistente `hymnalBackgrounds` en `scriptureSettings`.
       - Implementamos el método `selectBackground(path)` que actualiza `hymnalSelectedBackground` en `scriptureSettings` para que se guarde de manera persistente.
       - En `hymnal.ts` (`playHymnal`), si hay un fondo personalizado seleccionado, sobrescribimos `templateBackground` y derivamos su estilo/tipo (imagen o video).
       - **Robustez**: Si el archivo de fondo de video es externo y no está registrado en los directorios de medios de la app, `getMediaLayerType` devolvía `""`, lo que activaba el audio nativo del video de fondo de forma indeseada. Lo solucionamos forzando a que `videoType` tenga `"background"` como valor por defecto (`getMediaLayerType(...) || "background"`), asegurando que el video de fondo se reproduzca silenciado y en bucle continuo (`muted = true`, `loop = true`).

### Corrección de Importación de Fondos, Selección de Plantilla y Compatibilidad con Plantillas Genéricas

*   **Problemas Reportados**:
    1. **Importación fallida**: Arrastrar o importar archivos a la sección de fondos no agregaba nada a la lista.
    2. **Plantilla estática**: Al seleccionar otra plantilla en la barra lateral del himnario, se aplicaba visualmente, pero la interfaz seguía mostrando "Default" y el preview no se actualizaba reactivamente.
    3. **Restricción de plantilla**: El himnario solo funcionaba con plantillas que tuviesen la estructura de escritura (`{scripture_text}`), quedando en blanco con plantillas generales como "Default", "Trendy", "Bullets", etc.
*   **Causas**:
    1. En Chromium/Electron, debido a restricciones de seguridad del navegador, la propiedad `file.path` de un objeto `File` no siempre está accesible directamente en el frontend, resultando en `undefined`.
    2. En `HymnalInfo.svelte`, el store reactivo `templateId` estaba ligado a `$activeShow.template` y `$templates["hymnal"]?.id`, en lugar del store global de la pestaña del himnario `$scriptureSettings.template`. Al cambiar la plantilla, el valor se actualizaba en la configuración pero la interfaz de información no reaccionaba al cambio.
    3. El motor de reemplazo de variables `replaceScriptureValues` busca estrictamente la clave `{scripture_text}` para inyectar la letra. Las plantillas genéricas no la contienen por defecto, por lo que el motor de fusión no encontraba destino para el texto.
*   **Soluciones**:
    1. **Ruta absoluta por API**: Reemplazamos `(file as any).path` por `file.path || window.api.showFilePath(file)` en los callbacks de drop e input en `Hymnal.svelte`. Esto recurre de forma segura a la API nativa de Electron expuesta en `window.api` para obtener la ruta del archivo.
    2. **Reactividad de plantilla**: Actualizamos `HymnalInfo.svelte` para resolver `templateId` ligándolo directamente al store de configuración del Drawer: `templateId = styleScriptureTemplate || $scriptureSettings.template || "scripture"`, sincronizando instantáneamente el nombre y los controles de edición.
    3. **Adaptación de Plantillas Genéricas**: Implementamos un analizador en `hymnal.ts` (`playHymnal`) que comprueba si los elementos generados de la plantilla contienen alguna variable `{scripture`. Si no es así, identifica las cajas de texto de la plantilla (por coincidencia de palabras clave o distribución por tamaño) y les inyecta temporalmente `{scripture_text}` (para la letra) y `{scripture_reference}` (para el título/referencia), permitiendo que el himnario funcione de manera óptima con absolutamente cualquier plantilla del sistema.

### Arrastre de Biblioteca, Navegación de Estrofas y Botón de Reinicio en el Himnario

*   **Problemas / Requerimientos**:
    1. **Arrastre de Biblioteca**: El usuario quería poder arrastrar elementos multimedia locales o del proyecto (Shows/Media) directamente desde el panel izquierdo del proyecto o desde la pestaña Media y soltarlos en la columna "Fondos" del Himnario.
    2. **Ubicación de Botones**: Reubicar los botones de navegación de estrofas (Anterior, Siguiente) y el botón de reproducir/actualizar a la base de la columna central de estrofas del Himnario.
    3. **Botón de Reinicio**: Hacer que el botón de actualización/reinicio en la interfaz vuelva a reproducir el audio del himno desde el principio (0:00) y refresque la proyección.
*   **Causas y Soluciones**:
    1. **Arrastre de Biblioteca Interna**:
       - En `Hymnal.svelte`, importamos el store `selected` de Svelte.
       - Modificamos `handleBgDrop(e)` para detectar si el origen es un arrastre interno consultando `$selected.id`.
       - Si es `"media"`, extraemos la propiedad `file.path` de cada elemento de `$selected.data`.
       - Si es `"show"`, comprobamos si `showItem.type === "image" || showItem.type === "video"` o si la extensión del archivo es multimedia (`isMediaExtension(getExtension(showItem.id))`), y agregamos la ruta física `showItem.id` a la lista de fondos.
       - En ambos casos, realizamos un casteo a `(file as any).path` para evitar errores de compilación de TypeScript en Svelte.
    2. **Reubicación de Navegación**:
       - Eliminamos el componente global `<FloatingInputs>` de `Hymnal.svelte`.
       - Creamos un footer dedicado `.verses-footer` dentro de la columna central de estrofas (`.col.verses`) debajo de `.list-container`.
       - Colocamos los botones de Anterior, Play/Refresh y Siguiente en este footer y les dimos estilos integrados con el tema oscuro de la aplicación.
    3. **Reinicio de Audio**:
       - Modificamos `playHymnal(forceRestart)` en `hymnal.ts` para aceptar el parámetro `forceRestart`.
       - Si `forceRestart` es verdadero, la función detiene el audio actual llamando a `stopHymnAudio()` (lo que limpia el estado y la caché) y vuelve a iniciar la reproducción de la pista instrumental o cantada de manera limpia con `AudioPlayer.start()`.
       - Enlazamos el botón de reinicio/play en la columna de estrofas para pasar `isActiveInOutput` como argumento: si el himno ya se está proyectando en las salidas, al hacer clic en el botón se envía `playHymnal(true)`, forzando el reinicio del audio y la actualización del slide.

### Bug: Plantillas de Título y Letra no coincidían entre Vista Previa y Proyección Física

*   **Problema**: Al configurar plantillas distintas para "Plantilla Título" y "Plantilla Letra" en el Himnario, la previsualización (drawer Info) no reflejaba las diferencias y siempre mostraba un diseño de caja de texto genérico e idéntico para todas las estrofas. Asimismo, al proyectar, la salida física utilizaba una plantilla predeterminada del sistema o la del estilo global de escrituras, discrepando tanto del preview como de la selección del usuario.
*   **Causa**:
    1. **Previsualización Estática**: El componente `HymnalInfo.svelte` creaba un arreglo simple de diapositivas que contenía un ítem de texto plano `[{ type: "text", text: "..." }]` en lugar de estructurar y mezclar la diapositiva usando `TemplateHelper` y `setTemplateStyle`. Esto evitaba la resolución de las cajas de texto de la plantilla seleccionada (Título/Letra), las posiciones del layout y la inyección de las variables dinámicas de referencia y letra.
    2. **Omisión de templateId en getStyleTemplate**: Al procesar la diapositiva en `Output.svelte` (salida real) mediante `setTemplateStyle`, la función interna `getStyleTemplate` ignoraba el ID específico de la plantilla (`outSlide.templateId`) enviado por la proyección del himnario, resolviendo la plantilla únicamente a partir de la configuración global de escrituras o del estilo de salida.
    3. **Desalineación del Fallback**: La lógica de fallback ante la presencia de un estilo de salida con plantilla personalizada difería entre `playHymnal` y `HymnalInfo.svelte`, provocando discrepancias adicionales de resolución bajo ciertas configuraciones de estilos.
*   **Solución**:
    1. **Priorización en getStyleTemplate**: Modificamos `getStyleTemplate` en `output.ts` para evaluar y priorizar `outSlide?.templateId` antes de buscar plantillas globales o por estilo.
    2. **Reestructuración de Vista Previa**: Actualizamos `HymnalInfo.svelte` para importar `TemplateHelper` y `setTemplateStyle`. Implementamos la construcción dinámica de `currentOutputSlides` replicando exactamente el comportamiento de proyección: instanciar `TemplateHelper` con el `templateId` resuelto, adaptar la plantilla si es genérica, declarar los valores dinámicos (`scripture_text`, `scripture_reference`, etc.), y mezclar la diapositiva con `setTemplateStyle` usando los estilos activos.
    3. **Sincronización de Fallback**: Alineamos la lógica de fallback de plantillas de `HymnalInfo.svelte` con `playHymnal` (`defaultTemplateId = styleScriptureTemplate || $scriptureSettings.template || "scripture"`) para asegurar una correspondencia del 100% entre ambas pantallas en cualquier escenario.
    4. **Limpieza de Tipos e Importaciones**: Removimos importaciones y variables no usadas del script de `HymnalInfo.svelte` y agregamos un casting `as any` en la llamada a `addProjectItem` para solucionar advertencias del compilador TypeScript.
*   **Archivos modificados**:
    *   [output.ts](src/frontend/components/helpers/output.ts)
    *   [HymnalInfo.svelte](src/frontend/components/drawer/info/HymnalInfo.svelte)

### Pérdida de Himnarios Importados al Reiniciar y Apertura Automática de DevTools

*   **Problema**: 
    1. Al cerrar y volver a abrir la aplicación, todos los himnarios importados por el usuario (archivos JSON), las tarjetas correspondientes y la asociación de fondos multimedia personalizados se perdían por completo, obligando al usuario a realizar todo el proceso de importación y configuración nuevamente.
    2. Al iniciar la aplicación, tanto en desarrollo (`npm start`) como en los empaquetados de producción (`.dmg`), se abrían automáticamente consolas de desarrollo (DevTools) de Chromium por separado para la pantalla de control principal y para cada una de las pantallas de salida física de proyección.
*   **Causa**:
    1. **Falta de Persistencia**: Aunque el store `hymnals` estaba correctamente tipado para persistirse y se guardaba con éxito en `settings_synced.json` al cerrarse la aplicación, la clave `hymnals` no estaba registrada en el objeto `updateList` en `src/frontend/utils/updateSettings.ts`. Por ello, durante la inicialización de la app, el frontend ignoraba la información del himnario recibida de la base de datos sincronizada y sobreescribía el store con un objeto vacío (`{}`). Al perderse el store, se rompían los enlaces del himnario y sus fondos asociados.
    2. **Apertura de Consolas**: En `src/electron/index.ts`, la variable `OUTPUT_CONSOLE` estaba hardcodeada en `true`, lo que forzaba a que `OutputLifecycle.ts` abriera las DevTools de cada pantalla física de salida. Adicionalmente, en `loadWindowContent`, se llamaba a `openDevTools(window)` de forma fija para la ventana principal en el entorno de desarrollo.
*   **Solución**:
    1. **Persistencia**: Añadimos el manejador `hymnals: (v: any) => hymnals.set(v || {})` al objeto `updateList` en `src/frontend/utils/updateSettings.ts` e importamos el store `hymnals` desde `../stores` en dicho archivo para evitar un error de referencia en runtime (`ReferenceError: hymnals is not defined`) que impedía el envío de la señal `"LOADED"` al proceso principal de Electron y dejaba la ventana congelada. Esto asegura que los himnarios importados con sus IDs y paths se carguen correctamente del archivo de sincronización al iniciar, manteniendo los datos, tarjetas de show y fondos configurados.
    2. **Desactivación de DevTools**: 
       - Cambiamos `OUTPUT_CONSOLE` a `false` en `src/electron/index.ts` para evitar que las consolas de salida se abran automáticamente.
       - Comentamos la llamada a `openDevTools(window)` en `loadWindowContent` dentro de `src/electron/index.ts` para que la ventana principal de control no abra las DevTools automáticamente.
*   **Archivos modificados**:
    *   [index.ts](src/electron/index.ts)
    *   [updateSettings.ts](src/frontend/utils/updateSettings.ts)

### Error de Referencia en el Panel de Funciones (FunctionsInfo)

*   **Problema**: Durante el desarrollo, al iniciar la aplicación, la carga del frontend podía tardar mucho tiempo o mostrarse con pantallas/funcionalidades bloqueadas.
*   **Causa**: El componente `FunctionsInfo.svelte` hacía uso reactivo de los stores globales `$drawerTabsData` y `$actionHistory`. Sin embargo, no importaba estos stores desde `src/frontend/stores.ts`. Esto causaba una excepción `ReferenceError: drawerTabsData is not defined` en el navegador del frontend al intentar evaluar la vista previa del drawer de funciones, interrumpiendo el flujo de renderizado de la UI.
*   **Solución**: Añadimos la importación de `drawerTabsData` y `actionHistory` en [FunctionsInfo.svelte](src/frontend/components/drawer/info/FunctionsInfo.svelte).
*   **Archivos modificados**:
    *   [FunctionsInfo.svelte](src/frontend/components/drawer/info/FunctionsInfo.svelte)

### WebShow: Página web se ve recortada en el preview y output pixelado

*   **Problemas**:
    1. Al mostrar una página web en el panel Web (Media → Web), el preview central y la salida física solo renderizaban una franja superior del sitio, dejando el resto del área en negro, incluso configurando el formato en 1920 × 1080 (Full HD) o cualquier otra resolución.
    2. Aun forzando 4K, la imagen proyectada en el output se veía pixelada y de baja resolución.
*   **Causas**:
    1. **Webview en franja**: El `<webview>` de Electron ignora tamaños en píxeles, porcentajes y atributos cuando se encuentra dentro de un contenedor con `transform: scale()` y un flex container, quedándose con un viewport interno diminuto. Adicionalmente, intentar usar la propiedad CSS `zoom` (en lugar de `transform: scale`) escala el layout del webview, lo que reduce su resolución interna y provoca pixelación.
    2. **Output pixelado**: En `responsesMain.ts`, la captura del webContents se codificaba con `image.toJPEG(30)`, una calidad demasiado baja que generaba artefactos muy visibles al mostrarse en pantalla grande (especialmente a 4K).
*   **Solución**:
    1. Se consolidó el forzado de tamaño en una función `forceWebviewSize()` que aplica el tamaño en **tres lugares** simultáneamente: atributos (`setAttribute`), propiedades del elemento (`webview.width = ...`) y estilo inline (`setProperty(..., 'important')`). Electron puede tomar cualquiera de los tres como fuente de verdad según la versión/contexto.
    2. Se invoca `forceWebviewSize()` en cuatro puntos: al montar el listener, en `did-attach-webview`, en `dom-ready`, en un `requestAnimationFrame` posterior y en un `setTimeout` de 500 ms (fallback para guests lentos).
    3. Se añadieron `setZoomFactor(1)` y `setZoomLevel(0)` en cada invocación para descartar zooms heredados que reduzcan el viewport efectivo.
    4. **Regla Estricta (Anti-Regresión):** Se debe usar EXCLUSIVAMENTE `transform: scale(...)` junto con `transform-origin: center` en el contenedor `.canvas`. Bajo NINGUNA circunstancia se debe volver a usar la propiedad CSS `zoom: {...}`, ya que esto rompe inmediatamente el viewport interno de Electron y causa el bug de la franja recortada.
    5. Se sigue inyectando CSS al guest (`html,body{width:100%!important;height:100%!important;...}`) en `dom-ready` para que la página llene el viewport.
    6. Se subió la calidad JPEG del capture de 30 a 85 en [responsesMain.ts](src/electron/IPC/responsesMain.ts), eliminando los artefactos de compresión en el output (incluso a 4K).
*   **Archivos modificados**:
    *   [WebShow.svelte](src/frontend/components/show/media/WebShow.svelte)
    *   [responsesMain.ts](src/electron/IPC/responsesMain.ts)

### Diagnóstico de comando 'opencode' no encontrado en Terminal

*   **Problema**: El usuario instaló OpenCode pero el comando `opencode` no se reconocía en la terminal.
*   **Causa**: Se instaló `opencode-desktop` (la versión Cask/GUI de Homebrew), que coloca la aplicación gráfica `/Applications/OpenCode.app` pero no registra ningún binario `opencode` en el `PATH` de la terminal. La versión de consola `opencode` no estaba instalada.
*   **Solución**: El usuario aclaró que su intención era utilizar la versión de escritorio (`opencode-desktop` / `/Applications/OpenCode.app`) y no la versión de consola CLI. Por ende, la aplicación debe ser abierta gráficamente (ej. usando `open -a OpenCode` en terminal o desde Launchpad).

### Mensajes en el Timer (26-oct-2026)

*   **Requerimiento**: Escribir mensajes desde el panel de Timers (ej. «Ve concluyendo») y que se vean junto al timer en el output.
*   **Solución**:
    1. Store global `timerMessage` (`{ text, id }`) en `stores.ts`. No se guarda en disco: al reiniciar la app el mensaje queda vacío.
    2. Se sincroniza a las ventanas de salida igual que los timers: `listeners.ts` envía `TIMER_MESSAGE` (y lo incluye en `initalOutputData` para outputs que se abren después), y `receivers.ts` lo recibe.
    3. `Timers.svelte` tiene una barra «Mensaje»:
       - campo de texto (Enter envía, Esc borra el borrador);
       - botón Enviar;
       - indicador del mensaje en pantalla y botón Quitar;
       - recientes en `localStorage.timerMessageRecents` vía `<datalist>`.
       El `on:keydown` hace `stopPropagation` para que escribir no dispare atajos globales.
    4. Plantillas: nuevo token `{{message}}`, `timer.values.message` en JS y `data-message="on|off"` en `.template-root` (CustomTimerTemplate). También está en `NATIVE_TEMPLATE_TOKENS`, con valor de muestra «Ve concluyendo» en la vista previa de timer.
    5. Si la plantilla NO usa el mensaje (no contiene `{{message}}`, `values.message` ni `data-message`), `Timer.svelte` dibuja una franja automática abajo:
       - borde del color de estado del timer;
       - fuente `clamp(14px, 7.5cqh, 96px)`;
       - entra con animación (`{#key id}`), así que reenviar el mismo texto la vuelve a animar.
       Solo sale en los quick timers (items con `timer.presentationDuration`), nunca en la lista del drawer ni en timers dentro de shows.

### Corrección 27-oct-2026: el mensaje no llegaba a la salida real
`OutputSend.sendToOutputWindow` descarta todo mensaje cuyo `data.id` no coincida con el id de la salida. El store `timerMessage` usaba `id` (Date.now()), así que nunca llegaba a las ventanas de salida; en el preview sí se veía porque vive en la ventana principal. Se renombró a `stamp`. Regla: ningún dato que se mande por `send(OUTPUT, ...)` debe traer un campo `id` salvo que sea el id de una salida.
