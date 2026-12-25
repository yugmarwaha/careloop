# 003: Make the scans by rasterizing the generated PDFs

- **Date:** 2026-11-28
- **Status:** Accepted
- **Checkpoint:** DT4CP1

## Context

The checkpoint asks for some documents rendered as images to imitate scans. Their labels must still be exact, and the output must stay byte-for-byte reproducible, because the tests compare the committed files with what the script makes.

## Decision

`generate.py` draws every document as a PDF first. The six in `SCANNED` (two of each type, three PNG and three JPEG) are then rendered with pypdfium2 at 150 dpi in grey, given off-white paper and grey toner, speckled, tilted by up to 1.2 degrees and blurred slightly. Only the image is kept. Every random choice is seeded by the document's MRN and type. The PDFs embed Bitstream Vera, which ships with reportlab, because pdfium draws an unembedded font such as Helvetica with the system's copy, and the scans then differed between macOS and Linux in up to 9% of their pixels. The labels are the PDF's labels, and the tests check scanned quotes against the PDF the scan came from. reportlab, pypdfium2 and Pillow are pinned in `data/requirements.txt`. The PDFs and JPEGs then match byte for byte on both systems. PNGs match pixel for pixel, but Pillow's macOS and Linux builds compress them with different zlibs, so the test compares a PNG's pixels and not its bytes.

## Rejected

- **Print and scan real paper.** It can't be reproduced or regenerated, and it is slow to redo after a change.
- **Draw the images directly with Pillow.** That needs a second layout engine, and the labels would no longer come from the same drawing.
- **Image noise from Pillow's `effect_noise`.** It does not take a seed, so the bytes would change on every run.
- **Scan the injected document.** The hidden white text would disappear from the image, and the injection case would test nothing.
- **Keep Helvetica, unembedded.** The scans made in CI on Linux would not match the ones committed from a Mac.
- **Compare every scan with a tolerance.** It would hide a real change in a scan, and the difference was a fixable cause, not noise.
- **Leave the versions unpinned.** A new renderer version would change the bytes, and the committed-output test would fail for reasons unrelated to the data.

## Consequences

The C1, C2 and C4 conflicts each have one side that Gemini must read from an image. Upgrading a pinned package means running `python generate.py` again and committing the new files. Regenerating on another system can rewrite the PNG files with the same pixels; that change is harmless, and can be committed or reverted. A scanned document must fit on one page; `generate.py` refuses otherwise.
