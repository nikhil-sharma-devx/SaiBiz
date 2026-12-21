# Typography (extracted)

Font: **Inter** (400 Regular, 500 Medium, 600 SemiBold, 700 Bold) via `@expo-google-fonts/inter`; app waits for fonts before first render (returns null + splash held). Web equivalent: Inter variable. System fallback is acceptable if brand differs — keep the *scale*.

| Variant | Weight | Size / Line | Letter-spacing | Use |
|---|---|---|---|---|
| display | 700 | 34 / 40 | −0.6 | Hero figure, welcome title |
| title | 700 | 24 / 30 | −0.3 | Screen title (tab header) |
| headline | 600 | 17 / 22 | −0.1 | Card heading, sheet title, native header title (17/600) |
| body | 400 | 15 / 21 | 0 | Paragraphs, descriptions |
| bodyStrong | 600 | 15 / 21 | 0 | Row titles, button labels, emphasised values |
| label | 500 | 14 / 19 | 0 | Chip text, secondary labels, tile titles |
| caption | 500 | 12 / 16 | 0 | Subtitles, helper/error text, field labels |
| overline | 600 | 11 / 14 | +0.8, UPPERCASE | Section headers |

Special cases in source: text input 16/400 (iOS no-zoom); large amount input 32/700 ls −0.5; OTP code 28/700 ls 10 centred (duplicated in 2 screens — should be a variant); tiny calendar/chart labels 10–11.

## Rules
- One `Text` component with `variant` + `tone` props; screens never set fontSize/fontFamily directly.
- Large sizes get negative tracking; uppercase gets positive tracking.
- Numbers: `fontVariant: ['tabular-nums']` (prop `tabular`) for money, counts, dates in lists, KPIs.
- Single-line numerics: `numberOfLines={1}` + `adjustsFontSizeToFit` on hero/KPI values.
- Titles `accessibilityRole="header"`. Respect OS font scaling; allow rows to grow (min-height, not fixed height).
- Truncate row titles/subtitles with `numberOfLines={1}`; full text on detail.
- Voice: sentence case everywhere ("Add expense", not "Add Expense"); overline is the only uppercase (done by style, not by typing caps).
- Measure: body copy ≤ ~65 characters wide on large screens → content column max 1040, forms 640.

## Hierarchy recipe
Screen: `caption/muted` context line above → `title` → content. Card: `headline` or `bodyStrong` heading → `caption/muted` support. KPI: `caption/muted` label → `headline`/`display` value tabular → `caption/subtle` hint.
