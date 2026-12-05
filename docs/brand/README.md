# Skyline Syndicate brand

The logo is an architect's scale-model city block: a tiled board with three towers
(Lantern gold, Coral red, Meridian blue) joined by a skybridge. The wordmark is
Big Shoulders Display Black with the **I** drawn as a tower, over SYNDICATE in Inter Bold.
Everything is original to this game.

![Skyline Syndicate](logo-horizontal.png)

## Files (in `packages/client/public/`)

| File | Use |
| --- | --- |
| `favicon.svg` | Browser tab icon (towers only, reads at 16 px) |
| `icon.svg`, `icon-192.png`, `icon-512.png` | App icon (rounded tile) |
| `icon-maskable-512.png`, `brand/icon-maskable.svg` | Android/PWA maskable icon (full bleed, mark in safe zone) |
| `apple-touch-icon.png` | iOS home screen (180 px) |
| `brand/logo-horizontal.svg`, `brand/logo-horizontal-light.svg` | Mark + wordmark side by side, for light / dark backgrounds |
| `brand/logo-stacked.svg`, `brand/logo-stacked-light.svg` | Mark above wordmark (title screen) |
| `brand/wordmark.svg`, `brand/wordmark-light.svg` | Wordmark only |
| `brand/logo-mark.svg` | Mark only, transparent |
| `brand/cover.svg/.jpg` | 16:9 key art, no text (launcher card) |
| `brand/banner.svg/.jpg`, `brand/banner-wide.svg/.jpg` | Key art with the wordmark (lobby header) |

Colours: ink `#14161b`, cream `#f4efe6`, coral `#ff5a36`, blue `#3a7bd5`, gold `#e8a91c`,
plus the seven chain colours in the city art.

## Rebuilding

All text is converted to outlines, so the SVGs need no web fonts.

```sh
pip install fonttools
# fonts: Big Shoulders Display 900 -> bsd900.ttf, Inter 700 -> inter700.ttf (Google Fonts, OFL)
python3 docs/brand/build.py <font-dir> <out-dir>
node docs/brand/render.js <out-dir> <png-dir> icon.svg:512x512:icon-512.png cover.svg:1600x900:cover.png
```
