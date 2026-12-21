# Colour palettes (extracted)

Source: `src/ui/theme.ts` (neutrals + semantic) and `src/features/theme/accents.ts` (accents). All values are exact.

## Neutral + semantic roles

| Role (generic) | Light | Dark | Usage |
|---|---|---|---|
| background | `#F3F5F4` | `#090F0E` | Screen background, header bg, sheet bg |
| surface | `#FFFFFF` | `#111917` | Cards, inputs, selected segment, tab bar |
| surfaceAlt | `#EDF1EF` | `#18221F` | Secondary buttons, segmented track, skeleton, progress track, icon-button "soft" |
| border | `#E2E8E5` | `#202C29` | Card hairline, input border, dividers |
| borderStrong | `#C9D3CF` | `#2D3C38` | Sheet handle, switch "off" track, "others" chart slice |
| text | `#0C1A17` | `#E9F1EF` | Primary text |
| textMuted | `#56665F` | `#9AADA8` | Secondary text, captions, labels |
| textSubtle | `#8A9893` | `#6B7D78` | Placeholders, tertiary hints, chevrons |
| primary | `#0F766E` | `#2DD4BF` | CTA, links, selected, focus |
| primaryPressed | `#0B5F58` | `#5EEAD4` | Pressed state of primary |
| primarySoft | `#DDF1EE` | `#0E2C28` | Selected chip bg, empty-state badge, tab indicator |
| onPrimary | `#FFFFFF` | `#03201C` | Text/icon on primary |
| negative (`expense`) | `#D93F45` | `#FF6B6E` | Errors, destructive, outflow |
| negativeSoft | `#FCE9EA` | `#341A1C` | Danger button bg, danger pill |
| positive (`income`) | `#15803D` | `#4ADE80` | Success, inflow, "good" |
| positiveSoft | `#E3F4E8` | `#102A1A` | Success pill |
| warning | `#B45309` | `#F5A524` | Caution |
| warningSoft | `#FDF0DC` | `#33260E` | Warning pill |
| overlay | `rgba(8,20,18,.45)` | `rgba(0,0,0,.6)` | Modal scrim |
| hero | `#0F766E` | `#0F3B37` | Hero/summary card fill (dark = deep tone, not primary) |
| heroText | `#FFFFFF` | `#E9F1EF` | Text on hero |
| heroMuted | `rgba(255,255,255,.75)` | `rgba(233,241,239,.70)` | Secondary text on hero |

**Neutral hue rule:** every neutral is tinted ~160° (green-teal) at very low chroma. When rebranding, re-tint neutrals to the new accent hue; keep the same lightness steps.

**Naming for generalisation:** Finora calls them `expense`/`income`. In new products use `negative`/`positive` (or `danger`/`success`). Text `tone` props: `default, muted, subtle, primary, negative, positive, warning, inverse`.

## Accents (curated; each hand-tuned light + dark)
Accent drives: `primary, primaryPressed, primarySoft, onPrimary, hero, heroText, heroMuted`.

| Id | Light primary / pressed / soft / hero | Dark primary / pressed / soft / onPrimary / hero |
|---|---|---|
| teal (default) | `#0F766E` `#0B5F58` `#DDF1EE` `#0F766E` | `#2DD4BF` `#5EEAD4` `#0E2C28` `#03201C` `#0F3B37` |
| indigo | `#4F46E5` `#4338CA` `#E7E6FD` `#4338CA` | `#A5B4FC` `#C7D2FE` `#1E1F45` `#13154A` `#272A63` |
| ocean | `#1D4ED8` `#1E40AF` `#E0E9FC` `#1D4ED8` | `#7CB0FF` `#A9CBFF` `#0F2240` `#06193A` `#14305C` |
| violet | `#7C3AED` `#6D28D9` `#EEE5FD` `#6D28D9` | `#C4A5FF` `#DCC8FF` `#251A3E` `#1F0B47` `#35215E` |
| berry | `#BE185D` `#9D174D` `#FBE4EF` `#9D174D` | `#F9A8D4` `#FBCFE8` `#381328` `#3B0A24` `#4C1733` |
| graphite | `#334155` `#1E293B` `#E3E8EF` `#1E293B` | `#CBD5E1` `#E2E8F0` `#1E2733` `#0F172A` `#243041` |

Light accents: `onPrimary #FFFFFF`. Dynamic (Android 12+ Material You, optional): light → primary=tone40, soft=primaryContainer, pressed=mix(primary, black, .18), hero=primary; dark → pressed=mix(primary, white, .25), soft=mix(container, black, .35), hero=primaryContainer.

**Pattern to copy:** palette = `{...neutralsForScheme, ...accentForScheme}`, memoised per `scheme|accent`.

## Categorical / data colours (16)
`#F97316 #EF4444 #EC4899 #A855F7 #6366F1 #3B82F6 #0EA5E9 #06B6D4 #14B8A6 #10B981 #84CC16 #EAB308 #B45309 #64748B #78716C #0F766E` — Tailwind 500-series; used for user-pickable category colours and chart slices. Always pair with a spoken name for screen readers (Finora: `colorLabel(hex)`).

## Tints and helpers
- Icon badge fill = colour at **12% alpha** (`withAlpha(color, .12, surfaceAlt)`); non-hex colours fall back to `surfaceAlt`.
- Hero inner chips: `rgba(255,255,255,.12)` on hero. Hero divider = `heroMuted` at 40% opacity hairline.
- Utilities worth porting: `parseHex, mix(a,b,t), withAlpha, luminance, contrastRatio (WCAG)`.

## Rules
- Text colour comes from `tone`, never a literal.
- Status = colour **and** an icon/label (never colour alone).
- Check `contrastRatio(text, bg) ≥ 4.5` for any new accent (the source ships a `contrastRatio` helper; accents were hand-tuned "for WCAG AA" per source comment — contrast numbers were not independently re-verified here).
- **[Recommended]** add `info` role (not present in source).
