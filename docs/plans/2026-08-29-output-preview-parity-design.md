# Output preview parity

## Goal

The control-window preview must show the same visible frame as the real output: physical aspect ratio, letterboxing, output/style cropping, template composition, and item scaling. Preview-only behavior may mute media and suppress output side effects, but it must not change geometry.

## Design

`PreviewOutput` remains the shared preview boundary. It will distinguish the physical output frame (`getOutputResolution`) from the design canvas (`getResolution`). Its outer box uses the physical aspect ratio, while `Output` fits the design canvas into the measured preview box exactly as `MainOutput` fits it into the real Electron output window.

`Output` will pass its `preview` state into `Zoomed`. Cropping will be skipped only for non-preview mirrors such as stage/draw mirrors; a real output preview will apply the same crop calculation as the output window. Media remains in mirror mode so it stays muted and synchronized without producing duplicate output events.

The Timer and Scripture information panels will use `PreviewOutput` with an `outOverride` snapshot instead of assembling a separate approximation with `Zoomed`, `Textbox`, or the raw timer component. The snapshot uses the same temporary-slide structure sent to the output. This keeps templates, dynamic values, output styles, backgrounds, physical aspect ratio, and cropping on the same render path.

Timer-template viewport units are scoped to the timer canvas at render time (`vw/vh/vmin/vmax` become their container-query equivalents). This prevents the same CSS from measuring the large control window in preview and the separate Electron window in output.

If there is no configured normal output, the panels retain a safe local fallback. Tests cover formatting/lint for touched files and a complete production build.
