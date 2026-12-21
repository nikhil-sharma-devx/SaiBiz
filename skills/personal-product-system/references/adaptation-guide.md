# Adaptation guide

## 1. Brand swap in 10 minutes
1. Choose accent hue. Light primary ≈ Tailwind 600–700 level; dark primary ≈ 300–400 level; `primaryPressed` = one step darker (light) / lighter (dark); `primarySoft` light ≈ 100–150 tint, dark ≈ 10–15% of the primary over `background`; `onPrimary` white (light) / very dark primary-tinted (dark); `hero` light = primary (or one step darker), dark = deep 20–25%-lightness tone.
2. Tint neutrals: keep lightness steps from `design-tokens.json`, shift hue toward brand with chroma ≤ 4%.
3. Verify contrast: text/background ≥ 4.5, `onPrimary`/`primary` ≥ 4.5, `heroText`/`hero` ≥ 4.5, `textSubtle` ≥ 3 (placeholder only).
4. Keep status colours (negative/positive/warning) unless they clash with the accent hue (e.g. a red brand → shift negative toward pink-red and rely on icons).
5. Font: swap family if branded; keep the 8-step scale, weights 400/500/600/700 and the negative tracking on display/title.

## 2. Domain swap
Write a 6-line noun map before coding:
```
item = <…>   collection = <…>   hero metric = <…>   period = <…>   primary action = <…>   status words = <…>
```
Then fill the dashboard blocks (see mapping table in `premium-dashboard-design`) and settings groups (drop/add rows relevant to the domain: e.g. healthcare adds "Units", "Emergency contact"; education adds "Study reminders").
Rename tone roles; keep finance-only things (currency, signed amounts) out unless the domain has money.

## 3. Platform swap
| Need | RN/Expo (source) | Web | Flutter/Native |
|---|---|---|---|
| Tokens | TS object + `useTheme()` | CSS vars / Tailwind theme | ThemeData / Asset catalog |
| Safe area | `react-native-safe-area-context` | `env(safe-area-inset-*)` | built-in |
| Sheet | `Modal` slide | `<dialog>` / drawer | `showModalBottomSheet` |
| Haptics | `expo-haptics` | none | platform haptics |
| Tabs | native tabs | top nav / sidebar | `NavigationBar` |
Universal principles (hierarchy, states, feedback ladder, layering) are unchanged.

## 4. Greenfield order of work
1. Scaffold folders (architecture skill) & tokens module.
2. Primitives (`Text, Card, Button, IconButton, Chip, Segmented, TextField, ListRow, Pill, Skeleton, EmptyState, Sheet, Toast, Screen`).
3. App shell + auth/onboarding gates.
4. First dashboard + one list + one form + settings.
5. Quality review pass; extract any repeated pattern.

## 5. Example prompts (copy/paste)

**Whole app, different domain**
> Use my personal-product-system skill to build a patient-appointment app for a physiotherapy clinic (Expo, iOS+Android). Brand accent: deep blue. Tabs: Today, Patients, Schedule, Messages, Profile. Start with the shell, tokens, and the Today dashboard.

**Web admin**
> Use my personal-product-system skill to develop a React + Tailwind admin dashboard for a school timetable system. Use the design tokens, dashboard patterns with a left sidebar at ≥1024, and tables. Finish with the product-quality-review.

**Single screen**
> Using personal-design-system and reusable-ui-components, add a "Study streak" screen to this app. Match the nearest existing screen; include loading/empty/error states and dark mode.

**Settings only**
> Use settings-profile-experience to build Profile & Settings for this habit tracker: theme (system/light/dark + accent), reminders with permission recovery, export data, delete account with emailed code.

**Navigation**
> Use application-navigation to restructure this app into 5 tabs with modal create-forms, a standard header, and a tablet two-column layout.

**Review**
> Run product-quality-review on the files changed in this branch and fix Blockers and Majors.

**Architecture**
> Use scalable-app-architecture to set up the folders, data layer (local-first, soft delete) and test setup for a new inventory app.

**Brand variation**
> Use my personal-product-system skill. Product: meditation app, accent warm violet, calmer tone, no numbers-heavy hero — keep the system but use a "today's session" hero with progress ring.

## 6. How Claude Code finds these skills
These folders are **project-local** under `<repo>/skills/`. Claude Code auto-discovers project skills only in `.claude/skills/`, so in a session either (a) say "read `skills/personal-product-system/SKILL.md` and follow it", or (b) if you later want auto-discovery, copy/symlink the folders into `.claude/skills/` (project) — that was intentionally *not* done here.
