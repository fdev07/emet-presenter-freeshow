# Reliable online media downloads

## Problem

The online media downloader calls `DOWNLOAD_URL_MEDIA` through the generic renderer-to-main IPC helper. That helper times out after 15 seconds. Resolving metadata for the reported YouTube URL with the installed `yt-dlp` takes about 16 seconds, so the renderer stops waiting and receives `undefined` even though the Electron process is still working. The UI consequently displays `error desconocido`.

The first-run `yt-dlp` installer also writes directly to the final executable path. If the application exits during that download, a partial file can remain and later be mistaken for a valid downloader.

## Design

- Keep the global IPC timeout unchanged.
- Give only `DOWNLOAD_URL_MEDIA` a long-running timeout suitable for large downloads.
- Distinguish a missing IPC response from a downloader error and show an actionable message.
- Install `yt-dlp` through a temporary `.download` file, validate that it is non-empty, set executable permissions, and atomically rename it to the final path.
- Validate an existing binary before reuse and remove an obviously incomplete binary.
- Preserve progress events and the existing friendly error codes.
- Return an optional technical detail from the main process so failures that are not covered by a friendly code are diagnosable.
- Discover FFmpeg through an explicit environment path, packaged/user-data locations, the process PATH, and common macOS/Linux installation paths.
- When FFmpeg is available, prefer a compatible H.264 video up to 1080p plus M4A audio and merge them into MP4. When it is unavailable, retain a progressive single-file fallback and report when a video requires separate-track merging.

## Verification

1. Run the installed `yt-dlp` against the reported URL in simulation mode and confirm the URL resolves.
2. Confirm the renderer timeout exceeds the 15-second metadata resolution time.
3. Compile frontend and Electron production code.
4. Package the ARM64 application and verify the built `app.asar` contains the new download timeout/error text.
5. Verify the reported URL resolves to a mergeable H.264 + M4A selection when FFmpeg is present.
