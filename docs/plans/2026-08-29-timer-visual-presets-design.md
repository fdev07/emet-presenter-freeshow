# Custom timer templates

## Goal

Let an operator author reusable timer presentation templates directly inside Timers, select one template for the whole timer list, and make quick timer output deterministic.

## Interaction

The right information panel is a persistent timer-template library and does not depend on contextual row selection. It provides a 16:9 live preview, a template selector, duplicate, rename and delete actions, an HTML/CSS editor, and a background image. Selecting a timer only changes the timer data used in the preview; closing a context menu does not close the template editor.

Templates can use `{{time}}`, `{{name}}`, `{{progress}}`, `{{seconds}}`, `{{background}}`, `{{color}}`, and `{{state}}`. CSS also receives `--timer-progress`, `--timer-seconds`, `--timer-color`, and `--timer-background-image`. The default template is only a starting point; the UI does not grow a fixed gallery of presets.

## Data and rendering

The template library and active template ID are stored in the synchronized `special` settings. Each template owns its name, HTML, CSS, and background image. Every quick timer uses a snapshot of the active global template. Legacy per-timer visual data is migrated into the first global template when the library is initialized. Existing timer items inside user-authored slides continue to use the legacy time, line, or circle renderer.

The HTML is sanitized before rendering: scripts, embedded documents, event handlers, inline style elements, and executable URLs are removed. CSS and markup render inside a Shadow DOM so custom selectors do not leak into the application UI. Token values update without rebuilding the DOM every second, preserving user-authored transitions and animations.

## Output synchronization

All button, linked-media, and drag-to-output paths use one quick-timer sender. It writes the complete overlay definition before activating its ID, or sends a self-contained temporary slide. Each output keeps at most one quick timer: sending another replaces the previous quick timer instead of stacking it.

Generated quick-timer overlays are internal implementation details. The Overlays drawer filters both marked internal overlays and legacy `quick_timer_` IDs. Inactive generated definitions are removed after output transitions complete, preventing the overlay store from accumulating one visible card per timer.

Output renderers react to overlay definition changes even when the active overlay ID is unchanged. Preview and real output both recognize the self-contained `quick_timer` slide type. Clearing either a timer overlay or timer slide removes its active timer state, which resets it.

## Compatibility and verification

Installations without a template library use the bundled default HTML and CSS. Verification covers language JSON parsing, formatting, focused Svelte diagnostics, the full production build, and quick output generation for overlays and slides.
