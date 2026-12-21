---
name: personal-design-system
description: The developer's signature visual identity for any app — calm, premium, minimal. Semantic colour tokens (light/dark/accent), Inter type scale, 4-pt spacing, 4-step radius, soft elevation, icon style, surface hierarchy. Use when creating or restyling any screen, defining a theme, choosing colours/fonts/spacing, or adapting the look to a new brand. Domain-neutral; extracted from a shipped Expo/React Native app.
---

# Personal Design System

A **token-first** visual language. Screens never hard-code colour, size, radius or type — they consume tokens. Brand changes only the accent + hero colours; everything else stays constant, which is what gives every product the same signature.

Provenance: values below are extracted verbatim from a shipped app's `src/ui/theme.ts`, `color.ts`, `primitives.tsx`, `features/theme/accents.ts`. Items marked **[Recommended]** are not in the source.

## Core principles (universal)
1. **Quiet surfaces, one accent.** Neutral, slightly tinted background; white/near-black cards; a single accent colour carries all interactive meaning.
2. **Hierarchy by weight + size + tone, not by boxes.** Use the type scale and `muted/subtle` tones before adding borders or fills.
3. **Soft, not flat, not heavy.** Cards = hairline border + whisper shadow (`elevation.card`). Only floating things (FAB, toast, dialog) use `raised`.
4. **Semantic colour only.** Colours mean something (primary, positive, negative, warning). Never pick a hex for decoration in a screen.
5. **Soft-tint pairs.** Every status colour has a `*Soft` background partner (≈12% tint) used for badges/pills/danger buttons.
6. **Tabular numbers** for any figure that can change or align.
7. **Light and dark are separately tuned**, not inverted: dark primary is lighter (400-ish), `onPrimary` is dark, hero card is a deep tone rather than the primary.

## Token summary (full tables in references/)
- Colour roles: `background, surface, surfaceAlt, border, borderStrong, text, textMuted, textSubtle, primary, primaryPressed, primarySoft, onPrimary, positive/negative/warning (+Soft), overlay, hero, heroText, heroMuted` → `references/color-palettes.md`
- Type: 8 variants (display 34 → overline 11), Inter 400/500/600/700, negative letter-spacing on large sizes → `references/typography.md`
- Space: `2 4 8 12 16 20 24 32 48`; screen gutter 16; section gap 16; card padding 16 → `references/spacing-radius-elevation.md`
- Radius: `8 / 12 / 16 / 22 / pill`. Card 16, control 12, sheet/hero 22.
- Machine-readable: `references/design-tokens.json`

## How to apply
1. Read `references/design-tokens.json` and port to the target stack's theme object (see "Porting" below).
2. Replace brand: change only `primary*`, `hero*`, and (optionally) font family. Keep neutrals' *structure* (bg < surface, surfaceAlt, border steps). Tint neutrals toward the brand hue slightly (Finora tints toward green-teal).
3. Rename semantic roles for the domain (`expense→negative`, `income→positive`) — see mapping in `color-palettes.md`.
4. Provide a user accent picker only if the product benefits; ship 4–6 curated accents each hand-tuned for light **and** dark.
5. Build primitives (`Text`, `Card`, `Button`, …) once → use `reusable-ui-components`.

## Icons
Single outline family (Lucide, 2px stroke, rounded caps) imported **per icon** to keep bundle small. Icons render at `size*0.5` inside a rounded-square badge (`radius = size*0.32`) with a 12%-tint of their colour. Inline icons: 14–18 px; row/leading badge 34–40; empty-state badge 56 (radius 18). Never mix icon families. Store icon by *name string* if user-selectable.

## Porting to other stacks
- **Web/CSS**: map tokens to CSS custom properties on `:root` / `[data-theme=dark]`; `space-*` as `--space-1…`; use `font-variant-numeric: tabular-nums`; elevation as `box-shadow` (card: `0 2px 8px rgba(12,26,23,.05)`; raised: `0 6px 16px rgba(12,26,23,.16)`).
- **Tailwind**: extend theme with the same names; do not use arbitrary hex in JSX.
- **Flutter/SwiftUI/Compose**: same roles in the platform's theme object; use platform-native dynamic colour where the accent picker would go.

## Anti-patterns
- Raw hex / raw `fontSize` / magic radius in a screen.
- More than one accent hue in the same view (data-viz palettes excepted).
- Pure `#000`/`#FFF` backgrounds; borders heavier than 1px; drop-shadows on every card.
- Coloured text on coloured fill without checking contrast (≥4.5:1 body, ≥3:1 large/icon).

## Works with
`emil-design-eng` (micro-polish), `dataviz` (chart palettes), `frontend-design`/`hallmark` (only when the user asks for a *new* identity — otherwise this system wins), `expo-design-system`.

See also: `../personal-product-system/references/finora-inconsistencies.md` — known deviations NOT to copy (e.g. toast hard-coded colours).
