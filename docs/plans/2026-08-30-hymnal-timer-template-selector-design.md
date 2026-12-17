# Unified hymnal and timer template selection

## Goal

Make native templates the single visual-design workflow for Scripture, Hymnal, and Timers.

## Hymnal

- Remove the legacy background-media column from the Hymnal drawer.
- Stop applying the legacy `hymnalSelectedBackground` override when sending a hymn to an output.
- Continue using the selected native template's background, visual items, and HTML/CSS/JavaScript layer.
- Preserve vocal and instrumental-track folder configuration in a compact row inside the hymn-list column so removing the background column does not remove audio features.
- Keep the template picker and preview in the right information panel, matching the Scripture workflow.

Existing saved legacy background lists remain in settings for backward-compatible data loading, but are no longer shown or applied.

## Timers

- Replace the native `<select>` list with FreeShow's existing `MaterialPopupButton`.
- Open the same visual `select_template` gallery used by Scripture.
- Show the active template name, preserve the edit button, and store the selection in `special.activeTimerNativeTemplateId` as before.
- Keep read-only access restrictions.

## Contextual gallery previews

The shared template gallery accepts a preview context. Scripture cards receive sample verse values, Hymnal cards receive sample hymn metadata and lyrics, and Timer cards receive sample time/progress values. This makes HTML/CSS/JavaScript templates visually recognizable instead of rendering with empty tokens.

## Verification

- Confirm no Hymnal background picker or drag/drop background handler remains in the rendered drawer.
- Confirm Hymnal output backgrounds come only from the selected template.
- Confirm the Timer selector opens `select_template` and updates the active native template.
- Run formatting, Electron type checking, and the complete production build.
