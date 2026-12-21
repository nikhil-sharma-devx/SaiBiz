---
name: reusable-ui-components
description: Specs for the signature UI kit — Text, Card, Button, IconButton, Chip, Segmented, TextField, ListRow, Pill, IconBadge, ProgressBar, Skeleton, EmptyState, Fab, Sheet, Toast, Donut, date/time fields, error boundary — with variants, states, interaction, accessibility and consistency rules; also lists which requested components (tooltip, table, sidebar, dropdown) do NOT exist in the source and how to build them in-style. Use when creating, reusing or reviewing any UI component or form in any app.
---

# Reusable UI Components

**Rule zero: screens compose primitives; they never style raw platform views.** If a needed component is missing, add it to the shared UI folder first, then use it. All components read tokens from `personal-design-system` through one `useTheme()` hook.

Status legend: ✅ implemented in source · 🟡 implemented as a pattern/inline (not a shared component) · ⬜ not implemented (recommended spec, derived from the same tokens).

Full per-component specs: `references/component-specs.md`. Summary matrix:

| Component | Status | Variants | Key spec |
|---|---|---|---|
| Text | ✅ | variant ×8, tone ×8, `tabular`, `center` | single source of type; default a11y via props |
| Money/value | ✅ (domain) | signed, masked | tabular, hides when privacy on, a11y "Amount hidden" |
| Screen | ✅ | scroll / fixed, `tabBar`, `edges` | safe-area + keyboard + pull-to-refresh + wide column |
| ScreenHeader | ✅ | title, subtitle, right slot | `title` + `accessibilityRole=header` |
| Card | ✅ | padded/unpadded, pressable | r16, hairline border, card elevation |
| SectionHeader | ✅ | optional text action | overline/muted + `label/primary` action |
| Divider | ✅ | inset | hairline, `border` |
| Button | ✅ | primary · secondary · ghost · danger; lg 52 / md 42; icon; loading; disabled | r12; haptic on primary; busy+disabled a11y state |
| IconButton | ✅ | soft · plain · primary; size 32–40 | round, hitSlop 6, **label required** |
| IconBadge | ✅ | size, soft/solid | 12% tint, r=size×.32, icon=size×.5 |
| Chip | ✅ | selected/unselected, icon | pill, selected = primarySoft + primary border; selection haptic |
| Segmented (Tabs) | ✅ | n options, optional colour per option | track surfaceAlt r12 pad 3; selected = surface + card shadow; role tablist/tab |
| Pill (Badge) | ✅ | success · warning · danger · neutral | caption 600, soft bg |
| TextField | ✅ | label, helper, error, prefix, `large` | r12, 50 h; error = negative border + caption |
| DateField / TimeField | ✅ | quick-pick chips | native picker, field looks like input |
| ListRow | ✅ | leading, trailing, chevron, destructive | min-h 56; pressed .6 |
| ProgressBar | ✅ | colour, height | role progressbar with value |
| Skeleton | ✅ | h/w/radius | opacity pulse .5↔1, 700 ms, native driver |
| EmptyState | ✅ | icon, title, message, CTA | 56 badge, headline, muted, md button |
| Fab | ✅ | icon | 60 round primary, raised, scale .95, medium haptic |
| Sheet (modal/bottom sheet) | ✅ | phone sheet / wide dialog | handle, title+close, 85% max, keyboard-aware |
| Toast | ✅ | success · error · info; top/bottom; action | auto-dismiss 3.5 s / 8 s with action, live region |
| Donut chart | ✅ | size, thickness, centre | stroked arcs + gap |
| Sparkbars / TargetMeter / Stat | ✅ (feature-level) | | see dashboard skill |
| Error fallback / boundary | ✅ | | icon + title + reassurance + retry |
| Switch | 🟡 (raw RN, repeated) | | **Wrap once** as `SwitchRow` |
| Search bar | 🟡 (inline in list screen) | | spec in dashboard skill; extract |
| Dropdown / Select | 🟡 | = `ListRow`/field that opens `Sheet` with check rows | no popover menus on mobile |
| Dialog (confirm) | 🟡 | = native `Alert` (cancel + destructive) | |
| Navigation bar / header | ✅ | native tabs + native stack header | see `application-navigation` |
| Sidebar | 🟡 | iOS `sidebarAdaptable` tab bar only | web/desktop spec in nav skill |
| Table | ⬜ | | spec in component-specs |
| Tooltip | ⬜ | | spec in component-specs (use sparingly; mobile uses captions) |

## Consistency rules (apply to every component)
1. **Props, not styles**: variants/tones/sizes are enums; `style` is an escape hatch for layout only (margin/flex), never colour/type.
2. **Every interactive element**: `accessibilityRole`, `accessibilityLabel` (icon-only: mandatory), `accessibilityState` (selected/disabled/busy/checked), min 44 effective target (hitSlop to compensate).
3. **Every pressable gives feedback** (pressed opacity/scale). Selection changes fire `selection` haptic; primary actions `impact light`; FAB `impact medium`; errors/warnings (if used) `notification`. Haptic calls are fire-and-forget (`.catch(() => {})`).
4. **Disabled = 0.45 opacity + not focusable**; loading = spinner replaces label, button stays same size, `busy` state set.
5. **Colour comes from the theme object**, status from `*Soft` pairs.
6. **Controlled components** with typed `value/onChange`; generic `Segmented<T extends string>`.
7. **No domain logic in primitives.** Finance-specific wrappers (`Money`, `TransactionRow`, `CategoryBadge`) live in a separate `components/<domain>` file composed from primitives.
8. **Loading → Skeleton; none → EmptyState; failure → inline error or Toast**; never blank.
9. One component per job — before adding, search the UI folder (see `product-quality-review`).

## Form conventions [Implemented]
- `Screen` + `KeyboardView` (padding behaviour on both OS, offset by header height); `keyboardShouldPersistTaps="handled"`.
- Label above field (`caption/muted`), helper `caption/subtle`, error `caption/negative` replacing helper.
- Validate on change, but show errors only after `touched` or non-empty; primary button disabled until valid, with the reason visible.
- Large primary numeric field first when the form is about one number (72 h, 32/700).
- Unsaved-changes guard on leave; success → toast (with Undo when reversible) → `back`.
- Pickers (category/account/currency) = tappable field-looking row → `Sheet` with rows; selecting closes.

## Porting notes
Web: `<button>`, `<input>`, `<dialog>`; map `accessibilityRole` → semantic element/ARIA, `hitSlop` → padding, haptics → none, `Sheet` → modal dialog (centred ≤560) at ≥768. Keep token names identical.
