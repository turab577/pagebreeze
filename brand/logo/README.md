# PageBreeze logo

**Mark:** the Folded P. The P of PageBreeze is built from a sheet of paper whose top corner is folded over: a letter and a document at once.

## Files

| Folder | What's in it |
|---|---|
| `final/` | Master SVGs: `symbol`, `symbol-mono`, `symbol-black`, `symbol-white`, `symbol-small` (favicon cut), `app-icon`, `lockup`, `lockup-mono`, `lockup-white`, `wordmark`, `og-image` |
| `export/` | Favicon (`.ico`, 16/32/48 PNG, SVG), `apple-touch-icon`, 192/512 and maskable icons, social card PNG |
| `build/` | `wordmark.py` (outlines the wordmark from Inter) and `build.py` (draws every variant). Edit these and re-run; don't hand-edit the SVGs |
| `concepts/` | The three original directions, kept for reference |

The site uses `src/components/Logo.tsx` (generated from the same paths) and the icon files in `src/app/`.

## Colour

| Use | HEX | RGB |
|---|---|---|
| Ocean blue: mark body, primary buttons, links | `#0369A1` | 3 105 161 |
| Hover / dark links | `#075985` | 7 89 133 |
| Light blue: logo fold, icon tints | `#7DD3FC` / `#E0F2FE` | 125 211 252 |
| Hero and section tint | `#F0F7FC` | 240 247 252 |
| Ink: wordmark, body text, footer | `#0C1A2B` | 12 26 43 |
| Success (results, "not uploaded" note) | `#079455` | 7 148 85 |

One-colour use: everything in ocean blue `#0369A1`, or all black, or all white on dark.
The website's full scales (`brand-*` ocean blue, `accent-*` success green) are in `src/app/globals.css`.

## Typography

The wordmark is Inter at weight 620, tracked −2.2%, with manual kerning, converted to outlines. Inter is under the SIL Open Font License, which permits logo use. The site uses Inter for everything: body text at regular weight, headings bold with tight tracking.

## Rules

- **Clear space:** keep at least the width of the folded corner (about ¼ of the symbol width) empty on every side.
- **Minimum size:** lockup 20 px tall on screen, 12 mm in print. Below 24 px, use the symbol alone, and below 32 px use `symbol-small`.
- **Backgrounds:** use the colour version on white or light grey and `-white` on ink or photos. Don't place the colour version on mid-tones.
- **Don't** recolour the fold separately from the body except as above, stretch or rotate the mark, add effects or shadows, re-type the wordmark in another font, or change the spacing between the symbol and the name.

## Note

A professional trademark search has not been done. Run one before registering the mark.
