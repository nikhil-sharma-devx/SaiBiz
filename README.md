# Shree Sai Billing: offline-first billing & invoice management

Expo (SDK 58) + React Native + TypeScript app for a brick-manufacturing business. SQLite on the phone is the
working database; Supabase (Postgres + Google sign-in + RLS) is the per-user cloud backup.

> **Status:** the business logic, database schemas, sync engine, PDF/Excel builders and all screens are written, type-checked
> (`tsc` clean), and the Android bundle compiles. **77 automated tests pass.** The UI has **not yet been run on a phone or
> emulator**, and the Supabase SQL has **not yet been applied to a live project**. See [What is verified](#what-is-verified-and-what-is-not).

## 1. Setup

```bash
npm install --legacy-peer-deps
cp .env.example .env        # then fill in the two public values
```

### Supabase

1. Create a project. Copy the **Project URL** and **anon (publishable) key** into `.env`. Never use the `service_role` key in this app.
2. SQL editor → run `supabase/migrations/0001_init.sql` (tables, RLS, triggers, indexes).
3. Authentication → Providers → **Google**: enable it with your Google OAuth client ID/secret
   (Google Cloud Console → OAuth client of type *Web*; its authorised redirect URI is the one Supabase shows you).
4. Authentication → URL Configuration → **Redirect URLs**: add `ssfa://auth-callback`
   (and, only for development in Expo Go, the `exp://…/--/auth-callback` URL printed by `Linking.createURL('auth-callback')`).
5. Authentication → Providers: leave email sign-in **disabled**; the app only offers "Continue with Google".

Supabase links identities that share a verified e-mail, so the same Google address always maps to the same account.

### Run

Google sign-in, secure storage and SQLite need a native build, so use a development build rather than Expo Go:

```bash
npx expo prebuild --platform android      # first time
npx expo run:android                      # phone/emulator
# or: npx eas build --profile development --platform android
```

Release APK/AAB: `npx eas build --platform android --profile production`.

### Checks

```bash
npm test            # 77 tests (Node's built-in SQLite, no mocks)
npm run typecheck
```

## 2. Architecture

```
src/
  domain/      pure money/GST/invoice maths, amount-in-words, numbering   ← single source of truth for every total
  db/          SQLite migrations, table registry, row store (outbox), Db adapter
  sync/        outbox engine (push/pull/conflicts), Supabase transport
  services/    invoice lifecycle, master data, form↔input conversion
  repos/       read-only SQL queries (dashboard, lists, ledger, reports)
  export/      invoice HTML (PDF), report HTML, Excel workbooks, date ranges, export queries
  platform/    expo-print / file-system / sharing / WhatsApp
  auth/ state/ lib/ config/ validation/
  ui/ app/     components and Expo Router screens (UI never writes SQL)
supabase/migrations/   Postgres schema + RLS
```

Money is **integer paise**, quantity **integer milli-units**, tax rates **integer basis points**; there is no floating-point in
financial arithmetic. Every screen, the PDF, the Excel export and reports use `calculateInvoice`.

### GST rules implemented
- Same state ⇒ CGST + SGST (rate split in two); different state ⇒ IGST. Mixed heads are impossible by construction and blocked by a DB check.
- Per-line GST rate; taxable / zero-rated / exempt; discount is allocated pro-rata to lines (reduces taxable value); other charges are added untaxed; total rounded to the rupee with a visible round-off.
- No GST rate is assumed: each product/line must be given one. If the buyer's state is unknown the app says so and treats the supply as intra-state.
- GSTIN is validated (format, state code, checksum) only when entered; GSTIN is not forced.

### Offline-first and sync
- Every write goes to SQLite and, **in the same transaction**, to `sync_queue` (transactional outbox). The UI reads only SQLite.
- States: `pending → syncing → synced | failed | conflict`. A row becomes `synced` only after the server returns the stored row.
- Retry with exponential backoff (5 s doubling to 1 h, 8 automatic attempts, then manual *Retry failed*). Network errors stop the run; permanent refusals are logged in `sync_errors`.
- Optimistic concurrency: every row has a server-assigned `version`; updates are `WHERE version = <last known>`. A lost-response replay is detected by comparing data and is **not** a conflict, so no duplicates.
- Divergent edits are never merged silently: both versions are stored in `sync_conflicts`; the user picks *keep cloud* or *keep mine*. **Issued invoices can never be overwritten.**
- Order of uploads respects foreign keys and the immutability triggers (parents first for new rows, children first for edits).
- Soft deletion everywhere; nothing is ever hard-deleted from a client (no DELETE RLS policy). The audit log is append-only (trigger).

### Invoice numbering (multi-device trade-offs)
- A number is allocated **when an invoice is issued** (drafts have none → no gaps from abandoned drafts), per company + financial year (April–March) + series.
- Format is configurable: `{PREFIX} {FY} {FYS} {DEV} {SEQ}`, default `SSFA/26-27/0001`, max 16 characters (GST rule 46).
- **One phone:** strictly sequential. **Several phones issuing offline:** give each a *device code* (A, B…) and put `{DEV}` in the format, so numbers can never collide.
- If you use one shared sequence on several phones and two issue "0001" while offline, the cloud's `UNIQUE(user, company, number)` rejects the second upload. It is flagged as a **conflict**, never silently renumbered; open the invoice and press *Renumber* (allowed only because it never reached the cloud; audited).

### Data isolation
- Cloud: RLS on every table (`user_id = auth.uid()`, forced); `user_id` can't be changed by an update (trigger).
- Device: one SQLite file **per Google account** (`ssfa_<userId>.db`); signing out closes it; a different account opens a different file. Unuploaded data of a signed-out account stays in its own file and uploads on that account's next sign-in.
- The session is stored in Android Keystore-backed SecureStore.

### Historical invoices
Each issued invoice stores `company_snapshot` (name, GSTIN, address, bank, terms…), the buyer details and every line's description/HSN/rate/tax. Editing the business profile or a product never changes issued invoices (tested). *Logo and signature are not part of the snapshot*: PDFs use the current images.

## 3. Features

Dashboard · invoices (draft, issue, lock, duplicate, cancel with reason, archive, search/filter/sort) · dynamic multi-line GST invoice
with live totals and on-screen preview · customers (with inline create, ledger, statements) · product catalogue · payments (multiple per
invoice, void, outstanding, overdue, WhatsApp reminders) · customer ledger PDF/Excel · reports (sales by day/week/month/quarter/FY, GST by rate,
HSN, customers, products, payment methods, outstanding, paid vs unpaid, expenses) with PDF/Excel · Export Center (presets, custom range, invoice-number
range, hand-picked; summary before generating; bulk PDF in ascending number order, one invoice per page, original/duplicate/both) · 5-sheet Excel ·
Android share sheet + WhatsApp · print · **suppliers · purchase bills (per-line discount, GST, draft/finalized) · supplier payments · purchase returns · ITC classification (eligible / ineligible / pending, never assumed) · purchase register · payables · indicative GST summary (output vs input) · stock ledger (purchase, return, opening, production, consumption, adjustment)** · expenses · optional inventory · business profile (everything editable, logo, signature, preview) · sync centre with conflict resolution · global search.

## 4. What is verified, and what is not

**Verified (automated):** GST/rounding/discount/IGST/exempt maths; money parsing/formatting; GSTIN checksum; amount in words; numbering & FY;
invoice lifecycle (issue, lock, duplicate, cancel, snapshot immutability, payments, void); sync (offline→online, backoff, lost response, duplicate
prevention, second device restore, conflicts, duplicate-number conflict + renumber, account isolation, ordering vs. immutability); export filters,
ascending order, date ranges; purchase maths (per-line discount, CGST/SGST vs IGST, exact partial returns), supplier bill uniqueness, payments/balance, ITC buckets, stock-in/out, GST position, purchase exports, purchase sync ordering and immutability; Excel sheets/values/formats; dashboard/ledger/report queries; schema registry ⇄ both migrations. The invoice PDF layout was
rendered with Chrome and checked against the reference (1 page for a normal invoice; a 40-row invoice flows to 2 pages).

**Not verified: please test before relying on it:**
- Running on a real Android phone/emulator (screens, navigation, keyboards, date picker, WebView preview).
- Google sign-in end to end, and applying `0001_init.sql` to a live Supabase project (it is only checked for parity with the app's columns).
- Actual PDF output through `expo-print` on Android (the layout was verified in Chrome, a different engine), the Android share sheet, WhatsApp hand-off, printing.
- Performance with thousands of invoices and very large bulk exports (exports are split into 60-invoice PDF parts for safety).

**Known limitations / not implemented**
- The share sheet cannot confirm that a file was actually sent; the app says only that the sheet was opened. A WhatsApp **caption** can't be attached to a file by the OS, so the message is copied to the clipboard to paste.
- Expense attachments (bill photos) are not implemented.
- Generated PDFs are not uploaded to Supabase Storage (they're generated on demand from the data); the cloud holds the data, not files.
- No low-storage warning yet; no in-app export of a raw database backup (use cloud sync, or Export Center).
- **Not built yet from the purchases brief:** dark mode (colours are still a single light palette), the 6-step business-profile setup wizard, supplier bill attachments (photos/PDF), purchase WhatsApp-specific messages (purchase PDF/Excel go through the normal share sheet), a per-product "track in inventory" switch on the product form (the flag exists and is honoured, but is edited through the data layer only), and inline help icons on every older screen (they exist on numbering and the purchase screens).
- The GST summary is indicative only. It is not a GSTR-1/GSTR-3B return, does not file anything, and counts only ITC you mark Eligible.
- Purchases and the new numbering have not been run against a live Supabase project: apply `0002_invoice_numbering.sql` and `0003_suppliers_purchases.sql` in order, and add `ssfa://auth-callback` to Supabase redirect URLs.
- Spreadsheet export uses SheetJS Community (`xlsx` 0.18.5) for **writing** only.
- Amendments are done by cancelling and re-issuing (or duplicating as a draft), not by in-place credit/debit notes.
- Sign-in with an e-mail/password is intentionally absent (Google only), per the requirements.

## 5. Security notes
Only the anon key is in the bundle; `.env` is git-ignored; all access control is enforced by Postgres RLS, not by the UI; user input is escaped in the PDF HTML and
all SQL is parameterised; `allowBackup` is off.
