# Inconsistencies found in the source app (Finora)

Found by grep/read on the current branch. **None were fixed** (extract-only brief). They're listed so new products don't inherit them. File paths are in the source project.

## A. Design-token leaks
| # | Finding | Evidence | Recommended fix (optional) |
|---|---|---|---|
| A1 | Toast uses hard-coded colours, not tokens | `ui/toast.tsx`: bg `#14201E`, text `#FFFFFF`, accents `#7EE2C9`/`#FF8A8C` | Add `toastBg/toastText/toastSuccess/toastError` tokens |
| A2 | Raw `fontSize` outside the type scale (15 occurrences) | `onboarding.tsx` lead 16/23; `profile.tsx` & `sign-in.tsx` code 28 (duplicated); `reports.tsx`/`year-review.tsx` monthLabel 11; `cash-flow.tsx`/`calendar-view.tsx` 10/13; `loan-form.tsx` 16; `transactions.tsx` searchInput 15 | Add `lead`, `code`, `micro` variants; use `caption`/`overline` |
| A3 | Font family as string literal | `profile.tsx`/`sign-in.tsx`: `'Inter_700Bold'`; `transactions.tsx`: `'Inter_400Regular'` | Use `fonts.*` |
| A4 | Radii outside scale | `18` (quick-action tile, empty-state badge, voice badge), `12` literal (`wealth/plan-tab.tsx`), `999` vs `radius.pill` (`smart-notifications-settings.tsx`), IconBadge radius = size×0.32 | Add `radius.tile = 18`, use `radius.md`, `radius.pill` |
| A5 | Alpha by string concatenation | `insights/ui.tsx` Sparkbars `${color}66` | Use `withAlpha()` |
| A6 | Hex literals in feature code | `life-goals.ts` (5), `family-logic.ts` (4), `family-repository.ts`, `share-card.tsx`, `components/finance.tsx TRANSFER_BADGE_COLOR`, home forecast strip `rgba(255,255,255,0.12)` | Most are data/categorical colours (acceptable); promote the on-hero tint to `heroSurface` token |
| A7 | Shadow colour not scheme-aware | `elevation.*` always `#0C1A17` | Fine (hairline border covers dark); note only |
| A8 | Negative-margin hack | `SectionHeader` `marginBottom: -space.xs` | Replace by consistent section gap |
| A9 | Magic number in toast offset | `+ 64` in bottom offset (`toast.tsx`) | Derive from FAB size + gap |

## B. Component duplication / drift
| # | Finding | Evidence |
|---|---|---|
| B1 | Native header options defined three times | `app/_layout.tsx` (`header`), `app/tools/_layout.tsx`, `features/insights/ui.tsx → ScreenTitle` |
| B2 | Raw `Switch` in 13 files with inconsistent props | track "off" = `borderStrong` in settings vs `border` in `profile.tsx`/`home-layout.tsx`; `thumbColor` only set in settings |
| B3 | `Group` and `SwitchRow` are private to `settings.tsx` but needed elsewhere | `settings.tsx:74,89` |
| B4 | Raw `Text`/`TextInput` bypassing kit | `transactions.tsx` (search `TextInput`), `loan-form.tsx`, `templates/quick-line-input.tsx` |
| B5 | Search bar is inline, not a component | `transactions.tsx` header block |
| B6 | Pressed feedback inconsistent | .85 Card/Button, .7 IconButton/tiles, .6 ListRow/AccentRow, scale .95 Fab; `Chip`/`Segmented` have none |
| B7 | Haptics only in ~5 files | `primitives.tsx` (Button primary, Chip, Segmented, Fab), voice, template strip, big-spend; none on IconButton, danger/secondary buttons, switches |
| B8 | Confirmation dialogs are ad-hoc native alerts | 108 `Alert.alert` call sites; no shared `confirm()` |
| B9 | Header patterns differ between tabs | Home: custom header w/ greeting; Activity: custom title row; Plan/Profile: `ScreenHeader` |
| B10 | Oversized route files | `(tabs)/index.tsx` 605 lines, `settings.tsx` 670, `transactions.tsx` 490 |

## C. Domain leakage into generic layer
- Palette role names `expense`/`income` and `Text tone="expense|income"` (finance semantics in the primitive layer).
- `Money` primitive imports finance types and privacy provider (lives in generic `ui/primitives.tsx`).
- `ui/primitives.tsx` header comment & toast copy mention the product.
→ In new projects: `negative/positive`, put `Money`-like components in `components/<domain>.tsx`.

## D. Accessibility gaps
- `Chip` always `role=button` even when single-select (should be radio) or toggle.
- No reduce-motion handling for skeleton/toast animation.
- Compact `IconButton` sizes 32/36 < 44 (rely on hitSlop 6 → effective 44/48 only for 36+; 32 → 44 exactly).
- Contrast ratios of accents not machine-verified in repo (helper `contrastRatio` exists but unused for tests).
- `Sparkbars`/charts hidden from AT without a text alternative in some places.

## E. Motion / platform
- `react-native-reanimated` + `gesture-handler` are dependencies but no file imports Reanimated; all motion is RN `Animated` (3 files). Not wrong, but undocumented intent.
- App is Android-first (README); iOS/web branches exist but desktop navigation (sidebar/top-nav) is not implemented.
- Settings footer/titles reference the product by name (expected; just parameterise).

## F. Repo hygiene (not UI)
- Service-account/credential JSON files sit in the project root. Verified **git-ignored and untracked** (`.gitignore` lines 55, 62–67), so OK — but keep them out of any skill/doc. Nothing from them was read or copied into these skills.
