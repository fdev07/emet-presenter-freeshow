# Native PowerPoint PDF conversion with LibreOffice fallback

## Goal

Import PowerPoint presentations into Emet Presenter as high-quality static PDF slides using Microsoft PowerPoint's own renderer whenever it is available, while keeping LibreOffice as an automatic fallback.

## Approved behavior

- The existing **High-quality PDF** import option remains a single option; no engine selector is added.
- On macOS, Emet Presenter first looks for Microsoft PowerPoint and asks it to export the selected `.ppt` or `.pptx` file as PDF.
- The source presentation is opened read-only where possible, exported to a separate PDF in Emet Presenter's import folder, and closed without saving changes.
- If PowerPoint is missing, automation permission is denied, export times out, or no PDF is produced, the conversion automatically retries with LibreOffice.
- If both engines fail, the user receives an actionable error. LibreOffice's download page is offered only when it is actually missing.
- The result continues through the existing `pdf_project` path so slides stay sharp, preserve their aspect ratio, and remain static/non-editable.

## User feedback

- A short toast reports whether Microsoft PowerPoint or LibreOffice produced the PDF.
- When PowerPoint fails and LibreOffice is available, the fallback happens automatically and a short fallback toast explains it.
- The import description explains that PowerPoint is preferred and LibreOffice is the fallback.
- macOS may show its standard Automation permission prompt the first time Emet Presenter controls PowerPoint.

## Safety and cleanup

- AppleScript receives source and destination paths as arguments instead of interpolating them into script text.
- Existing destination PDFs are removed before conversion so a stale file cannot be mistaken for a successful export.
- PowerPoint is told to close only the presentation opened by this import, without saving it.
- A bounded timeout prevents a blocked PowerPoint dialog from hanging the import indefinitely.
- The user's original `.ppt`/`.pptx` is never overwritten.

## Verification

- Compile the AppleScript used for export.
- Test engine selection and fallback helpers where practical.
- Run the repository type checks/build to catch Electron and localization regressions.

