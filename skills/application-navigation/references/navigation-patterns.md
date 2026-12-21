# Navigation patterns — implementation reference (Expo Router; adapt to other routers)

## Folder → route map
```
src/app/
  _layout.tsx            root: fonts gate, ThemeProvider, providers, ScreenErrorBoundary, <Stack> with per-screen options
  (tabs)/_layout.tsx     NativeTabs + gates (auth/onboarding)
  (tabs)/index.tsx …     5 tab roots
  <thing>-form.tsx       modal forms          (account-form, goal-form, …)
  <thing>/[id].tsx       detail (accounts/[id], people/[id])
  <hub>/_layout.tsx      own Stack with standard header (tools/)
  onboarding.tsx, sign-in.tsx, auth-callback.tsx
```
Non-route code lives outside `app/` (`features/`, `ui/`, `domain/`, `db/`).

## Root layout provider order (outer → inner)
`ThemeProvider(nav) → StatusBar → DB provider (runs migrations) → Settings → Privacy → Auth → Sync → Toast → AppLockGate → background watchers/schedulers (render null) → ScreenErrorBoundary → Stack`
Rationale: anything a screen can read must be above the boundary; toast above lock so messages work everywhere; schedulers are headless components.

## Shared option objects
```ts
const header = { headerShown: true, headerShadowVisible: false,
  headerStyle: { backgroundColor: t.background },
  headerTitleStyle: { fontFamily: fonts.semibold, fontSize: 17 }, headerTintColor: t.text };
const modal  = { ...header, presentation: 'modal' };
<Stack.Screen name="goal-form" options={modal} />
<Stack.Screen name="reports" options={{ ...header, title: 'Reports' }} />
<Stack.Screen name="add" options={{ headerShown: false, animation: 'none' }} />
```

## Tabs
```tsx
<NativeTabs sidebarAdaptable={wide} labelVisibilityMode="labeled" backgroundColor={t.surface}
  indicatorColor={t.primarySoft} labelStyle={{ default:{color:t.textMuted}, selected:{color:t.primary} }}
  iconColor={{ default:t.textMuted, selected:t.primary }}>
  <NativeTabs.Trigger name="index"><NativeTabs.Trigger.Label>Home</…/><NativeTabs.Trigger.Icon md="home" sf="house.fill" /></…>
```
Check current Expo SDK docs before writing (API changes per SDK — project rule).

## Gate pattern
```tsx
if (!ready || owner === undefined) return null;                 // wait, never flash wrong screen
if (!user && !sessionLost && !onboarded) return <Redirect href="/onboarding" />;
useEffect(() => { if (sessionLost && !askedOnce.value) { askedOnce.value = true; router.push('/sign-in'); } }, [sessionLost]);
```

## Param-driven state (no effects)
```tsx
const [seen, setSeen] = useState(params.view);
if (params.view !== seen) { setSeen(params.view); if (params.view) setView(params.view); }
```

## Safe-area & insets cheat-sheet
| Screen kind | `edges` | bottom padding |
|---|---|---|
| Tab root (custom header) | `['top']` | `TAB_BAR_INSET + 96` |
| Pushed / modal with native header | `[]` | 96 |
| Full-screen fixed (onboarding) | all (SafeAreaView) | content padding |
| Sheet | — | `insets.bottom + 16` |
Floating elements: FAB `bottom = TAB_BAR_INSET + 16`; toast bottom = `TAB_BAR_INSET + insets.bottom + 16 + 64`; toast top = `insets.top + 12`.

## Keyboard
`KeyboardAvoidingView behavior="padding"` on both OS (edge-to-edge Android doesn't resize), `keyboardVerticalOffset = headerHeight` (from header-height context). Wrap every form screen and the sheet.

## Wide layout helpers
```ts
export const WIDE_BREAKPOINT = 768, MAX_CONTENT_WIDTH = 1040, SHEET_MAX_WIDTH = 560, FORM_MAX_WIDTH = 640;
export const useIsWide = () => useWindowDimensions().width >= WIDE_BREAKPOINT;
```

## Desktop/web extension [Recommended — not in source]
Shell: `[Sidebar 240 | (TopBar 56 + content max 1040 centred)]` at ≥1024; keep route structure identical; replace `NativeTabs` with a `Sidebar` component fed by the same destination list; modal forms → centred dialogs/side drawers (560); add breadcrumbs only when depth >3.
