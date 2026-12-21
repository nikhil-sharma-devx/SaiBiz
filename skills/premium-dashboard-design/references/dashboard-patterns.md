# Dashboard patterns — specs and skeletons

All dimensions from Finora's Home tab (`src/app/(tabs)/index.tsx`), `features/insights/ui.tsx`, `ui/donut.tsx`.

## Section composition pattern
```tsx
// Each section is a node or null; null/false = omitted.
const sections: Record<SectionId, ReactNode> = { actions, tools, upcoming, insights, ... };

// order + visibility come from persisted layout
const ordered = layout.filter(i => i.visible && sections[i.id])
                      .map(i => <View key={i.id} style={{ gap: space.lg }}>{sections[i.id]}</View>);

const half = Math.ceil(ordered.length / 2);   // wide: split in two columns
<Columns left={<>{hero}{ordered.slice(0, half)}</>} right={<>{ordered.slice(half)}</>} />
```
`Columns`: wide → row `gap 16, alignItems flex-start`, columns `flex:1, minWidth:0, gap 16`; phone → stacked, same gap.

## Hero card
```
View{ bg: hero, radius 22, padding 20, gap 4 }
  Text caption heroMuted  "<metric label> · <period>"
  Text display heroText tabular 1-line adjustsFontSizeToFit  "<value>"   (Skeleton 40h/60% while loading)
  Row  Icon(arrow-up|down 14) + Text caption "<n>% more|less than <previous period>"   (only if previous>0)
  Divider: height hairline, bg heroMuted, opacity .4, marginVertical 12
  Row (gap 16) 2× [ caption heroMuted label ; bodyStrong heroText tabular value ]
  (optional) Pressable strip: bg rgba(255,255,255,.12) radius 12 padding 10 marginTop 12; icon 14 + caption flex + chevron 14
```

## Quick-action grid
`flexDirection row, flexWrap wrap, rowGap 16`; each item `width 20%`, `alignItems center, gap 6`; tile 52×52 radius 18 `surface` + hairline `border`; icon 20 `primary`; label `caption`. Item = `Pressable` with `accessibilityLabel` (longer than visible label), pressed opacity .7. 10 items = 2 rows of 5.

## Horizontal strip
`ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingRight: 16 }}`; items are `Card`s with fixed width (164 data tile / 240 insight). Tap → detail with params.

## List-in-card
`<Card padded={false} style={{ paddingHorizontal: 16, gap: 0 }}>` rows separated by `<Divider inset={52}/>` (52 = 40 badge + 12 gap; use 46 for 34 badges). Row = `ListRow` (min-h 56). Right slot = value (`Money`/tabular `bodyStrong`) over `Pill`.

## Breakdown (donut + legend)
`Donut size 128 thickness 16`, slices stroked arcs with 3 px gap, `butt` caps, track in `surfaceAlt`, rotated −90°; centre shows count + caption. Legend `flex:1 gap 10`, rows `dot 10 + label (flex) + % caption tabular`; rows pressable → filtered list. Others slice = `borderStrong`.

## Sparkbars / meters
- Sparkbars: bar width 6, gap 2, radius 2, min height 2 (1 for zero); highlight last; others `color` @ 40% alpha (`66` suffix in source — prefer `withAlpha`); `accessibilityElementsHidden`.
- TargetMeter: track 8 h pill `surfaceAlt`, fill absolute, marker 2×14 `text` @ .6 opacity at target %.
- ProgressBar: 6 h, `accessibilityRole=progressbar` with value now/min/max.

## Period navigation
Header buttons `chevron-left/right` `IconButton` (soft) shift period; title shows "This month" for current else formatted period; all sections accept `period` and hide "live-only" sections (e.g. plans, caps) when viewing history.

## Search & filters (list screens that sit under the dashboard)
- Search bar = `surface` row, radius 12, border 1 (primary when in special mode), leading icon 18, `TextInput` 15, trailing `IconButton`s (clear 32, mode 34, filters 34 — filter button turns `primary` with count in a11y label when active).
- Debounce 250 ms; local state `text` vs committed `query`.
- Filter chips row (`Chip`, single-select, "All" first); active filters shown as selected chips with "✕" that clear on tap; advanced filters in a `Sheet`.
- Grouped results by day with section header + net total; `SectionList` for long lists.
- Segmented toggle List ⇄ Calendar under chips.

## Tables
Mobile: no tables — use list-in-card with label/value pairs (`Stat` grid: `flexBasis 46%, flexGrow 1`). Wide/desktop **[Recommended]**: render real tables with the same tokens (header = overline/muted, row min-h 48, hairline dividers, tabular right-aligned numerics, zebra none).

## Checklist
- One hero. Sections ≤ ~10, user-orderable if >5. Empty sections omitted. Skeletons not spinners. Every card links somewhere or is obviously static. Works at 768+ in two columns. Numbers tabular. Period change keeps scroll position.
