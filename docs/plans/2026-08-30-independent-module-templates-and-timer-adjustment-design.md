# Independent module templates and timer adjustment selector

## Goal

Make the active native template an independent, persisted choice for Scripture, Hymnal, and Timers, and make the timer adjustment amount directly accessible beside the active timer controls.

## Template state

The synced scripture settings will hold three explicit selections:

- `template` for Scripture/Bible.
- `hymnalTemplate` for Hymnal.
- `timerTemplate` for quick timers.

Existing installations are migrated without losing their current appearance. Hymnal starts with the previously shared Scripture template once, while Timer starts with its existing `activeTimerNativeTemplateId`. Every subsequent selection writes only its own field. The former Timer field in `special` remains updated temporarily for backward compatibility, but it is no longer the primary source.

Output rendering receives or resolves the template for its own module. A Scripture change must not alter the Hymnal preview/output or Timer preview/output; the same applies in the other directions.

## Timer adjustment UI

The global amount remains one persisted value in local storage, with options 1, 5, 10, 15, 30 seconds and 1 or 5 minutes. The selector moves from the upper toolbar into each active counter row, between the decrement and increment buttons. This keeps the relevant control visible exactly where the amount is used, including narrow or vertically clipped drawer layouts.

## Verification

- Select three different templates and confirm each module keeps its own choice after switching tabs and restarting.
- Send Scripture, Hymnal, and Timer output and verify each uses its assigned template.
- Change the timer adjustment from the row and test both decrement and increment.
- Run Svelte, TypeScript, formatting, lint, and production builds.

