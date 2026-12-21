# UX recipes (code-level)

## Toast API
```ts
toast({ message: 'Deleted', action: { label: 'Undo', onPress: () => restore(id) } });   // 8 s
toast({ message: 'Nothing to export yet', tone: 'info' });
toast({ message: 'Refreshed', tone: 'success', position: 'top' });
```
Provider rules: one toast at a time; new one cancels previous timer; `useToast` throws outside provider; action press hides toast.

## Optimistic + undo
```ts
const result = await create(db, input);
toast({ message: saveMessage('Saved · ₹250', after), action: { label: 'Undo', onPress: () => void softDelete(db, result.id) } });
```
Soft delete + `emitLocalChange()` → every live query reloads.

## Live data hook contract
`useLiveQuery(load, deps)` → `{ data|undefined, error, loading, reload }`. Re-runs on focus and on global change events; generation counter drops stale responses; errors logged + surfaced as state. Screens render `data === undefined` as Skeleton.

## Validation timing
```tsx
const valid = amount > 0;
<TextField error={(touched || text !== '') && !valid ? 'Enter an amount greater than zero.' : null} />
<Button title="Save" disabled={!valid} loading={saving} onPress={save} />
```

## Discard guard
```ts
const allowLeave = useDiscardGuard(hasUnsavedInput);   // intercepts back/gesture/header
async function save() { await persist(); allowLeave(); router.back(); }
```

## Debounced search
```ts
const [text, setText] = useState(''); const [query, setQuery] = useState('');
useEffect(() => { const id = setTimeout(() => setQuery(text), 250); return () => clearTimeout(id); }, [text]);
```

## Pull-to-refresh composition
`usePullRefresh()` returns a `RefreshControl` already wired to: sync → `emitLocalChange()` → toast. `Screen` injects it by default.

## Haptics wrapper (recommended single helper)
```ts
export const tap = { select: () => Haptics.selectionAsync().catch(()=>{}),
                     light:  () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(()=>{}),
                     medium: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(()=>{}) };
```
Source calls Haptics directly in 5 files — centralise.

## Copy tone
Plain, calm, second person, no exclamation except milestones; state consequences ("It is removed from this phone; sign in again to get it back."); buttons are verbs ("Send code", "Keep editing"); empty states say how to start.

## Confirmation copy template
Title: "<Verb> <thing>?" · Body: what is lost + where + reversible? + next step · Buttons: `Cancel` / `<Verb>` (destructive).

## Reduced-motion guard [Recommended]
```ts
const reduce = useReducedMotion(); // AccessibilityInfo.isReduceMotionEnabled
if (!reduce) loop.start();
```
