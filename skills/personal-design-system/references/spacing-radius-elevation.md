# Spacing, radius, elevation, sizing (extracted)

## Space scale (px / dp)
`xxs 2 · xs 4 · sm 8 · md 12 · lg 16 · xl 20 · xxl 24 · xxxl 32 · huge 48`
Half-steps seen in source: `xs+2 = 6`, `sm+1/2`, `md+2 = 14` (input horizontal padding). Treat as "optical adjustments", don't add more.

| Context | Value |
|---|---|
| Screen horizontal gutter | `lg` 16 (wide: `xxl` 24) |
| Screen top padding | `sm` 8 |
| Gap between sections/cards on a screen | `lg` 16 |
| Gap between section title and its card | `lg` (section wrapper) — header uses `marginTop sm`, `marginBottom −xs` (hack, see inconsistencies) |
| Card padding | `lg` 16; list-in-card: horizontal `lg`, vertical 0 (rows own their padding) |
| Gap inside a card | `md` 12 |
| Row | min-height **56**, vertical `sm+2`, inner gap `md` |
| Row divider | hairline, **inset 52** when row has 36–40 leading badge |
| Form field label→input gap | `xs+2` (6) |
| Chip gap | `sm` 8; chip padding `sm`×`md` |
| Screen bottom padding | `huge*2` (96) + tab-bar inset so FAB/last card clear |
| Hero card padding | `xl` 20, radius 22, gap `xs` |
| Horizontal card strip | gap `md`, card width 164 (small) / 240 (insight) |

## Radius
`sm 8 · md 12 · lg 16 · xl 22 · pill 999`
- Card `lg` 16 · Button/Input/Segmented `md` 12 · Segmented item `sm+1` · Skeleton `sm` · Pill/Chip `pill`
- Sheet top corners & hero card & dialog `xl` 22
- Icon badge radius = `size × 0.32` (40 → ~13); quick-action tile 52 → radius 18; empty-state badge 56 → 18.
- Progress/meter radius = height.

## Sizing / touch
- Button min-height **52** (lg) / **42** (md); Input **50** (large amount **72**); Icon button **40** (36/32 compact; hitSlop 6); FAB **60** round; Switch native; list row ≥56; chip ≈ 34 tall.
- Minimum tap target **44** effective — compact 32/36 buttons rely on `hitSlop` + surrounding space. **[Recommended]** keep hitSlop ≥ 6 on every <44 target.
- Bottom tab inset constant: iOS 50 / Android 80 (native tabs) — content `paddingBottom` and FAB `bottom = inset + 16`.

## Elevation
| Name | iOS | Android | Use |
|---|---|---|---|
| card | shadow `#0C1A17` opacity .05 radius 8 offset (0,2) | elevation 1 | Cards, selected segment |
| raised | shadow opacity .16 radius 16 offset (0,6) | elevation 6 | FAB, toast, tablet dialog |

Cards also have `borderWidth: hairline` in `border` colour — border does the separation in dark mode where shadows vanish. No shadow on rows, chips, buttons, inputs.

## Layout constants
`WIDE_BREAKPOINT 768` · `MAX_CONTENT_WIDTH 1040` · `FORM_MAX_WIDTH 640` · `SHEET_MAX_WIDTH 560`. Wide = tablets, unfolded foldables, desktop web.

## Opacity conventions
Pressed: 0.85 (cards, buttons) · 0.7 (icon buttons, quick actions, inputs-as-buttons) · 0.6 (list rows, accent rows) · FAB scale 0.95. Disabled 0.45. (These differ — see inconsistencies; **[Recommended]** unify to one pressed token.)
