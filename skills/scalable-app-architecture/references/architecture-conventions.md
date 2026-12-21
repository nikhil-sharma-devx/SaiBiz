# Architecture conventions — templates & checklists

## Reference tree (generic names)
```
src/
  app/                 routes only
  ui/                  theme.ts color.ts layout.ts primitives.tsx sheet.tsx toast.tsx icon.tsx pull-refresh.tsx
                       keyboard-view.tsx screen-error-boundary.tsx use-discard-guard.ts date-field.tsx time-field.tsx donut.tsx
  components/          <domain>.tsx    domain-flavoured shared components
  domain/              pure logic + types.ts + __tests__/
  db/                  migrations.ts migrations-vNN.ts repository.ts <area>-repository.ts changes.ts ids.ts __tests__/
  features/<name>/     <name>.ts  use-<name>.ts  <name>-section.tsx  <name>-repository.ts  __tests__/
  lib/                 backend client, use-live-query.ts
  sync/                engine + provider
  hooks/               use-color-scheme.ts …
  constants/           links.ts
  test-utils/          in-memory DB helper
```

## "Where does this go?" decision list
1. Pure computation / rules / parsing → `domain/`.
2. Reads/writes persistent data → `db/` (shared) or `features/x/x-repository.ts` (feature-private).
3. Visual primitive with no business meaning → `ui/`.
4. Visual piece used by ≥2 screens with business meaning → `components/<domain>.tsx`.
5. Visual piece used by one feature → `features/x/`.
6. Screen → `app/` composition only.
7. Cross-cutting runtime behaviour (notifications, widgets, schedulers) → `features/x/` + a headless component mounted in the root layout.

## Feature template
```
features/<name>/
  <name>.ts              pure helpers/types (testable)
  <name>-repository.ts   SQL for this feature
  use-<name>-data.ts     hook: useLiveQuery → view-model
  <name>-card.tsx        presentational, takes data via props
  __tests__/<name>.test.ts
```

## Repository function conventions
- Signature `(db, ...args)`; returns domain types; throws on failure; emits `emitLocalChange()` after writes; uses soft delete (`deleted_at`) and sets `updated_at`.
- Provide `restoreX` alongside `deleteX` when UI offers Undo.
- Test with in-memory DB helper.

## Settings keys & parsers
```ts
export const FOO_KEY = 'foo';                    // one exported constant, shared by provider & feature
export const parseFoo = (v: string|null): Foo => KNOWN.includes(v as Foo) ? (v as Foo) : DEFAULT;
```

## Headless watcher pattern
`function XScheduler(){ useEffect(()=>{ schedule(); }, [deps]); return null; }` mounted under providers in the root layout; background tasks defined at module import time when the platform requires it.

## Review checklist (architecture)
- [ ] No SQL / fetch inside `app/` or `ui/`.
- [ ] Domain functions pure + tested; clock injected.
- [ ] No feature importing another feature's internals.
- [ ] New persisted setting has key constant + parser + default.
- [ ] New table: id/created/updated/deleted columns, migration appended, repo + tests.
- [ ] Side-effects after save are non-throwing and in one shared function.
- [ ] Secrets only server-side or public-by-design env; nothing sensitive committed.
- [ ] typecheck + lint + tests pass.

## Known structural debts in the source (do not copy) — see `../../personal-product-system/references/finora-inconsistencies.md`
Duplicated header options; private `Group`/`SwitchRow` in settings; finance logic in generic `Money`; very large route files (Home 605 lines, Settings 670) that could be split into section components.
