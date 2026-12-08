# Beacon brand assets

The mark is a lighthouse, amber on charcoal. Amber belongs to the mark alone: in the app, the sidebar shows the amber glyph on a charcoal tile, the UI accent is the green `--brand` token and primary actions are charcoal.

| Colour | Hex | Use |
|---|---|---|
| Amber | `#F2A635` | mark body, beams |
| Deep amber | `#D0821A` | tower bands (works on light and dark) |
| Lantern | `#FFF7EA` | the light itself |
| Charcoal | `#14171E` | icon tile, ink |

## Files

| File | Use |
|---|---|
| `beacon-logo-dark.svg`, `.png` | horizontal lockup for dark backgrounds |
| `beacon-logo-light.svg`, `.png` | horizontal lockup for light backgrounds |
| `beacon-mark.svg`, `beacon-mark-512.png` | mark alone, full colour, transparent |
| `beacon-mark-mono-dark.svg` | single-colour mark for light backgrounds and print |
| `beacon-mark-mono-light.svg` | single-colour mark for dark backgrounds |
| `beacon-icon.svg` | app icon tile, the default |
| `beacon-icon-small.svg` | simplified (no bands, no haze), for 24 to 32px |
| `beacon-icon-tiny.svg` | silhouette only, enlarged, for 16px |
| `icon-192.png` | app icon tile, 192px raster |

## In the app

- The sidebar glyph is `IconBeacon` in `src/components/icons.tsx`. It has the same geometry as `beacon-mark.svg` and takes its colour from the text colour.
- `src/app/icon.svg`, `src/app/apple-icon.png` and `src/app/favicon.ico` are the browser icons. The App Router picks them up by file name, so no `<link>` tags are needed.

## Usage

- Minimum mark size: 16px. Below that, use the wordmark alone.
- Clear space around the lockup: half the mark's height on all sides.
- Do not recolour the mark outside the palette above, add effects or stretch it.
