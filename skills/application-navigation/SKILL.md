---
name: application-navigation
description: App shell and navigation blueprint — file-based routing, 5-tab native bottom bar (iPad sidebar-adaptable), root stack with modal forms vs pushed header screens, standard header styling, safe areas, tab-bar insets, deep links/params, auth/onboarding gates, tablet and desktop adaptation. Use when creating an app shell, adding routes/screens, deciding modal vs push, or adapting layout across phone/tablet/web.
---

# Application Navigation & Layout

Source reference: Expo Router + native tabs (`src/app/_layout.tsx`, `(tabs)/_layout.tsx`, `tools/_layout.tsx`, `ui/layout.ts`, `ui/primitives.tsx → Screen`). Principles are universal; mechanics below are labelled by platform. Implementation specifics: `references/navigation-patterns.md`.

## Information architecture [Implemented]
- **5 top-level destinations max**, noun labels, each with filled icon: Home · Activity(list) · Accounts(entities) · Plan · Profile. Settings lives in the **Profile tab** (no separate gear). Overflow features → a "Tools/More" hub reachable from Home quick-actions, not extra tabs.
- Tab screens are **roots**: custom in-body header (`ScreenHeader`/title row) — no native header.
- Everything else is a **stack screen above the tabs** with one of two treatments:
  | Type | Use for | Presentation | Header |
  |---|---|---|---|
  | **Modal form** | create/edit one thing (`*-form`, `transaction`, `budget`) | `presentation: 'modal'` | native header, bg `background` |
  | **Pushed screen** | detail/list/report/settings sub-page | default push | native header, title set (empty for detail whose title is in-body) |
  | **Instant overlay** | ultra-quick entry sheets launched from widget/shortcut | `animation: 'none'`, no header | none |
  | **Onboarding** | first-run | `gestureEnabled: false` | none |
- **Gates** live in the tabs layout (not each screen): wait for auth/storage ready → `null`; not onboarded & not signed in → `Redirect` to onboarding; session lost → push sign-in once per launch (module flag); signed-in user never sees onboarding.

## Header standard [Implemented]
`headerShown true · headerShadowVisible false · headerStyle {background} · headerTitleStyle {Inter 600, 17} · headerTintColor text`; navigation `ThemeProvider` colours set from tokens (`primary, background, card=background, text, border`) so native chrome matches. Back = native back button/gesture; no custom back arrows. Detail screens set `title:''` and render their own `title` in the body. *(Duplicated in three places in source — define once.)*

## Bottom navigation [Implemented, native tabs]
- Native tabs; `labelVisibilityMode="labeled"` (always show labels — icons alone are ambiguous); bg `surface`; active indicator `primarySoft`; icon/label `textMuted` → `primary` when selected.
- Icons per platform (SF Symbol on iOS, Material on Android). Height constants: `TAB_BAR_INSET` iOS 50 / Android 80 → used for content bottom padding, FAB and toast offsets.
- Wide screens: `sidebarAdaptable` (iPad turns the tab bar into a sidebar).

## Screen shell [Implemented]
`Screen({scroll, tabBar, edges=['top'], contentStyle, refreshControl})`:
- `SafeAreaView` (edges `['top']` for tab roots; `[]` when a native header already consumes the top; add `'bottom'` for screens without tab bar & without scroll padding).
- Scroll: `KeyboardView` → `ScrollView` with gutter 16, top 8, gap 16, bottom = (tab inset) + 96, `keyboardShouldPersistTaps="handled"`, default pull-to-refresh.
- Wide (≥768): content column `maxWidth 1040` centred, gutter 24. Fixed (non-scroll) screens get the same max-width wrapper.
- Background always `background`.

## Navigation behaviours [Implemented]
- Typed `router.push/navigate/replace` with `pathname + params`; **params drive state** (`?categoryId=`, `?view=`, `?q=`) and screens adopt a new param by comparing to a `seenParam` state during render (no effect flicker).
- One-shot deep-link actions (`?quickCash=1`): consume then clear with `router.setParams({k: undefined})` plus a ref guard.
- `router.navigate` to switch tabs with filters; `push` for stacking; `dismissAll` after destructive account flows; `replace('/')` after onboarding.
- Back-with-unsaved-input → `usePreventRemove` discard dialog.
- Modals never open other modals; a sheet inside a modal is fine.
- Linking schemes: app scheme + `auth-callback` route for OAuth.

## Responsive & cross-platform
| Width | Shell | Content | Sheets |
|---|---|---|---|
| <768 phone | bottom tabs | 1 column, gutter 16 | bottom sheet |
| 768–1040 tablet | bottom tabs / iPad sidebar | centred ≤1040, **2 columns** for dashboards (`Columns`) | centred dialog ≤560 |
| ≥1024 desktop web **[Recommended]** | persistent left sidebar 240 (spec in `reusable-ui-components`), top bar for page actions | same column rules; tables | dialogs |
Source is Android-first, runs web via react-native-web; desktop sidebar/top-nav is **not implemented** — treat as recommended extension using same tokens.

## Top navigation / page headers
- Tab root header: `caption/muted` context → `title`; right = `IconButton` cluster (max 3). Keep action order stable across tabs (visibility toggle first).
- Pushed screens: native header only. Sub-tabs inside a screen = `Segmented`, not nested tab bars.

## Nested navigation rules
Max depth: Tab → List → Detail → Form(modal). Don't nest navigators inside tabs except the shared root stack; a feature hub (`tools/`) gets its own `Stack` layout with the standard header.

## Rules
1. One navigation pattern per level; tabs for destinations, push for drill-down, modal for create/edit.
2. All screens render inside `Screen`; no custom `SafeAreaView` per screen (onboarding is a documented exception).
3. Route files contain composition only; logic in `features/`.
4. Titles = sentence case, ≤ 2 words in tab labels.
5. Never hide primary navigation on scroll; FAB only on the main overview.
