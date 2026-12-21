---
name: product-quality-review
description: Pre-completion review gate for any new or changed screen/feature — checks token usage, spacing, typography, colour, component reuse, navigation, responsive, accessibility, loading/empty/error/success states, feedback, hardcoded values, duplicates, over-engineering and polish, then reports findings by severity. Use before declaring any UI work done, when reviewing a PR, or when a screen looks like a different developer made it.
---

# Product Quality & UI Consistency Review

Goal: **a new screen is indistinguishable from the rest of the product.** Run this at the end of every UI task, and before saying "done".

## Procedure
1. **Scope**: list changed/added UI files (`git diff --name-only`, or the files just written).
2. **Mechanical scan** (grep; fast, objective) — run the commands in `references/review-checklist.md → Mechanical scan`. Any hit in a *screen* file (not the theme/ui kit) is a finding.
3. **Visual/structural review** against the checklist below; open the screen in light **and** dark, narrow phone and ≥768 wide if the project supports it.
4. **State review**: force loading, empty, error, offline, long-text, large-number, hidden-value (privacy) states.
5. **Accessibility pass**: every pressable has role+label; icon-only buttons labelled; selection not colour-only; contrast; targets ≥44 effective; screen-reader order.
6. **Simplicity pass**: delete anything not needed (extra wrappers, one-off components duplicating a primitive, speculative props, animation without purpose).
7. **Run project gates**: typecheck, lint, tests (`npx tsc --noEmit`, `npx expo lint`, `npm test` in Expo projects).
8. **Report** using the format below. Fix Blockers/Majors yourself unless the user asked for review-only.

## Checklist (summary; details in reference)
| Area | Pass condition |
|---|---|
| Tokens | No hex/rgb, no raw fontSize/family, no magic radius/gap/padding outside the scale; colours via theme roles |
| Spacing | Gutter 16, section gap 16, card padding 16, row min-h 56; aligned left edges; consistent dividers (inset matches leading badge) |
| Typography | Only `Text` variants/tones; sentence case; tabular numerics; titles have header role; truncation set |
| Colour | Semantic use; status = colour + icon/text; works in dark; no new accent hue |
| Components | Reuses primitives; no second Button/Card/Chip/Switch wrapper; new component justified and placed in shared UI |
| Navigation | Right pattern (tab/push/modal); standard header; back works; params/deep link; discard guard on forms |
| Responsive | Wide: centred ≤1040, two-column where dashboard; sheets → dialog; no clipped text at 320 px width |
| Accessibility | Role/label/state; ≥44 targets; contrast; live region for toasts; modal semantics |
| States | Skeleton / EmptyState / inline error / offline fallback / disabled-with-reason / success feedback |
| Feedback | Right rung of the ladder; Undo for reversible; haptic only per policy; copy is calm & specific |
| Data | Money/dates formatted via shared helpers; no logic in JSX; live query used; no SQL in screen |
| Simplicity | No dead props/branches; no duplicated logic; file < ~400 lines or split by section |
| Polish | Pressed states, no layout shift on loading, keyboard doesn't cover inputs, safe areas, no flicker on param change |

## Severity
- **Blocker**: broken a11y (unlabelled icon button), hardcoded colour breaking dark mode, crash/blank state, data-loss risk without confirm/undo.
- **Major**: inconsistent component/spacing/type, missing empty/error/loading state, new duplicate primitive, wrong navigation pattern.
- **Minor**: small spacing drift, copy tone, missing hitSlop, unused style.
- **Suggestion**: optional improvements (label clearly as such).

## Report format
```
Product review — <screen/feature>
Verdict: PASS | PASS WITH FIXES | NEEDS WORK
Blockers: …  (file:line — what — fix)
Majors: …
Minors: …
Suggestions (optional): …
Checked: light/dark ✔  wide ✔  a11y ✔  states ✔  gates ✔(typecheck, lint, tests)
```
Be specific (`file:line`), show the token to use, never say "looks fine" without listing what was checked. If something couldn't be verified (no device, no screenshot), say so.

## Principles for judging
- **Consistency beats novelty.** Match the nearest existing screen unless the user asked for a redesign.
- **Fix the system, not the instance**: if three screens need the same fix, promote it to a primitive (and report it).
- **Existing inconsistencies are not precedent.** `personal-product-system/references/finora-inconsistencies.md` lists known drift (e.g. toast hard-coded colours, repeated header options) — don't copy them.

Works with: `code-quality`, `code-review-engineering`, `frontend-engineering`, `emil-design-eng`. This skill adds the *product-consistency* lens; use those for logic/security review.

Reference: `references/review-checklist.md` (full checklist + grep commands).
