# PowerPoint high-fidelity PDF import

## Goal

Offer a predictable PowerPoint import path that preserves the visual appearance of each slide without trying to rebuild PowerPoint objects in FreeShow's editor.

## User experience

The PowerPoint importer presents two primary choices:

1. **Editable** uses the existing PPTX parser and creates native FreeShow text and media items. Formatting can differ when PowerPoint features are unsupported.
2. **High-quality PDF (recommended)** converts the selected PPT/PPTX with LibreOffice and adds the resulting PDF directly to the active project.

The visual mode keeps the PDF as a PDF. It does not rasterize its pages to JPEG, so vector text and artwork remain sharp. Pages are navigated like slides and rendered with `object-fit: contain` to preserve their aspect ratio.

## Expected limitations

- PDF pages are static and their individual elements cannot be edited in FreeShow.
- PowerPoint animations, transitions, audio, and embedded video are flattened or omitted by PDF export.
- Conversion requires LibreOffice. If it is missing, FreeShow shows the existing installation guidance.
- Visual fidelity still depends on the fonts used by the presentation being available to LibreOffice on the computer.

## Data flow

1. The renderer requests `Main.LIBREOFFICE_CONVERT` with the high-fidelity PDF import mode.
2. Electron asks the user for a PPT/PPTX and runs LibreOffice headlessly.
3. Electron sends the resulting PDF path back through a distinct import channel.
4. The renderer adds that PDF path to the active project as a `pdf` item.
5. Existing PDF preview and output components render the original pages directly.

The existing image conversion channel remains unchanged for other PDF workflows.

## Compatibility

The editable importer remains available. Existing calls that do not specify an import mode retain their prior image-conversion behavior, while PowerPoint UI actions explicitly request direct PDF import.

## Verification

- Type-check and format modified TypeScript/Svelte files.
- Run the frontend production build.
- Confirm both import choices remain available and the high-fidelity path calls the direct-PDF channel.
