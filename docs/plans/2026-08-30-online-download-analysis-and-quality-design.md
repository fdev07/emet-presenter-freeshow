# Análisis y selección de descargas online

## Objetivo

Separar la acción de pegar un enlace de la descarga definitiva. El primer paso
analiza el recurso y el segundo permite elegir una opción compatible antes de
guardar el archivo localmente.

## Flujo

1. El usuario pega una URL y pulsa **Analizar enlace**.
2. Para enlaces de plataformas compatibles, `yt-dlp` obtiene metadatos y
   formatos sin descargar el contenido.
3. La interfaz muestra el tipo de recurso, título y opciones reales:
   video MP4 con resoluciones disponibles y audio MP3/M4A/Opus cuando FFmpeg
   está disponible.
4. El usuario selecciona una opción y pulsa **Descargar**.
5. Los enlaces directos (PDF, imagen, audio o video) muestran una única opción
   **archivo original**, porque la aplicación no debe inventar conversiones ni
   recomprimir un archivo que el servidor ya entrega directamente.

## Compatibilidad y errores

- Los formatos se construyen a partir de los datos devueltos por `yt-dlp`.
- MP3 y las uniones de audio/video requieren FFmpeg; la interfaz lo indica
  antes de comenzar.
- Se conserva el descargador directo existente para archivos remotos.
- Los enlaces deben corresponder a contenido propio o para el que el usuario
  tenga autorización de descarga.
