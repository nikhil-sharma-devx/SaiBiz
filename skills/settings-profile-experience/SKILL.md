---
name: settings-profile-experience
description: Blueprint for a Settings/Profile tab and account screens — grouped inset cards of icon-badge rows, switch rows, picker sheets, theme/accent selection, privacy & app-lock, notification toggles with permission recovery, name/password editing with emailed-code confirmation, destructive-action and sign-out flows. Use for any settings, profile, preferences, account or privacy screen in any app.
---

# Settings & Profile Experience

One scrollable screen, grouped by intent, each row opening either a **sheet** (small choice), a **sub-screen** (anything with forms), or toggling inline. Consistent with `personal-design-system` + `reusable-ui-components`.

Legend: **[Implemented]** = exists in the source app; **[Optional]** = useful pattern not implemented there.

## Screen structure [Implemented]
```
ScreenHeader "Profile"                       ← tab title (the tab is labelled Profile)
Account block      (signed in: Group[ profile row, sync row ]  |  signed out: Card with pitch + md Button)
SectionHeader Preferences     → Group[ profile (if signed out), units/currency, home layout, theme, taxonomy, period, shortcuts ]
SectionHeader Privacy & security → Group[ app lock switch, (lock timeout, hide-in-recents when lock on), hide-values, start-hidden ]
SectionHeader <Optional feature, only when eligible>  → Group[ …key row ]
SectionHeader Notifications   → Group[ daily switch, (time row when on), (delivery-status caption), weekly switch, system permission row, advanced block ]
SectionHeader Your data       → Group[ backup/restore, import, export ]
SectionHeader About           → Group[ privacy policy (in-app browser), contact support (mailto), delete account (signed-out path, opens web page) ]
Sign out (danger Button, full width, with icon) — signed-in only
Footer caption (subtle, centred): app name + version + plan
```
Order = most-used → least-used → data → legal → session end. **Danger zone is last, visually separated.**

## Building blocks [Implemented]
- **Group**: `Card padded={false}` with `paddingHorizontal 16`, rows divided by `Divider inset=52`; falsy children are filtered so conditional rows don't leave stray dividers.
- **Row**: `ListRow` with `IconBadge size 36` (primary tint; **negative tint for destructive**), `bodyStrong` title, `caption/muted` *current value or one-line explanation* as subtitle, `chevron` for navigation. Subtitle always shows the current state ("Dark · Teal", "After 1 minute") so users rarely need to open the row.
- **SwitchRow**: whole row toggles (not just the switch); `Switch` track on = primary, off = `borderStrong`, thumb white; `accessibilityLabel` = title.
- **Choice sheet**: `Sheet title` → `caption/muted` explanation of consequences → rows with trailing `check` (primary 20) on the selected option → tapping selects **and closes**. Use `Chip`s in a wrapped grid for numeric/day/time presets.
- **Theme sheet**: `Segmented` (System / Light / Dark) then "Accent colour" list of radio rows: 36 round swatch (selected = 2px `text` border + check in `onPrimary`), label, optional caption ("Default", "Matches your wallpaper"). Applies instantly, no Save.
- **Sub-line pattern for dependent settings**: rows that only matter when a parent is on appear *under* it (lock timeout under app lock; time under daily summary).

## Behaviours worth keeping [Implemented]
- **Turning a protective setting OFF requires the same proof as turning it on** (biometric/PIN prompt) so a borrowed unlocked phone can't disable security.
- **Permission-gated toggles**: ask for permission when switching on; if denied, *don't flip the switch*, show an alert "X is off" with **Not now / Open settings** (deep-link to OS settings). Also provide a plain row to re-check permission.
- **Optimistic UI + persisted write**: set state first, `await` persist, then reschedule dependent jobs; confirm with a short toast ("Daily summary at 9:00 PM").
- **Settings store**: a context + key/value table with `parse*()` guards that coerce unknown stored values to defaults. Appearance/accent live in a tiny module-level store so the root (outside providers) can read them; native UI (pickers, keyboard, alerts) follows via `Appearance.setColorScheme`.
- **Pausing app-lock while an external flow (browser, picker, biometric) is open** so the lock doesn't fire on return.
- Footer states honest plan/version text.

## Profile screen (`/profile`) [Implemented]
```
Card: IconBadge 48 + headline name (fallback "Your name") + caption email | "Not signed in. Your name is kept on this phone."
Section Name   → Card: [First | Last] row of two TextFields, Nickname, switch row "Greet me by my nickname" (disabled until nickname exists, live preview caption), inline problem text (negative caption), secondary Button "Save name" (disabled while invalid)
Section Password → Card: new + confirm fields (shared component), secondary Button "Email me a code to change it"
Section Danger zone → Card: bodyStrong "Delete account" + caption consequence + danger Button with trash icon
Code Sheet: muted instruction incl. address + spam hint → centred 6-digit field (28/700, ls 10, number-pad, one-time-code) → primary Button (danger variant for delete) → ghost "Send a new code"
```
- Works signed-out for local-only fields (name) — profile never blocked by account.
- Save failure degrades gracefully: "Saved on this phone only" alert with reason.
- **Sensitive change = re-verify.** Password change and account deletion both require an emailed one-time code, via the same sheet, parameterised by purpose.

## Destructive & confirmation flows [Implemented]
- Native `Alert` with **Cancel (cancel style)** first and the destructive action second with `style: 'destructive'`. Body explains *what is lost, where, and whether it can be undone*, plus what happens next ("we'll email a code").
- **Sign out**: first flush/sync; show button in `loading` state with label "Backing up…" (15 s timeout → treat as offline). Alert text differs by state: everything backed up vs "N changes not uploaded yet — kept hidden on this phone and uploaded next time online".
- **Delete account**: Alert → emailed code → Sheet → deletes → dismiss to root → toast confirming deletion.
- Unsaved form leave guard: "Discard this entry? / Keep editing / Discard" (see `premium-ux-interactions`).

## Optional patterns [Optional — not in source]
- Dedicated Language & region screen (language, units, date/time format, first day of week). Source only has currency + "month starts on day".
- Active sessions / device list; data export as account-level (GDPR) request.
- Search within settings when >30 rows.
- Two-column master-detail settings on tablets (source uses the same stacked screen centred at 1040).
- In-app delete-account for signed-out users (source opens a web URL).

## Rules
1. Never more than ~8 rows per group; split by intent.
2. Every row = icon badge + title + current-value subtitle.
3. Destructive visuals: negative-tinted badge/button, last in its group/screen.
4. Switch rows never navigate; navigation rows never toggle.
5. Apply instantly unless the field needs validation (then explicit Save with disabled state + inline reason).
6. Explain consequences in `caption/muted` text inside the sheet, not tooltips.
7. Legal links open in an in-app browser; support = `mailto:` with subject = app name.

References: `references/settings-patterns.md`.
