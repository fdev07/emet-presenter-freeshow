# Detalles Técnicos - FreeShow

## Tecnologías y Librerías Utilizadas
- **Framework Frontend**: Svelte (gestionado con TypeScript).
- **Entorno de Escritorio**: Electron (interactúa con APIs nativas y gestiona múltiples ventanas de salida).
- **Herramienta de Compilación / Bundler**: Vite (configurado mediante `vite.config.mjs`).
- **Estilos**: Vanilla CSS (definidos dentro de los componentes Svelte y en archivos de estilos generales).
- **Gestión de Estado**: Svelte stores para compartir estado reactivo entre componentes.

## Estructura del Directorio del Proyecto
```
FreeShow/

├── src/                       # Código fuente principal
│   ├── common/                # Código y utilidades compartidas
│   ├── electron/              # Lógica del proceso principal (Main Process) de Electron
│   │   ├── blackmagic/        # Integración con tarjetas de salida Blackmagic DeckLink
│   │   ├── data/              # Exportación de datos y generación de miniaturas
│   │   ├── output/            # Control de ciclo de vida de ventanas de salida físicas
│   │   └── index.ts           # Punto de entrada de Electron
│   ├── frontend/              # Aplicación del proceso de renderizado (Renderer Process)
│   │   ├── IPC/               # Gestión de comunicación IPC con el proceso principal
│   │   ├── components/        # Componentes UI de Svelte
│   │   │   ├── actions/       # Controladores de acciones y shortcuts
│   │   │   ├── helpers/       # Helper-functions para slides, outputs, media, etc.
│   │   │   ├── output/        # Componentes del Output y Preview
│   │   │   │   ├── preview/   # Ventana de previsualización (MultiOutputs, Preview)
│   │   │   │   └── tools/     # Controles multimedia (MediaControls, Audio, etc.)
│   │   │   └── system/        # Componentes generales de sistema (DropArea, etc.)
│   │   ├── stores.ts          # Stores globales de Svelte
│   │   ├── App.svelte         # Componente raíz de Svelte
│   │   └── MainLayout.svelte  # Layout principal del frontend
│   ├── server/                # Lógica del servidor web local para control remoto
│   └── types/                 # Tipos TypeScript comunes para la app
├── package.json               # Configuración de dependencias y scripts de npm
└── vite.config.mjs            # Configuración de Vite
```

## Cambios Técnicos Recientes y Decisiones de Diseño

### Corrección de Reactividad en Control de Videos Locales (`BackgroundMedia.svelte` y `Video.svelte`)
- **Problema de Reactividad**: Svelte 3 no detecta mutaciones directas de propiedades en un objeto (por ejemplo, `videoData.paused = true`). Esto provocaba que los cambios en el estado del reproductor (pausa, reproducción, volumen, mute) no se propagaran al elemento `<video>` nativo ni se enviaran a través de IPC a la ventana principal de control.
- **Enfoque Inmutable**: Se reestructuraron las asignaciones de `videoData` en `BackgroundMedia.svelte` para reasignar el objeto completo utilizando sintaxis de propagación (ej. `videoData = { ...videoData, paused: data.paused }`). Esto fuerza a Svelte 3 a disparar la reactividad y a sincronizar correctamente los estados.
- **Evitar Enlaces Bidireccionales Complejos en Propiedades**: En `Video.svelte`, debido a que Svelte 3 realiza validaciones de igualdad de referencia en los callbacks de enlaces de dos vías (`parentVar !== (parentVar = childVar)`), las mutaciones de propiedades realizadas nativamente por el navegador sobre el elemento de video no desencadenaban la invalidación en el padre, bloqueando las actualizaciones de duración y estado hacia el controlador.
- **Control Nivel Elemento en Video**: Se eliminaron los enlaces `bind:paused` y `bind:duration` en las propiedades del objeto de `Video.svelte`. En su lugar:
  - Se sincronizan los cambios de reproducción desde el padre de forma programática invocando directamente `video.play()` / `video.pause()`.
  - Se capturan las interacciones nativas del navegador a través de escuchas de eventos directos (`on:play`, `on:pause`, `on:loadedmetadata`) para generar reasignaciones de objeto inmutables (`videoData = { ...videoData, paused: ... }`), asegurando la propagación de nuevas referencias y resolviendo los ciclos infinitos o advertencias de dependencias cíclicas en el compilador.
- **Tipado Flexible**: Se declaró `videoData` con tipo `any` en `BackgroundMedia.svelte` para evitar comprobaciones rígidas de TypeScript y facilitar la inicialización dinámica de propiedades como `volume` y `paused` sin requerir interfaces redundantes o complejas.
- **Mecanismo de Fallback ante CORS**: En entornos de producción (con `webSecurity` habilitado), Chromium restringe el acceso por CORS a recursos locales `file://` cargados en el contexto Web Audio (`AudioAnalyser`). Al fallar `AudioAnalyser.attach` silenciosamente, el audio del video local se desvía a la salida de audio nativa de Chromium. La propagación inmutable reactiva asegura que las propiedades nativas `.volume`, `.muted`, `.paused` y `.currentTime` se sincronicen perfectamente, permitiendo que todos los controles funcionen.
- **Liberación Explícita de Recursos de Video en Desmontado**: Al desmontar componentes con `<video>` (como al hacer clic en "Clear" o "Stop Presentation"), Chromium no detiene automáticamente decodificadores ni transmisiones de audio nativas si hay referencias retenidas (por ejemplo, en AudioContext, stores o cierres). Para evitar fugas de reproducción, se modificaron los ciclos de vida `onDestroy` de `Video.svelte` y `MediaItem.svelte` para invocar explícitamente:
  - `video.pause()` para pausar la reproducción de forma inmediata.
  - `video.src = ""` para limpiar la referencia del origen.
  - `video.load()` para forzar la recarga del componente de video vacío en Chromium, liberando la memoria del decodificador de GPU y cortando cualquier reproducción de audio persistente.

### Arrastre de Media a Outputs Específicos y Limpieza Individual por Capa

- **Cambio en MultiOutputs.svelte**:
  - Se expandió `SLIDE_DROP_IDS` para incluir `"media"`, `"player"` y `"show"`.
  - Se modificó `handleDrop(e, outputId)` para resolver los tipos de datos arrastrados:
    - **`media`**: Obtiene la información del archivo desde `$selected.data[0]` y computa el tipo y estilos adecuados (`getMediaType`, `getExtension`, `getMediaStyle`, `getMediaLayerType`). Utiliza `setOutput("background", ..., false, outputId)` para configurar la reproducción específica en ese output. Si es de tipo "foreground", primero se limpia el slide del output con `clearSlideOutput(outputId)`.
    - **`player`**: Obtiene el identificador del video en línea (YouTube/Vimeo) y ejecuta `setOutput("background", ..., false, outputId)`.
    - **`slide`**: Obtiene `showId`, `index` y utiliza `setOutput("slide", ..., false, outputId)` junto con `updateOut(...)` especificando el `outputId`.
    - **`show`**: Resuelve el tipo de elemento arrastrado desde la barra lateral del proyecto (`showItem.type`). Despacha el contenido dirigido al output específico llamando a `setOutput` y/o `updateOut` con `outputId` según corresponda al tipo (ej. `show` para presentaciones, `image`/`video`/`player` para backgrounds/foregrounds multimedia, `pdf`, `overlay`, `audio`, `camera`, `screen`, `ndi`).
- **Cambio en ClearButtons.svelte**:
  - Se crearon sentencias reactivas para filtrar outputs activos por capa: `activeBgOutputs`, `activeSlideOutputs`, `activeOverlayOutputs`, `activeTimerOutputs`.
  - Se envolvieron los botones con clases `.dropdown-container` y eventos de mouse `mouseenter` / `mouseleave`.
  - Se implementaron los menús desplegables `.output-dropdown` con un diseño absolute superpuesto que muestra la lista de salidas activas únicamente si hay más de una salida con contenido activo en esa capa.
  - Para mejorar la ergonomía y evitar cierres prematuros por pérdida de hover, se posicionó el menú hacia abajo (`top: 100%`) y se removió la brecha de separación (`margin-top: 0`), garantizando una transición del cursor fluida y sin interrupciones.
  - Al hacer clic, se invocan funciones específicas para esa salida: `clearBackground(outputId)`, `clearSlideOutput(outputId)`, `clearOverlays(outputId)` y `clearTimers(outputId)`.
- **Cambio en Preview.svelte**:
  - Se configuró `overflow: visible` en la sección contenedora del panel de botones de limpieza para permitir el desborde visual del menú de selección flotante.
  - Se implementó un bucle reactivo `{#each}` sobre `allOutputsWithBackground` para renderizar tarjetas de control individuales (`.media-controls-card`) para cada salida cuando hay más de una salida activa mostrando un background.

- **Cambio en MediaControls.svelte**:
  - Se modificó `activeOutputIds` para limitarlo al `[outputId]` de la instancia en lugar del arreglo de todas las salidas activas (`getActiveOutputs`). Esto aísla el timeline y los comandos de play/pause/mute para que afecten únicamente a esa salida.
  - Se agregaron las clases `.volume-container` y `.volume-slider-wrapper` junto con manejadores de hover (`on:mouseenter`, `on:mouseleave`) para desplegar un control deslizante horizontal de volumen.
  - Se eliminaron las importaciones sin uso (`outputs` y `getActiveOutputs`) para cumplir con las directivas estrictas de TypeScript (`importsNotUsedAsValues`).
  - Se introdujo una función auxiliar tipada `handleVolumeInput(e: Event)` para convertir de manera segura `e.target` a `HTMLInputElement`, evitando errores de compilación y mutando reactivamente `videoData.volume` y `videoData.muted`.
  - Se implementó la función `setHoverVolume(value)` para retrasar el cierre del slider 300ms, proporcionando un buffer temporal ante salidas rápidas del cursor.
  - Se añadió el selector `.volume-slider-wrapper::before` para actuar como un puente de colisión transparente que conecta físicamente el slider con el botón a lo largo de un espacio de 12px.
  - Se aplicaron estilos premium de glassmorphism (`backdrop-filter: blur(12px)`) y controles refinados de thumb en el slider.
- **Cambio en BackgroundMedia.svelte**:
  - Se tipó la variable `videoData` como `any` para eludir la comprobación estricta de propiedades de Svelte/TypeScript y permitir la adición del campo `volume`.
  - Se actualizó la sentencia reactiva y la función `updateValues()` para rastrear cambios en `data.volume` (propagándolo a `videoData.volume`), permitiendo que el elemento de video nativo sincronice dinámicamente su volumen en el reproductor.
- **Cambio en ClearButtons.svelte**:
  - Se agregaron las funciones de retardo `setHoverBg`, `setHoverSlide`, `setHoverOverlay` y `setHoverTimer` (buffer de 300ms) para amortiguar el cierre de las listas de outputs.
  - Se introdujo `.output-dropdown::before` en CSS para tender un puente de hover transparente de 10px de alto, eliminando el "gap de margen vacío" y evitando eventos de `mouseleave` tempranos.
  - Se rediseñó el dropdown y sus botones internos empleando glassmorphism real (`background: rgba(20, 20, 28, 0.85); backdrop-filter: blur(16px); border-radius: 8px`), transiciones hover más suaves y puntos de color reactivos brillantes (`.output-color-dot` con `box-shadow` fluorescente de color).

## Corrección del Cargador de Himnos y Persistencia de Himnarios

- **Ruta Segura para Base de Datos de Himnos**: Se reubicó la base de datos `hymns_db.json` desde una ruta de usuario externa propensa a restricciones de Sandbox/TCC en macOS (`(carpeta externa)`) hacia la carpeta de importaciones del directorio de documentos de la aplicación (`~/Documents/FreeShow/Imports/hymns_db.json`), garantizando acceso directo mediante el API del sistema de archivos nativo de Node.js.
- **Robustez Reactiva en Svelte**: Se implementó una verificación condicional `Array.isArray(rawHymns)` en `Hymnal.svelte` para evitar que fallas en la estructura del JSON lancen un TypeError y rompan la reactividad del componente, asegurando que el estado del Loader y de la lista de himnos se actualice sin congelarse.
- **Persistencia del Store `hymnals`**: Se añadió el tipo `"hymnals"` a `SaveListSyncedSettings` en `src/types/Save.ts` y se registró el store en `getSyncedSettings` y `saveList` dentro de `src/frontend/utils/save.ts` para que cualquier himnario nuevo importado por el usuario persista en el archivo `settings_synced.json` al reiniciar la aplicación.
- **Archivos Modificados**:
  - [hymnal.ts](src/frontend/components/drawer/hymnal/hymnal.ts)
  - [Hymnal.svelte](src/frontend/components/drawer/hymnal/Hymnal.svelte)
  - [Save.ts](src/types/Save.ts)
  - [save.ts](src/frontend/utils/save.ts)

## Reproducción de Audio Reactivo y Mute en el Himnario

- **Persistencia de Configuración**: Se agregó la propiedad `hymnalPlayAudio` en la configuración `scriptureSettings` de `src/frontend/stores.ts` y en `defaultSyncedSettings` de `src/electron/data/defaults.ts` para que se guarde de forma persistente entre reinicios.
- **Búsqueda e Identificación de MP3 Robusta**: Los audios MP3 en la ruta externa (`himnos`) a menudo contienen caracteres con codificaciones raras en macOS (ej: `Seคor`, `esp¡ritu`). Para mitigar esto, implementamos una búsqueda por prefijo: listamos la carpeta una sola vez guardándola en la caché `hymnsAudioFilesCache` y mapeamos el himno comparando si el nombre de archivo empieza con el prefijo numérico de 3 dígitos (ej: `001`).
- **Integración con AudioPlayer**: Cuando `hymnalPlayAudio` es verdadero y se inicia un himno, invocamos a `AudioPlayer.start(mp3Path, { name: hymn.title })`. Si ya estaba reproduciéndose el mismo audio, no lo reiniciamos. Si cambiamos de himno, detenemos el anterior llamando a `AudioPlayer.stop()`.
- **Limpieza en el Ciclo de Vida y Proyección**: Para asegurar que la música no se quede sonando cuando el usuario quita el himno de la pantalla (ya sea haciendo click en "Clear", proyectando otra cosa o cerrando la app), creamos una suscripción global al store `outputs` dentro de `hymnal.ts`. Si detecta que no hay ningún slide temporal con la categoría `hymn` activo en ninguna de las salidas, llama inmediatamente a `stopHymnAudio()`, garantizando la liberación total de recursos sin importar el ciclo de vida del componente Svelte `Hymnal.svelte`.
- **Botón de Silenciado en Interfaz**: Se agregó un `MaterialButton` al lado de la barra de búsqueda en `Hymnal.svelte` con iconos dinámicos (`volume` / `volume_off`) y tooltips informativos, permitiendo al usuario activar o desactivar la música de forma instantánea.
- **Evitar Reinicios de Audio al Cambiar de Estrofa**:
  - En `playHymnal()`, el `categoryId` de la diapositiva temporal se asociaba a subpestañas dinámicas de otras vistas (como Scripture) si se habían abierto antes. Esto hacía que el detector global de salidas del store `outputs` no reconociera que se seguía proyectando el himno, deteniendo el audio.
  - Se corrigió asignando directamente `categoryId = hymnalId` en `playHymnal()`.
- **Prevención de Atajos de Teclado Redundantes**:
  - Se añadió `e.stopImmediatePropagation()` al manejador `keydown` de `Hymnal.svelte` para evitar que las pulsaciones de flechas de teclado se propaguen a los manejadores globales de `shortcuts.ts` (`OutputHelper.advanceOutputs`), asegurando que solo naveguen la diapositiva en el Drawer y no intenten cambiar de elemento de proyecto.
- **Archivos Modificados**:
  - [stores.ts](src/frontend/stores.ts)
  - [defaults.ts](src/electron/data/defaults.ts)
  - [hymnal.ts](src/frontend/components/drawer/hymnal/hymnal.ts)
  - [Hymnal.svelte](src/frontend/components/drawer/hymnal/Hymnal.svelte)
  - [tech.md](tech.md)
  - [memory.md](memory.md)

## Selector de Audio Trimodal y Panel de Fondos para Himnarios

- **Persistencia en Store de Configuraciones**:
  - Se añadieron `hymnalAudioMode` (valores: `"lyrics"` | `"track"` | `"vocals"`), `hymnalBackgrounds` (lista de rutas locales de fondos importados), y `hymnalSelectedBackground` (ruta del fondo seleccionado) al store global `scriptureSettings` (en `src/frontend/stores.ts` y sus valores por defecto en `src/electron/data/defaults.ts`).
  - Estos campos se guardan en el archivo de configuraciones sincronizadas (`settings_synced.json`) mediante el sistema de persistencia nativo.
- **Resolución de Pistas de Audio e Himnos**:
  - Modificamos `getHymnMp3Path(hymnNumber, isTrack)` en `hymnal.ts` para que apunte a `HYMNS_AUDIO_DIR` (`/himnos`) o `HYMNS_TRACKS_DIR` (`/pistas`) dependiendo de si `isTrack` es verdadero o falso.
  - La función realiza la comparación usando prefijos numéricos de tres dígitos para buscar coincidencias robustas, abstrayendo los nombres de archivo codificados incorrectamente.
- **Gestión de Fondos en el Frontend**:
  - En `Hymnal.svelte`, agregamos una columna lateral derecha (`col backgrounds`) con soporte para:
    - Botón para importar fondos locales por medio de un cuadro de diálogo del navegador (`input[type="file"]`).
    - Drag & Drop de archivos directamente sobre la columna (con estados visuales `.dragover`).
    - Validación de archivos antes de su incorporación al store mediante `isMediaExtension` (que restringe la entrada a imágenes o videos soportados).
    - Botón hover para eliminar el fondo (`deleteBackground`) que lo quita de la lista y, en caso de estar activo, limpia la selección.
    - Soporte para previsualizaciones de miniaturas nativas codificadas en base64 (`encodeFilePath`).
- **Integración con Proyección (playHymnal)**:
  - Si `hymnalSelectedBackground` está configurado, sobrescribe el fondo por defecto configurado en la plantilla (_template.getSetting("backgroundPath")).
  - Para prever problemas de audio superpuesto con videos externos, forzamos a que si `getMediaLayerType` no puede determinar el tipo de capa de un video externo, este se inicialice por defecto como `"background"`. Esto garantiza que los videos de fondo importados se reproduzcan en bucle continuo y silenciados nativamente en Chromium, evitando interferencias con el audio del himno.

## Ajustes de Robustez en Carga de Fondos y Compatibilidad de Plantillas

- **Corrección de Seguridad en Obtención de Rutas**:
  - En `Hymnal.svelte`, la propiedad `file.path` puede retornar `undefined` en el frontend debido a las políticas de seguridad de Chromium. Se implementó una ruta alternativa segura: `const path = file.path || window.api.showFilePath(file)`.
  - Esto utiliza la API nativa de Electron para consultar la ruta física del archivo desde el Main Process.
- **Sincronización Reactiva de Plantilla**:
  - En `HymnalInfo.svelte`, se cambió la asignación de `templateId` para enlazarla de forma reactiva al store `$scriptureSettings.template` (`templateId = styleScriptureTemplate || $scriptureSettings.template || "scripture"`).
  - Esto asegura que al elegir un template diferente en el popup flotante, la interfaz de información y previsualización se actualicen instantáneamente.
- **Algoritmo de Adaptación de Plantillas Genéricas en Himnarios**:
  - En `hymnal.ts` (`playHymnal`), implementamos un parser que escanea los elementos de texto generados para la diapositiva (`tempItems`).
  - Si el template es genérico (no posee la clave `{scripture`), el parser realiza las siguientes tareas:
    - Filtra y extrae todas las cajas de texto (`textBoxes`).
    - Si sólo hay una, establece su valor principal en `"{scripture_text}"` (letra del himno).
    - Si hay varias, escanea los valores por defecto del template buscando palabras clave (`text`, `texto`, `body`, `bullet`, `lyrics`) para identificar la caja de contenido principal (`mainBoxIndex`), y palabras clave de referencia (`title`, `titulo`, `header`, `reference`) para la caja de autor/título (`refBoxIndex`).
    - Sobrescribe la caja principal con `"{scripture_text}"` y la de referencia con `"{scripture_reference}"`. Las demás cajas se limpian para evitar texto residual del template.
    - Esto permite que el himnario funcione de forma nativa e idéntica con el 100% de las plantillas de FreeShow.

## Arrastre de Biblioteca, Reubicación de Navegación y Botón de Reinicio en el Himnario

- **Arrastre de Biblioteca Interna en Fondos**:
  - En `Hymnal.svelte`, importamos el store `selected` para rastrear las selecciones de arrastre internas de la aplicación.
  - Actualizamos `handleBgDrop(e)` para procesar elementos procedentes del arrastre interno:
    - Para `$selected.id === "media"`, extraemos `file.path`.
    - Para `$selected.id === "show"`, verificamos si es una imagen/video o tiene extensión multimedia válida, extrayendo su ruta desde `showItem.id`.
  - Agregamos un casting `(file as any).path` para compatibilidad con TypeScript.
- **Relocalización de Botones de Control**:
  - Removimos el contenedor flotante global `<FloatingInputs>` en `Hymnal.svelte`.
  - Añadimos un contenedor `.verses-footer` en la columna `.col.verses` de estrofas para colocar los controles inline, fijos al pie de la columna.
  - El contenedor `.list-container` tiene `flex: 1; overflow-y: auto`, aislando el scroll de la estrofa y manteniendo visible el panel de control.
- **Reinicio Forzado de Audio**:
  - Modificamos `playHymnal(forceRestart = false)` en `hymnal.ts` para aceptar un booleano que, si es verdadero, limpia la caché de `lastPlayedAudioPath` y detiene el reproductor nativo llamando a `stopHymnAudio()`, forzando el reinicio del audio.
  - En `Hymnal.svelte`, conectamos el botón de reinicio para llamar a `playHymnal(isActiveInOutput)`, lo que provoca un reinicio instantáneo del himno y del audio cuando ya está activo en proyección.
- **Archivos Modificados**:
  - [Hymnal.svelte](src/frontend/components/drawer/hymnal/Hymnal.svelte)
  - [hymnal.ts](src/frontend/components/drawer/hymnal/hymnal.ts)
  - [tech.md](tech.md)
  - [memory.md](memory.md)

## Sincronización e Integración de Doble Plantilla (Título y Letra) en el Himnario

- **Priorización de Plantilla Específica (`templateIdOverride` y `templateId`):**
  - Modificamos la función `getStyleTemplate` en `src/frontend/components/helpers/output.ts` para evaluar prioritariamente `outSlide?.templateId` si está presente en el slide antes de proceder con el fallback de estilos globales. Esto soluciona el problema de que el output físico ignorara la plantilla calculada de Título o Letra del Himnario y aplicara la del scripture general.
- **Reestructuración Completa de la Previsualización (`HymnalInfo.svelte`):**
  - Implementamos una lógica de renderizado dinámico idéntica a la proyección real: en vez de alimentar a `<Textbox>` con un arreglo crudo de texto plano de 1 elemento, instanciamos `TemplateHelper` usando el `templateId` correspondiente (calculado dinámicamente según si es el verso inicial/final o uno del medio), adaptamos la plantilla si es genérica para admitir variables `{scripture`, mapeamos el objeto `customDynamicValues` con los textos del himno, y corremos `setTemplateStyle` para mezclar todo.
  - Esto garantiza que el panel de previsualización (Info) muestre el layout exacto de la plantilla elegida, contenga múltiples cajas (como cabeceras y referencias) y cambie dinámicamente al navegar entre las estrofas.
- **Unificación de Lógica de Fallback:**
  - Alineamos el cálculo de `templateId` en `HymnalInfo.svelte` con `hymnal.ts` (`defaultTemplateId = styleScriptureTemplate || $scriptureSettings.template || "scripture"`) para asegurar consistencia del fallback bajo cualquier configuración de estilo de salida activo.
- **Limpieza de Tipos en Svelte:**
  - Removimos importaciones y variables huérfanas en `HymnalInfo.svelte` para cumplir con las directivas estrictas de TypeScript (`importsNotUsedAsValues`), y añadimos casting explícito en la llamada a `addProjectItem` para resolver advertencias de compilación.
- **Archivos Modificados:**
  - [output.ts](src/frontend/components/helpers/output.ts)
  - [HymnalInfo.svelte](src/frontend/components/drawer/info/HymnalInfo.svelte)
  - [tech.md](tech.md)
  - [memory.md](memory.md)

## Persistencia de Himnarios y Desactivación de Consolas Automáticas al Inicio

- **Desactivación de DevTools Automáticas:**
  - En [index.ts](src/electron/index.ts), cambiamos la variable `OUTPUT_CONSOLE` a `false`. Esto evita que las ventanas físicas de proyección (`OutputLifecycle.ts`) activen y aben las DevTools detached por defecto.
  - En la función `loadWindowContent` de [index.ts](src/electron/index.ts), comentamos la llamada a `openDevTools(window)`. Esto evita que la ventana principal de control lance las DevTools del navegador de manera automática en el entorno de desarrollo.
- **Habilitación de la Persistencia de la Configuración del Himnario:**
  - En [updateSettings.ts](src/frontend/utils/updateSettings.ts), registramos la clave `hymnals` dentro del objeto `updateList` asignándole el callback `hymnals: (v: any) => hymnals.set(v || {})`.
  - Adicionalmente, importamos el store `hymnals` desde `../stores` en [updateSettings.ts](src/frontend/utils/updateSettings.ts) para evitar un error en tiempo de ejecución (`ReferenceError: hymnals is not defined`) que bloqueaba el inicio del frontend.
  - Con esta adición, al inicio de la aplicación, el store reactivo `hymnals` se actualiza correctamente con los datos leídos del archivo `settings_synced.json` en lugar de omitirse.
  - Esto preserva todos los himnarios importados con sus respectivos identificadores únicos (`uid`) y rutas de archivos JSON entre ejecuciones, manteniendo también la integridad de las tarjetas del proyecto y las asociaciones de los fondos multimedia.
- **Archivos Modificados:**
  - [index.ts](src/electron/index.ts)
  - [updateSettings.ts](src/frontend/utils/updateSettings.ts)
  - [tech.md](tech.md)
  - [memory.md](memory.md)

## Error de Referencia en el Panel de Funciones (FunctionsInfo)

- **Importación de Stores en FunctionsInfo.svelte:**
  - Importamos `drawerTabsData` y `actionHistory` de `../../../stores` en [FunctionsInfo.svelte](src/frontend/components/drawer/info/FunctionsInfo.svelte).
  - Esto evita la excepción de referencia `ReferenceError: drawerTabsData is not defined` en el navegador del frontend cuando se intentaba acceder a la pestaña de funciones, lo cual impedía o retrasaba la carga del frontend al inicio.
- **Archivos Modificados:**
  - [FunctionsInfo.svelte](src/frontend/components/drawer/info/FunctionsInfo.svelte)

## Soporte para Token de Vista Pública (Slug) en la Integración de Canva

- **Mitigación de Error 403 Forbidden:**
  - Las integraciones de Canva para presentación en vivo daban un error 403 Forbidden en el `<webview>` de Electron porque Canva restringe la inserción en iframes de URLs de diseño cortas (`https://www.canva.com/design/${designId}/view?embed`) a menos que exista una sesión de usuario activa en las cookies.
  - Para posibilitar la inserción pública, es necesario incluir el slug/token de vista pública de Canva en la URL (formato: `https://www.canva.com/design/${designId}/${slug}/view?embed`).
- **Implementación y Modificaciones:**
  - **Show.ts:** Añadido el atributo opcional `slug?: string` a la interfaz `OutBackground`.
  - **stores.ts:** Actualizado el tipo de la store writable `activeCanvaPresentation` para aceptar `slug?: string`.
  - **Canva.svelte:** En la función `getContentCategory`, se lee la URL del diseño (`item.url`) provista por la API de Canva y se extrae el token usando la expresión regular `/\/design\/([^/]+)\/([^/]+)\/view/`. El token se concatena con la ID del diseño en el `key` de la categoría de Svelte (ej. `presentation:designId:slug`). En `getPresentationData`, se divide la clave compuesta para recuperar el `designId` y el `slug`.
  - **CanvaInfo.svelte:** Se pasa el parámetro `slug` al llamar a `setOutput("background", ...)` y se actualiza el enlace visual de metadatos para usar la versión slugificada.
  - **CanvaEmbed.svelte:** Se modificó la computación reactiva de la propiedad `src` de la etiqueta `<webview>` para incorporar el `slug` si está disponible: `https://www.canva.com/design/${designId}/${slug}/view?embed`.
  - **canvaPresentation.ts:** Se actualizó `CanvaPresentationData` y `createCanvaShow` para almacenar el token de la presentación en el campo `reference.data` del show al convertirlo.
- **Archivos Modificados:**
  - [Show.ts](src/types/Show.ts)
  - [stores.ts](src/frontend/stores.ts)
  - [Canva.svelte](src/frontend/components/drawer/media/Canva.svelte)
  - [CanvaInfo.svelte](src/frontend/components/drawer/info/CanvaInfo.svelte)
  - [CanvaEmbed.svelte](src/frontend/components/output/layers/CanvaEmbed.svelte)
  - [canvaPresentation.ts](src/frontend/converters/canvaPresentation.ts)

## Himnario en lower thirds y rendimiento de miniaturas (2026-09-23)

- **Template de himnario por estilo/output**: nuevo campo `templateHymnal` en `Styles` (`src/types/Settings.ts`) y selector "Anular Himnario con plantilla" en Ajustes → Estilos (`Styles.svelte`). `getStyleTemplate` (`helpers/output.ts`) lo prioriza sobre el template global del himnario. Antes el himnario ignoraba el estilo del output y todas las pantallas mostraban el mismo diseño.
- **Ocultar portada del himno**: ajuste de template `hideHymnTitle` (`TemplateSettings`, toggle en `TemplateStyle.svelte`). En `setTemplateStyle`, si el template del output lo tiene activo y el slide del himnario es de tipo `title`, se devuelve `[]` (esa pantalla no muestra nada en la portada/contraportada).
- **Miniaturas congeladas**: `CustomTemplateItemData.freezeAfter` (ms). `CustomTemplateRenderer` detiene intervals/timeouts/rAF del JS del template pasado ese tiempo y bloquea nuevos. Se usa (2000 ms) en las miniaturas del drawer de templates (`TemplateSlide.svelte` con `preview`) y en las miniaturas de slides (`Slide.svelte`). Motivo: cada template con canvas animado corría a 30 fps en cada miniatura y la app se trababa.
- Descartado: no ejecutar JS en miniaturas. Los templates dependen del JS para mostrar su modo (portada/letra), quedarían en blanco.
