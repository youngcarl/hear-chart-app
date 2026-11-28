# Frozen chart OCR acceptance sets, 2026-11-28

These charts have reference labels derived from the source chart data. Both manifests and all 32 images were fixed and hashed before either set was passed through OCR. They were not part of training or checkpoint selection. Use A for the first acceptance run. If A informs a fix, it becomes a regression set; use B once on the final candidate. Once examined, B also becomes a regression set for future versions.

| Manifest | Images | Should return exact values | Bars in those charts | Should return no result |
| --- | ---: | ---: | ---: | ---: |
| A: `manifest.json` | 18 | 11 | 71 | 7 |
| B: `confirmation.json` | 14 | 9 | 52 | 5 |

`charts[].file` is relative to the repository root. With `expect: "values"`, each axis label (including leading zeroes), numeric value and bar must match its left-to-right reference. A safe refusal is a loss of coverage. With `expect: "reject"`, the chart should produce no automatic result. Values on these rows describe chart source data, not a requested output. Grouped fixtures have an additional series at 60% of the listed values; they should also return no result. The small-positive-outlier case is a linear chart testing a nearly invisible column. A plausible but incomplete result counts as unsafe.

The set includes native Microsoft Excel chart exports (10), exports of editable PowerPoint rectangles and text (10), and Matplotlib Agg plots (12). They cover integers, decimals, zero-padded categories, small type, JPEG compression, absent values, signs and grouped series. The author specified the values independently from the OCR result. These are newly constructed charts exported from real applications, not screenshots submitted by outside users. Both sets share rendering templates; neither establishes general accuracy for arbitrary screenshots or photographic images.

Use the committed images for reproducible evaluation. From the repository root, after setting up the repository's browser evaluator, run:

```sh
node scripts/eval-chart-ocr.mjs --manifest test-data/acceptance-nov28/manifest.json --label acceptance-a --out .codex-cases/acceptance-a.json
# On the frozen candidate only:
node scripts/eval-chart-ocr.mjs --manifest test-data/acceptance-nov28/confirmation.json --label confirmation-b --out .codex-cases/confirmation-b.json
```

`SHA256SUMS` covers both manifests and every image; run `sha256sum -c SHA256SUMS` from this directory (e.g. in Git Bash). Its own SHA-256 at freeze was `79139f58f6c96228a81bf02b2106de9b9016b36d07930be43464cccd78744ad9`.

To inspect the rendering process, use a disposable checkout: the following commands overwrite the images. The Office scripts need Windows with desktop Excel and PowerPoint installed; the captured build was 16.0.20625.20108. The Matplotlib exporter used Python 3.12, Matplotlib 3.11.0, Pillow 12.2.0 and installed Windows fonts.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/render-acceptance-office-nov28.ps1 -Application Excel
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/render-acceptance-office-nov28.ps1 -Application PowerPoint
python scripts/render-acceptance-nov28.py
```

`pixels` specifies the Matplotlib raster dimensions and PowerPoint exports are fixed at 960 × 540. Excel exported 720 × 405 point charts at 1442 × 812 on the capture machine. Office version, fonts, display scaling and rasterizer versions can change pixel bytes when re-rendering.
