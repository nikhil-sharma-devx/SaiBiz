# Component specifications

Format per component: **Purpose · Visual · Variants · States · Interaction · A11y · Usage · Consistency.** ✅ = extracted exactly from source (`src/ui/*`); ⬜ = recommended spec built from the same tokens (not in source).

---
## Text ✅
- **Purpose** single typographic entry point. **Visual** see `personal-design-system/typography.md`. **Variants** `display|title|headline|body|bodyStrong|label|caption|overline`; `tone` `default|muted|subtle|primary|negative|positive|warning|inverse`; `color` override (only for on-hero/on-fill text); `tabular`; `center`.
- **A11y** pass-through RN props; headers get `accessibilityRole="header"`. **Usage** never use raw `<Text>`; **Consistency** no fontSize/family in screens.

## Card ✅
- bg `surface`, border hairline `border`, r16, padding 16 (or none), gap 12, `elevation.card`. Pressable form: `role=button`, pressed opacity .85, needs `accessibilityLabel` (composed from title + detail). Use `padded={false}` + own rows for lists. Never nest cards.

## Button ✅
| Variant | bg | fg |
|---|---|---|
| primary | `primary` | `onPrimary` |
| secondary | `surfaceAlt` | `text` |
| ghost | transparent | `primary` |
| danger | `negativeSoft` | `negative` |
- Size lg min-h 52 (default, full-width in forms) / md 42 (inline, empty-state CTA). r12, padding-x 20, row gap 8, optional leading icon 18, label `bodyStrong`.
- States: pressed .85; disabled/loading .45 and non-pressable; loading shows `ActivityIndicator` in fg colour (width stable). `accessibilityState {disabled, busy}`.
- Interaction: primary fires light impact haptic. Use ≤1 primary per screen/sheet; destructive confirms via dialog; secondary for "Save" in non-final cards.

## IconButton ✅
- Round `size` 40 (36 compact, 32 plain list-actions), `variant soft` (`surfaceAlt`) / `plain` / `primary`; icon = 48% of size; hitSlop 6; pressed .7. **`label` prop mandatory** (a11y). Use for header actions, row actions, clear/send in inputs; toggled state = switch variant to `primary` and change label.

## IconBadge ✅
- Square r = size×.32, bg = colour@12% (or solid colour with white icon), icon size×.5. Sizes 34/36/40/44/48/56. Used as leading visual in rows, tiles, empty states, settings.

## Chip ✅
- pill, border 1, padding 8×12, icon 15, label `label`. Unselected: `surface` + `border`; selected: `primarySoft` + `primary` border + primary text. Selection haptic. Wrap in a flex-wrap row gap 8. Use for filters, presets, suggestions. **Gap**: no a11y role differentiation between single-select (radio) and toggle — add `role=radio`/`checkbox` accordingly.

## Segmented (Tabs) ✅
- Track `surfaceAlt` r12 padding 3; items flex 1 centred, padding-y 9, r9; selected = `surface` + card elevation, label colour `text` (or per-option colour); unselected `textMuted`. `role=tablist/tab` with `selected`. 2–4 options only; labels short; use for view switching within a screen (not app navigation).

## TextField ✅
- Label (`caption/muted`) · box (`surface`, border 1 `border`, r12, min-h 50, padding-x 14, row gap 8) · optional prefix text · `TextInput` 16/400 · helper or error beneath (error wins, negative tone, border → `negative`). `large` variant: min-h 72, input 32/700 −0.5 for amounts. Placeholder `textSubtle`. `accessibilityLabel` defaults to `label`. Right-aligned numeric inputs for numbers in dense forms **[pattern in loan form, inline]**.

## Date/Time field ✅
- Looks like TextField: leading calendar icon 18, value `body`, trailing chevron-down. Android → imperative native dialog; iOS → inline picker toggled under the field. Quick-pick chips "Today / Yesterday" under date. Max date supported. Label includes current value for a11y ("Date: 12 Mar. Change date").

## ListRow ✅
- Row min-h 56, padding-y 10, gap 12; leading node; text column (`bodyStrong` 1 line + `caption/muted` 1 line); trailing node; optional chevron 18 `textSubtle`; `destructive` tints title `negative`. Pressable pressed .6; static if no `onPress`. Put inside `Card padded={false}` with `Divider inset`.

## Pill (Badge) ✅
- `caption` 600 on soft bg, pad 3×8, pill, `alignSelf flex-start`. Tones success/warning/danger/neutral. Use for status only; text must carry meaning (not colour alone).

## ProgressBar ✅ · Skeleton ✅ · EmptyState ✅ · Fab ✅
- **ProgressBar**: track `surfaceAlt`, fill `primary`, h6 pill; clamps 0–1; `progressbar` role.
- **Skeleton**: `surfaceAlt` block, opacity loop .5→1→.5 (700 ms each, native driver); mimic final layout sizes (h44 rows, h40 hero value).
- **EmptyState**: centred, padding-y 32; 56 r18 `primarySoft` badge w/ 26 primary icon; `headline` title; `muted` message; optional md primary CTA. Copy: say what goes here + how to add; vary for "filtered/no results".
- **Fab**: 60 circle, `primary`, `raised`, right 20, bottom = tab inset + 16, icon 26 stroke 2.4, pressed scale .95, medium impact haptic, `label` required. One per screen.

## Sheet (bottom sheet / dialog) ✅
- Modal transparent, scrim `overlay` (tap closes), slide on phone, fade on wide. Sheet bg `background`, top radius 22, max-h 85%, handle 40×4 `borderStrong`, header row (headline title flex + 36 close IconButton), scrollable content padding-x 16 gap 12, bottom padding = safe-area + 16; keyboard-aware (`KeyboardAvoidingView padding`). Wide ≥768: centred dialog max 560, max-h 80%, radius 22, raised, no handle. `accessibilityViewIsModal`; `onRequestClose` closes (Android back). Contents: optional `caption/muted` explainer then rows/chips/form. Don't stack sheets.

## Toast ✅
- Dark inverse bar (`#14201E`, white text; icon tinted `#7EE2C9` success/info, `#FF8A8C` error), r12, pad 12×16, max 520, `raised`, fade 180 ms. Position bottom (above tab bar + safe area) or top (e.g. "Refreshed"). Auto-dismiss 3.5 s; with action ("Undo", `bodyStrong` accent) 8 s. `accessibilityRole=alert`, `liveRegion=polite`. Single toast at a time (new replaces old). Provider at root; `useToast()` throws outside provider. *Note: toast colours are hard-coded in source (see inconsistencies) — in new projects expose them as `toast*` tokens.*

## Donut ✅
- SVG circles, rotate −90°, track `surfaceAlt`, stroke width = thickness, arc gaps 3, centre children. Size 128 (card) / 168 (full). Provide legend + a11y labels on legend rows.

## ErrorFallback / ScreenErrorBoundary ✅
- Centred column: 40 negative icon, `title` "Something went wrong", muted reassurance ("Your data is safe…"), stretch primary "Try again". Boundary sits **inside** providers so retry doesn't unmount shared state; route-level boundary is last resort.

---
## Dropdown / Select 🟡
Mobile pattern: field-looking `Pressable` (same box as TextField, trailing chevron-down, value or placeholder) → `Sheet` listing `ListRow`s with trailing check on selected; select = commit + close. ≤6 options → `Chip` row or `Segmented` instead. Desktop web **[Recommended]**: popover menu anchored to field, same row styling, keyboard arrows/Enter/Esc, `role=listbox`.

## Search bar 🟡
Row (`surface`, border 1, r12, pad-x 12) → leading icon 18 → input 15 → trailing clear (appears when non-empty) → optional mode/filter `IconButton`s (primary when active). Debounce 250 ms. `returnKeyType=search`. Recent/suggestions as chips below.

## Dialog / Confirm 🟡
Use platform `Alert`: title = question, message = consequence, buttons `[Cancel(cancel), Action(destructive|default)]`. For anything needing input or rich content use `Sheet`. **[Recommended]** wrap in `confirm({title,message,destructive,confirmLabel})` helper to remove 100+ ad-hoc `Alert.alert` call sites' drift.

## Switch 🟡
Native switch; track on `primary`, off `borderStrong`, thumb white; always inside `SwitchRow` (row-wide tap target); `accessibilityLabel` = title.

## Table ⬜ (desktop/web/tablet)
Header row `overline/muted` on `background`, sticky; rows min-h 48, `surface`, hairline dividers, hover `surfaceAlt`, selected `primarySoft`; numeric columns right-aligned `tabular`; sortable header with chevron + `aria-sort`; empty → `EmptyState` in body; loading → 5 skeleton rows; row actions = `IconButton`s revealed on hover/focus; on phones collapse to `ListRow`s.

## Tooltip ⬜
Mobile: avoid; use `caption/muted` helper text. Web: dark inverse bubble like Toast (r8, `label` 13, pad 6×10), 400 ms delay, show on focus too, `role=tooltip` + `aria-describedby`, never contain essential info or actions.

## Sidebar ⬜ (web/desktop; iOS iPad via native tabs `sidebarAdaptable`)
Width 240 (72 collapsed), bg `surface`, right hairline; items = `ListRow`-like 44 h, r12, icon 20 + label `label`; selected = `primarySoft` bg + `primary` text/icon; section overline headings; footer = profile row. Replaces bottom tabs ≥1024.

## Navigation bar / Header ✅
See `application-navigation`.
