# Settings patterns — code-level reference

Adapted from `src/app/(tabs)/settings.tsx`, `profile.tsx`, `home-layout.tsx`, `features/settings/settings-context.tsx`, `features/theme/*`. Generic names; swap storage and UI kit as needed.

## Group
```tsx
function Group({ children }: { children: ReactNode[] }) {
  const items = children.filter(Boolean);                // skip conditional rows
  return (
    <Card padded={false} style={{ paddingHorizontal: space.lg, gap: 0 }}>
      {items.map((c, i) => <View key={i}>{i > 0 && <Divider inset={52} />}{c}</View>)}
    </Card>
  );
}
```
(Private to the settings screen in source — **promote to shared UI** in new projects; see inconsistencies.)

## SwitchRow
```tsx
<ListRow left={icon} title={title} subtitle={subtitle}
         onPress={() => onChange(!value)}                      // whole row toggles
         right={<Switch value={value} onValueChange={onChange}
                        trackColor={{ true: t.primary, false: t.borderStrong }}
                        thumbColor="#FFFFFF" accessibilityLabel={title} />} />
```

## Permission-gated toggle
```ts
async function toggle(next: boolean) {
  if (next && !(await ensurePermission())) {
    Alert.alert('Notifications are off', 'Turn on notifications for <App> in your phone settings to get <thing>.',
      [{ text: 'Not now', style: 'cancel' }, { text: 'Open settings', onPress: () => Linking.openSettings() }]);
    return;                                                    // switch stays off
  }
  setLocal(next); await persist(key, next ? '1' : '0'); await reschedule(); if (next) toast({ message: '…' });
}
```

## Re-authenticate before weakening security
```ts
if (!next && (await canUseLock()) && !(await authenticate('Confirm to turn off app lock'))) return;
```

## Settings store shape
- `settings(key TEXT PK, value TEXT)` table; keys exported as constants (`setting-keys.ts`) so features and the provider share them.
- `parseX(value): X` for each key → returns default on unknown input.
- Provider exposes `{ value, setValue(async) }` pairs; theme preference is a module-level `useSyncExternalStore` store (`getThemePreference / setThemePreference / useThemePreference`) readable outside providers.
- "Onboarded" is a setting; also auto-set when the user is already authenticated/has data.

## Theme selection
`Segmented` options `[{system},{light},{dark}]` + accent rows; `setAppearance` → store → `Appearance.setColorScheme(mode==='system'?'unspecified':mode)` so native UI matches. `useColorScheme()` wrapper returns the user's choice or the system one; `useTheme()` = `buildPalette(scheme, accent)` (memoised) and re-renders on app foreground (dynamic colour may change).

## Customise-layout screen
Row: `IconBadge 34` (primary if visible else muted) · title (`label`, muted when hidden) + `caption/subtle` hint · `IconButton chevron-up` · `chevron-down` (32 plain, labelled "Move X up") · `Switch`. Changes persist immediately; footer ghost "Reset to default". Intro `caption/muted` explains pinned item.

## Verification-code sheet (reusable)
State `{ codeFor: 'password'|'delete'|null, code, busy }`. Sheet is non-dismissable while `busy`. Input: `keyboardType number-pad`, `autoComplete one-time-code`, strip non-digits, max 6. Button disabled until 6 digits and not busy. Errors via `Alert` with neutral wording ("wrong or has expired. Request a new one").

## Sign-out decision table
| State | Dialog |
|---|---|
| nothing pending | "Everything is backed up… removed from this phone; sign in again to get it back." |
| pending, online | "N changes … not reached your account yet. … uploaded next time opened with internet." |
| pending, offline | same + "because you're offline" |

## Checklist for a new Settings screen
- Groups by intent; current value in every subtitle; destructive last.
- Sheets for choices (select+close), sub-screens for forms.
- Permission denial path; re-auth for security downgrades.
- Toast on success; Alert only for destructive/blocking errors.
- Accessible: switch labelled, radio rows have `accessibilityRole="radio"` + `checked`, selection not colour-only (check icon).
