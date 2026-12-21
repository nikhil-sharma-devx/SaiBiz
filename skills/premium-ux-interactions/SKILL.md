---
name: premium-ux-interactions
description: Interaction philosophy for polished apps — restrained motion, selective haptics, pressed/selected states, skeleton loading, pull-to-refresh, toast-with-undo instead of confirm dialogs, form validation timing, discard guards, error recovery, progressive disclosure, accessibility and perceived performance. Use when adding any interaction, feedback, animation, validation, loading or error behaviour, or when a screen "feels off".
---

# Premium UX & Interaction

Polish here = **fast, calm, reversible, and explained**. The source app has very little animation on purpose: feedback is immediate, motion is small, and mistakes are undoable. Follow the same restraint.

Legend: **[Implemented]** source behaviour · **[Recommended]** extension consistent with the philosophy.

## 1. Feedback ladder (pick the lightest that works) [Implemented]
1. **Pressed/selected visual state** (instant).
2. **Haptic** (`selection` for toggles/chips/segments; `impact light` for primary buttons; `impact medium` for the FAB; never on scroll/list taps; always fire-and-forget).
3. **Toast** (3.5 s; 8 s with an action) for success of reversible/neutral actions — *"Saved", "Deleted · Undo"*. Info tone for "nothing to do"; error tone for soft failures with fallback ("Could not reach the cloud. Showing what is saved on this phone.").
4. **Inline message** (caption, negative tone) for validation next to the field.
5. **Alert dialog** only for destructive/irreversible confirmations or blocking errors that need a decision.
6. **Full-screen error fallback** only when a screen crashed, with "Try again".

## 2. Undo over confirm [Implemented]
Reversible actions (delete, repeat, skip) execute immediately and offer **Undo/Redo in the toast** (8 s). Soft-delete in data layer makes this trivial. Reserve confirm dialogs for truly irreversible ones (account deletion, sign-out data loss). Bonus gesture: shake-to-undo last entry within 15 s (disabled while a sheet is open to avoid false triggers) **[Optional]**.

## 3. Motion [Implemented: minimal]
| Where | Spec |
|---|---|
| Skeleton | opacity 0.5↔1, 700 ms each, `useNativeDriver` |
| Toast | opacity fade 180 ms in/out |
| Sheet | platform `slide` (phone) / `fade` (wide) |
| Fab press | scale .95 |
| Screen transitions | platform default; `animation:'none'` only for instant quick-entry overlays |
Rules: animate **opacity/transform only**; ≤ 200 ms for UI feedback; ≥ 500 ms only for ambient (skeleton); no bounce/spring on data; no parallax; no animation that delays input. Reanimated is installed but unused — introduce it only for gesture-driven or layout motion (use `expo-animation` skill) **[Recommended]**. Respect reduce-motion: skip loops/fades when enabled **[Recommended; not in source]**.

## 4. Pressed & selected states [Implemented]
Pressable: opacity .85 (cards/buttons) / .7 (icon buttons, tiles) / .6 (rows). Selected: tinted `primarySoft` fill + `primary` border/text (chips), raised white segment (segmented), check icon (lists), thicker ring (swatch). **Selection is never colour-only** — add icon/weight change. Disabled .45.

## 5. Loading & perceived performance [Implemented]
- Skeletons shaped like final content; never a blocking spinner for first paint.
- Local-first data: render from local store immediately, sync in background; screens re-query on focus and on a "local change" event (`useLiveQuery`) with stale-response discarding.
- Fonts gate: hold splash until fonts load; render nothing rather than flash fallback.
- Debounce search 250 ms; compute heavy lists in `useMemo`; per-icon imports; memoised palettes.
- Button spinners replace the label **in place** (no layout shift) and block double-submit.
- Timeouts on network-dependent UI (15 s → treat as offline and proceed).

## 6. Pull-to-refresh [Implemented]
Every scroll `Screen` has it by default: spinner in theme colours (`tint primary`, progress bg `surface`) → sync → reload all data → **top** toast "Refreshed · synced with cloud" (or error tone with graceful fallback). Screens with own refresh control override.

## 7. Forms & validation [Implemented]
- Validate continuously; **show errors only once touched or non-empty**; submit disabled while invalid with the reason visible (helper/error text).
- Error text states the fix ("Enter an amount greater than zero."), not the rule violation.
- Soft warnings (non-blocking) before saving odd data — duplicates, unusually large — as plain-language notes, user can proceed **[Implemented as "entry checks"]**.
- Discard guard on leave with unsaved input (`Keep editing` / `Discard`).
- Keyboard: correct `keyboardType`, `autoComplete` (e.g. `one-time-code`), `returnKeyType`, `autoCapitalize`, `maxLength`; sanitise input (digits only) on change.
- Post-save hook in **one place** so every entry path (full form, quick add, repeat) behaves identically.
- Post-save feedback never throws — it must not turn a successful save into an error.

## 8. Error recovery [Implemented]
Messages: what happened + data safe? + what to do. Never show raw error objects to end users except as the tail of a friendly sentence. Degrade: "Saved on this phone only…". Retry affordance always present. Error boundary inside providers so retry preserves state. Network failure ≠ data loss language.

## 9. Progressive disclosure [Implemented]
Dependent settings appear only when parent is on; advanced filters in a sheet; dashboard sections hideable; "See all/Details" links on summaries; quick-add first, full form second; hero shows one number, detail on tap; empty sections hidden.

## 10. Micro-interactions worth keeping
Double-tap title to hide sensitive numbers [Optional]; deep-link one-shot actions; inline confirm/skip buttons on due items; streak milestone appended to save toast; celebratory feedback only at milestones, never per action.

## 11. Accessibility baseline [Implemented unless noted]
Roles + labels on every pressable; `accessibilityState` for selected/disabled/busy/checked; header roles on titles; `accessibilityViewIsModal` on sheets; toast `alert` + polite live region; masked values announce "Amount hidden"; colour swatches have spoken names; decorative charts hidden from AT; progress has value; hitSlop on small targets. **[Recommended]** dynamic-type checks, reduce-motion, `radio` roles on single-select chips, focus order on web, 4.5:1 contrast check in CI using the colour helpers.

## 12. Don't
Auto-playing/looping decoration; full-screen spinners; modal-on-modal; toasts for errors that need action; confirm dialogs for reversible actions; haptics on every tap; animating layout properties; disabling a button without telling why.

Related: `emil-design-eng` (motion craft), `expo-animation` (Reanimated/gestures), `reusable-ui-components` (state specs). Detailed recipes: `references/ux-guidelines.md`.
