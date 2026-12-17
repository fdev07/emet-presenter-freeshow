# Native template code layer

## Goal

Keep FreeShow/Emet Presenter templates as the only template system and enhance their existing visual editor with a canvas-wide HTML, CSS and JavaScript layer. The same native template must remain usable by shows, Scripture, Hymnal and timers without a second library or a competing output path.

## Decisions

- A native `Template` remains the unit users create, duplicate, rename, categorize, edit and apply.
- HTML/CSS/JS is stored on the native template itself, not in `special` and not per Scripture/Hymnal/timer entry.
- Code renders as a full-canvas layer and may coexist with native visual items. This is one template with multiple layers, not two template modes.
- The template background stays in the native `TemplateSettings.backgroundPath`, including image and video support.
- Existing per-item CSS remains unchanged. A separate template-level code panel makes its canvas scope explicit.
- The renderer receives a normalized set of context values plus context-specific values. It is isolated in a shadow root and receives scoped lifecycle helpers for updates and cleanup.
- Preview, controller and physical output use the same merged item data and the same renderer.

## Native data model

Add an optional `code` object to `Template`:

```ts
code?: {
  html?: string
  css?: string
  js?: string
}
```

The existing `settings.backgroundPath` remains the background source. A synthetic full-canvas custom item is generated from a native template at render time when the template has code. The native template is never duplicated into a separate store.

## Editor

The current FreeShow template editor remains intact. Its right-hand tools gain a template-level `Code` section with HTML, CSS and JS tabs, autosave, keyboard shortcuts, variable insertion and a reset action. The central canvas renders the live code layer together with native text, media, timer and decoration items.

The existing item-level CSS accordion continues to style only the selected item. The new panel is labeled as template-level code so the two scopes are not confused.

## Context values

Every code template receives common values such as template context, slide position, title, primary text and background. Contexts additionally expose:

- Scripture: text, reference, book, chapter, verse and version.
- Hymnal: lyrics, title, hymn number, hymnal name, slide count and `type` (`title` or `lyrics`).
- Timer: formatted time, name, progress, seconds, color and state.
- Show: visible slide text, show title, group, slide number and total slides.

HTML tokens use `{{name}}`. JavaScript receives a single scoped `template` API with `values`, `onUpdate` and `onCleanup`.

## Drawer behavior

- Scripture uses its existing native template picker. Its separate backgrounds column and parallel HTML editor are removed.
- Hymnal uses one active native template for both cover and lyric slides. `{{type}}` allows different layouts inside that template. Its individual background route and parallel editor are removed.
- Shows continue applying native templates exactly as before and automatically gain the code layer.
- Timers select a native template through their existing panel. Existing timer code templates are imported into native templates once, preserving user-created work and removing the parallel timer-template store afterward.

## Timer list controls

Timer rows become taller and use a stable grid for play, title, progress, time and actions. A compact toolbar selector stores the active adjustment step (`1s`, `5s`, `10s`, `15s`, `30s`, `1m`, `5m`). Row minus/plus buttons apply that selected amount while respecting timer bounds.

## Compatibility and failure behavior

- Templates without `code` render exactly as before.
- Missing or invalid HTML/CSS/JS never prevents native items from rendering.
- Old parallel Scripture/Hymnal templates are not used after the native integration.
- Existing user timer templates are migrated non-destructively before the old store keys are ignored.
- Output receives a template code snapshot with resolved context data, preventing store synchronization races between controller and output windows.

## Verification

- Typecheck/build the desktop application.
- Verify a native visual-only template remains unchanged.
- Verify a native template containing visual items plus HTML/CSS/JS in editor preview, controller preview and physical output.
- Verify Scripture and Hymnal variables update between slides without duplicating layers.
- Verify image and video template backgrounds.
- Verify a migrated timer template and each adjustment step.
- Verify clear-output cleanup stops timer rendering and script lifecycle callbacks.
