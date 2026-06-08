# Detalles Técnicos - FreeShow

## Tecnologías y Librerías Utilizadas
- **Framework Frontend**: Svelte (gestionado con TypeScript).
- **Entorno de Escritorio**: Electron (interactúa con APIs nativas y gestiona múltiples ventanas de salida).
- **Herramienta de Compilación / Bundler**: Vite (configurado mediante `vite.config.mjs`).
- **Estilos**: Vanilla CSS (definidos dentro de los componentes Svelte y en archivos de estilos generales).
- **Gestión de Estado**: Svelte stores para compartir estado reactivo entre componentes.

## Estructura del Directorio del Proyecto
```
/Users/devumch/f-dev/FreeShow/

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



