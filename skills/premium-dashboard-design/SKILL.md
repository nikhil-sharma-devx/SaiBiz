---
name: premium-dashboard-design
description: Domain-neutral dashboard/home-screen blueprint — greeting header, hero KPI card, quick-action grid, horizontal card strips, grouped lists, donut/sparkline/meter visuals, user-reorderable sections, skeleton/empty/error states, 1-column phone to 2-column tablet. Use when building any home, overview, analytics or summary screen (finance, health, education, ops, productivity). Extracted from a shipped app's Home tab.
---

# Premium Dashboard Design

A dashboard answers **"how am I doing, and what should I do next?"** in one scroll. Build it from a fixed vocabulary of blocks, in a fixed rhythm, using `personal-design-system` tokens and `reusable-ui-components`. Replace nouns, keep structure.

## Anatomy (top → bottom) — [Implemented]
1. **Header row**: `caption/muted` greeting line (+ optional streak/status badge) above `title` (period or screen name); right side = icon-button cluster (privacy/visibility toggle first, then period prev/next). Height ≈ 48, no divider.
2. **Alerts/nudges** (only when relevant): single dismissible card(s) directly under the header.
3. **Hero card**: the one number that matters. Fill `hero`, radius 22, padding 20. Contents: `caption` label (heroMuted) → `display` value (tabular, 1 line, auto-fit) → delta row (arrow icon 14 + "12% more/less than <prior period>") → hairline divider → 2-up secondary stats (`caption` label + `bodyStrong` value) → optional tappable forecast strip (rgba white 12%, icon + one sentence + chevron).
4. **Ordered sections** (user can reorder/hide), each = `SectionHeader` (overline title + optional text action "All/Details") + a card or strip:
   - *Quick actions*: 10 tiles, 5 per row, 52 px rounded-square (radius 18, surface + hairline border, primary icon 20) + `caption` label. Most frequent first. Fixed grid, never horizontal scroll, so nothing is hidden.
   - *Shortcut tiles*: 3 equal `Card`s: `IconBadge 34` + `label` + `caption/muted`.
   - *Upcoming / to-do*: list-in-card, ≤4 rows, row = title + caption (overdue in negative tone) + inline `IconButton` skip (soft) / confirm (primary).
   - *Insights strip*: horizontal `ScrollView` of 240-wide cards (`IconBadge` → bold title → muted detail), tap = drill down.
   - *Breakdown*: Card with `Donut` (128/16) left + legend right (dot 10, label, % tabular). Top N=5 + "Others" in `borderStrong`.
   - *Status list*: list-in-card with leading badge, title, relative-time subtitle ("Due in 3 days"), right = value + `Pill`.
   - *Entity strip*: horizontal 164-wide cards (badge, name, value, caption).
   - *Recent activity*: list-in-card of last ~5 items, `Divider inset=52`, "See all".
5. **FAB** (primary create action) bottom-right above tab bar, only on the main overview.

Vertical rhythm: sections gap 16; section title→card 16 (section wrapper gap); card inner gap 12.

## Responsive behaviour — [Implemented]
- `useIsWide()` (≥768) → `Columns`: hero + first half of sections left, second half right; each column `flex:1, minWidth:0, gap 16`. Phone: single stack in the same order.
- Content centred, `maxWidth 1040`, gutter 24 on wide.
- Strips stay horizontal on both; sheets become centred dialogs (≤560).

## States — [Implemented]
- **Loading**: hero value → `Skeleton` (h40, w60%); list → 3 × `Skeleton h44` inside card. No spinners for first load.
- **Empty list**: `EmptyState` *inside* the card (56 badge, headline, muted message, one md CTA). Copy differs for "never had data" vs "none in this period".
- **Empty section**: omit the section entirely (falsy → not rendered) rather than showing a blank card. A first-run "add your first X" card replaces it.
- **Error**: inline `Card` with negative-tone message at top; rest of screen still renders; global boundary has "Try again".
- **Refresh**: pull-to-refresh on every scroll screen (see `premium-ux-interactions`).

## Personalisation — [Implemented]
Section registry `{id, title, hint, icon}` + persisted ordered `[{id, visible}]`; a "Customise" screen with per-row up/down `IconButton` (32, plain), `Switch`, and "Reset to default". Pinned first section (hero) is not in the list. Unknown/missing ids are repaired on load (new sections appended).

## Data-density rules
- ≤1 hero, ≤1 donut, ≤2 horizontal strips per screen.
- Every figure has a label; every card is tappable *or* clearly static; every tappable summary leads to the detailed view with the filter pre-applied (deep link params).
- Delta wording is neutral and comparative ("12% less than last month"); colour only when direction has meaning.
- A "hide numbers" privacy toggle is cheap to add and valued in any personal-data domain **[Optional]**.

## Domain mapping examples
| Block | Finance | Healthcare | Education | Ops |
|---|---|---|---|---|
| Hero | Spent this month | Today's readiness | Course progress | Open tickets |
| Secondary stats | Earned / Left | Sleep / HR | Streak / XP | SLA met / breached |
| Upcoming | Bills due | Appointments, meds | Assignments | Scheduled jobs |
| Breakdown donut | By category | By activity | By subject | By queue |
| Entity strip | Accounts | Devices / patients | Classes | Services |
| Recent | Transactions | Logs | Submissions | Events |

## Charts
Prefer simple, glanceable: donut (≤6 slices+other), sparkbars (28 px, last bar solid, others 40% alpha), target meter (8 px track + 2×14 marker), progress bar (6 px). Use `dataviz` skill for anything richer; keep palette from tokens. Always provide text equivalent (legend/values) and hide purely decorative charts from screen readers.

References: `references/dashboard-patterns.md` (specs, code skeleton, wide-layout recipe).
