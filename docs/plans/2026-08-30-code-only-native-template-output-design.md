# Code-only native template output

## Problem

The native template editor previews a template that contains HTML, CSS, and JavaScript but no visual items correctly. When that template is used by Scripture or Hymnal, the output pipeline keeps the temporary text items generated for the verse or lyrics and then adds the full-canvas code item. Both versions of the content are rendered, so text appears duplicated even though the saved template has an empty `items` array.

## Behavior

A native template is code-only when at least one of `code.html`, `code.css`, or `code.js` contains content and `template.items` is empty.

- Code-only templates do not render the source slide's generated items.
- The source items are still supplied to the code-value adapter so generic text fallbacks continue to work.
- Template-owned settings such as an optional overlay remain available.
- Templates that contain code and one or more visual items keep the current hybrid behavior.
- Templates without code keep the existing native merge behavior.

This rule applies through the shared output renderer, keeping Scripture, Hymnal, shows, previews, and real outputs consistent.

## Verification

1. Load a saved template with code and `items: []`, such as `Escrituras v3`.
2. Send a Bible verse and confirm the result contains the code item without the temporary native verse textboxes.
3. Confirm the code item still receives Scripture values.
4. Confirm a hybrid template with at least one visual item still renders both its code layer and native elements.
5. Run the production build.
