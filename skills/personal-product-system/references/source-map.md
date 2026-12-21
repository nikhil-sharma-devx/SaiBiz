# Source map (where each pattern was extracted from)

Paths relative to the source app root. Use to verify claims; the source is the single source of truth.

| Topic | Files |
|---|---|
| Tokens (colour, space, radius, type, elevation, constants) | `src/ui/theme.ts` |
| Accents, dynamic colour | `src/features/theme/accents.ts`, `dynamic-colors*.ts`, `theme-preference.ts`, `src/hooks/use-color-scheme.ts` |
| Colour utilities | `src/ui/color.ts` |
| Primitives (Text, Money, Screen, ScreenHeader, Card, SectionHeader, Divider, IconBadge, IconButton, Button, Chip, Segmented, TextField, ListRow, ProgressBar, Pill, EmptyState, Skeleton, Fab) | `src/ui/primitives.tsx` |
| Sheet/dialog, toast, pull-to-refresh, keyboard, discard guard, error boundary, donut, date/time fields, icons, layout constants | `src/ui/sheet.tsx`, `toast.tsx`, `pull-refresh.tsx`, `keyboard-view.tsx`, `use-discard-guard.ts`, `screen-error-boundary.tsx`, `donut.tsx`, `date-field.tsx`, `time-field.tsx`, `icon.tsx`, `layout.ts` |
| Dashboard | `src/app/(tabs)/index.tsx`, `features/home/*`, `features/insights/ui.tsx` (Columns, Stat, Sparkbars, TargetMeter), `app/home-layout.tsx` |
| Activity list + search + filters | `src/app/(tabs)/transactions.tsx` |
| Settings & profile | `src/app/(tabs)/settings.tsx`, `app/profile.tsx`, `features/settings/*`, `features/privacy/*`, `features/lock/app-lock.tsx`, `features/auth/*` |
| Navigation | `src/app/_layout.tsx`, `(tabs)/_layout.tsx`, `tools/_layout.tsx` |
| Onboarding | `src/app/onboarding.tsx` |
| Plan tab (segmented sub-views) | `src/app/(tabs)/budgets.tsx` |
| Post-save feedback / entry checks | `features/quick-add/after-save.ts`, `features/insights/entry-check.ts` |
| Data layer | `src/db/*`, `src/lib/use-live-query.ts`, `src/db/changes.ts`, `src/sync/*` |
| Architecture & tooling | `package.json` (scripts, jest), `tsconfig.json` (`@/*`), `eslint.config.js`, `AGENTS.md`, `README.md` |

## Not inspected in depth (sampled only)
Individual tool screens (`app/tools/*`), reports/year-review/cash-flow visuals, import flow, voice sheet, widget, wealth tabs. They follow the same primitives; patterns that only appear there (calendar grid, voice sheet) were intentionally left out of the skills rather than guessed.
