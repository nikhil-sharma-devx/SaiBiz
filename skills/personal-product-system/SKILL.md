---
name: personal-product-system
description: Master entry point for the developer's reusable product design + engineering system. Use when the user says "use my personal-product-system skill" or asks to build/extend/restyle an app, screen, dashboard, settings page, or component set in their signature style. Routes to the 8 specialist skills (design system, dashboard, settings/profile, UI components, navigation, UX interactions, architecture, quality review), adapts them to the project's domain, platform and brand, and finishes with a consistency review.
---

# Personal Product System (master)

One signature across all products: **calm, premium, minimal, token-driven, local-first, reversible, accessible.** Domain, brand colour and layout change per product; the system underneath does not.

Skills live in this `skills/` folder (project-local; **not** installed globally). Read the sibling `SKILL.md` when you need it — load only what the task requires.

## Step 0 — Discover the project (always)
Collect, from the repo and the user's request, before designing anything:
- **Domain & nouns** (what are "items", "people", "goals" here?) — never reuse another product's nouns.
- **Platform(s)**: mobile (iOS/Android), web, desktop. Check `package.json`/framework; for Expo read the SDK version and fetch matching docs first (APIs change per SDK — project `AGENTS.md` rule).
- **Brand**: accent colour(s), logo, font (default Inter), tone of voice. If none → pick one accent from the curated set in `personal-design-system`.
- **Existing code**: does a theme/UI kit/routes exist? If yes, **extend it** (don't overwrite); align it to the tokens only where asked.
- **Existing skills/plugins** available (see "Integration").

## Step 1 — Select skills

| If the task involves… | Use |
|---|---|
| Colours, fonts, spacing, theme, brand, dark mode | `personal-design-system` |
| Home/overview/analytics/summary screen | `premium-dashboard-design` (+ design system) |
| Settings, profile, account, privacy, preferences, logout/delete | `settings-profile-experience` |
| Any button/input/list/sheet/toast/empty-state/skeleton/chart tile | `reusable-ui-components` |
| App shell, tabs/sidebar, routes, modal vs push, safe area, responsive | `application-navigation` |
| Animations, haptics, loading, validation, errors, undo, a11y feel | `premium-ux-interactions` |
| Folder layout, state, data layer, services, tests, config | `scalable-app-architecture` |
| Finishing any UI work / reviewing a PR | `product-quality-review` (always last) |

New app from scratch → order: architecture → design system → navigation → components → (dashboard / settings) → UX → quality review.
New screen in existing app → nearest existing screen first → components → (dashboard/settings pattern) → UX → quality review.

## Step 2 — Adapt (don't clone)
1. **Keep invariant**: token structure & roles, type scale, spacing/radius scale, elevation approach, component anatomy, state coverage, interaction rules, layering.
2. **Change per product**: accent/hero colours (re-tint neutrals to the brand hue), font (keep scale), icon *content*, copy and nouns, section list and order, which hero metric, tab labels/count (≤5), optional features (privacy-hide, streaks, accent picker).
3. **Rename semantics**: `expense/income` → `negative/positive` (or domain terms mapped onto them); keep finance-only components out of other domains.
4. **Platform**: choose the concrete mapping (RN, web CSS/Tailwind, Flutter…) per the "Porting" notes in each skill; never import Expo/RN assumptions into a web-only project.
5. **Layout freedom**: the dashboard blocks and settings groups are a *vocabulary*; compose what the domain needs. Identical layouts across products are **not** a goal.
6. Clearly separate in your notes: *universal principle* vs *platform implementation* vs *product choice*.

## Step 3 — Build
- Reuse before creating (search the project's UI kit). Missing primitive → add it to the shared UI folder, then use it.
- Put theme/tokens in one module; screens consume only tokens.
- Every screen ships with loading, empty, error, success, offline (if relevant), light + dark, wide layout (if relevant), accessibility.
- Follow project rules (`AGENTS.md`/`CLAUDE.md`) over these skills if they conflict; tell the user about the conflict.

## Step 4 — Review (mandatory)
Run `product-quality-review` and report. Also run project gates (typecheck, lint, tests). Don't claim done with open Blockers/Majors.

## Integration with other installed skills (checked at creation: no "impeccable" skill present)
| Skill | How to combine |
|---|---|
| `emil-design-eng` | Micro-polish (press, hover, easing, popover origin) *within* this system's restraint |
| `expo:expo-animation`, `expo:expo-design-system`, `expo:expo-router`, `expo:expo-native-ui`, `expo:expo-overview` | Concrete Expo mechanics. Load `expo-overview` first on any Expo task; this system supplies *what* it should look like |
| `frontend-engineering` | Web frontend implementation rules (state placement, a11y, CWV). If an `impeccable` skill or `DESIGN.md` is present it handles design critique — feed it the tokens here |
| `dataviz` | Rich charts; start from this palette & tokens |
| `frontend-design`, `hallmark`, `hairline-*`, `astryx` | **Only if the user wants a distinct new identity.** Otherwise they would fight this system — don't use them to restyle |
| `code-quality`, `code-review-engineering`, `testing-engineering`, `error-handling`, `configuration-management`, `security-engineering`, `backend-*` | Engineering depth under `scalable-app-architecture` |
| `engineering-orchestrator` | Top-level routing for non-trivial engineering; this master handles the *product/UI* side |
Do not duplicate their guidance — link to them.

## Quick reference
- Palette roles: background · surface · surfaceAlt · border(+Strong) · text(+Muted/Subtle) · primary(+Pressed/Soft/On) · negative/positive/warning(+Soft) · overlay · hero(+Text/Muted)
- Space 2·4·8·12·16·20·24·32·48 · Radius 8·12·16·22·pill · Type display34/title24/headline17/body15/label14/caption12/overline11 (Inter)
- Targets: button 52/42, input 50, row 56, icon button 40, FAB 60; breakpoint 768, content ≤1040, dialog ≤560
- Feedback ladder: pressed → haptic → toast(+Undo) → inline → alert → error screen
- Layers: app → features → ui/domain/db/lib

## Reference files
- `references/adaptation-guide.md` — step-by-step brand/domain adaptation + example prompts
- `references/finora-inconsistencies.md` — known drift; **never copy these**
- `references/source-map.md` — where each pattern came from in the source app (for verification)

## Hard rules
- Never write Finora/product names, logos, credentials, personal data into a new product.
- Never claim a pattern exists in the source unless the skill marks it **[Implemented]**; mark additions **[Recommended]/[Optional]**.
- Don't modify the source app to satisfy these skills.
