---
name: scalable-app-architecture
description: Stack-adaptable architecture conventions — layered src/ (app routes, ui kit, domain pure logic, db/repositories, features, lib, sync), feature folders with co-located tests, pure-domain-first testing, local-first data with soft-delete and change events, context+store state, error boundaries, naming, config/secrets handling. Use when scaffolding a project, placing new code, adding a feature, or reviewing structure/maintainability. Not tied to Expo — principles port to any stack.
---

# Scalable App Architecture

Derived from a ~500-file TypeScript app (Expo Router, SQLite, Supabase). The **principles** are portable; the Expo-specific folder names are one concrete mapping.

## Layering (dependency direction ↓ only) [Implemented]
```
app/ (routes: composition only)
  → features/<feature>/ (screens' logic, feature components, hooks, feature repos, feature tests)
      → ui/ (design-system primitives; knows only theme + tiny hooks)
      → domain/ (pure functions & types: no I/O, no framework, no globals)
      → db/ (schema, migrations, repositories = all SQL; returns domain types)
      → lib/ (thin adapters: backend client, generic hooks)
  sync/ (cross-cutting engine; listens to db change events)
components/ (shared *domain-flavoured* components built from ui/)
constants/ hooks/ test-utils/ import/ (self-contained subsystem with its own types)
```
- **Route files stay thin**: fetch via a hook, derive view-model, render primitives. Anything reusable or testable moves to `features/` or `domain/`.
- **`domain/` is pure** (money, dates, recurrence, budgets, parsing, NL query…): unit-tested exhaustively without mocks — highest test ROI. UI never contains arithmetic that matters.
- **`db/` owns SQL.** Rows (`snake_case`) mapped to domain objects (`camelCase`) at the boundary (`toX(row)`); no SQL strings in screens.
- **Feature folders** hold `*.ts` logic, `*.tsx` components, `use-*.ts` hooks, `__tests__/` beside them. A feature may import `ui`, `domain`, `db`, `lib`; features don't import each other's internals — share via `domain`/`components` or an explicit exported function.

## State management [Implemented]
| Kind | Tool |
|---|---|
| Server/DB-derived | `useLiveQuery(load, deps)` — loads on focus + on global change events, stale-safe |
| App-wide preferences | Context providers (Settings, Privacy, Auth, Sync, Toast), values + async setters |
| Needed outside React tree (theme) | module-level store + `useSyncExternalStore` |
| Screen UI state | `useState`; derived with `useMemo`; URL params for shareable/deep-linkable state |
| Persisted prefs | key/value `settings` table + typed parsers with defaults |
No global state library was needed; add one only when cross-screen derived state hurts.

## Data & sync principles [Implemented]
- Local-first; works offline; UUID text ids; every row has `created_at, updated_at, deleted_at` (soft delete → undo + sync-friendly).
- Money stored as integer minor units; formatting only at the edge. Dates as ISO strings in a dedicated `dates` module; "today" is injectable for tests.
- Versioned, append-only migrations (`migrations-vNN.ts` + central runner); never edit shipped migrations.
- Change bus (`emitLocalChange / onLocalChange`) decouples writes from sync, widgets, live queries.
- Last-write-wins by `updated_at` enforced server-side; dirty flags on rows.

## Service / API integration [Implemented]
Thin client in `lib/`; auth in a provider; calls wrapped in feature functions that return typed results or throw `Error`; edge functions for secrets (API keys **never** ship in the client); UI catches at the call-site and converts to toast/alert/inline error. **Optimistic then persist**, with timeouts. Keep third-party SDKs behind one module so they can be swapped.

## Error handling [Implemented]
- Two-level boundary: in-provider `ScreenErrorBoundary` (retry remounts screens only) + route-level fallback (last resort).
- `try/catch` at feature call-sites; `unknown` narrowed with `e instanceof Error ? e.message : String(e)`.
- Non-essential side-effects (feedback, analytics, notifications) **must never throw into the main path** (`afterSave` swallows + `console.warn`).
- Defensive parsers (`parseX(value) → default`) for anything read from storage/network.

## Naming & files [Implemented]
- Files `kebab-case`; components `PascalCase` exports; hooks `useX` in `use-x.ts`; repositories `*-repository.ts`; tests `__tests__/<unit>.test.ts`; platform splits `.android.ts / .web.ts`; setting keys as exported `UPPER_SNAKE` constants.
- Types co-located with their module; shared domain types in `domain/types.ts`.
- Path alias `@/*` → `src/*`; no deep relative `../../..`.
- Barrel-free: import from the exact file.
- Comments explain *why* and invariants (doc-comment on every exported unit).

## Config & secrets [Implemented]
Public client keys in `.env` (committed only if public by design); private keys in server-side function secrets; README table "where secrets live". Constants (URLs, emails, limits) in `constants/` or the owning feature. Feature flags as a single boolean module (`BILLING_ENABLED`). **Never commit service-account JSON/credentials** — the source repo root contains such files; keep them git-ignored and out of any shared skill/doc.

## Performance [Implemented]
Per-icon imports; memoised palette; `useMemo` on derived lists; `SectionList`/virtualised lists for long data; debounce input; cancel stale async work; native driver animations; avoid re-render storms by splitting providers; keep heavy parsing (import/OCR) off the render path.

## Testing [Implemented]
Jest (`jest-expo`), tests beside code, strongest on `domain/` and repositories (in-memory SQLite helper in `test-utils/`), plus scheduling/notification logic. UI tests are minimal. **[Recommended]** add a11y/contrast token test.

## Tooling gates [Implemented]
`npm run typecheck` (strict TS), `expo lint`, `jest`; run all before declaring done. Use SDK-aware installers (`expo install`), check versioned docs — APIs change per release.

## Adapting to other stacks
| Concept | Web React/Next | Flutter | Native |
|---|---|---|---|
| ui/ | design-system package | `widgets/ui` | shared views |
| domain/ | pure TS package | `domain/` pure Dart | pure Swift/Kotlin |
| db/ | server repos / ORM | `data/` | `Data/` |
| features/ | route-colocated modules | `features/` | modules |
Keep: pure domain, thin routes, repo boundary, soft-delete, change bus, defensive parsers, error boundaries.

References: `references/architecture-conventions.md` (tree, templates, checklists). Pair with global `backend-engineering`, `frontend-engineering`, `error-handling`, `testing-engineering`, `configuration-management` skills when working on those layers.
