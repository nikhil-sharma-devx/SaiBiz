# Review checklist & mechanical scan

## Mechanical scan (run from project root; adjust folders; ignore the theme/ui-kit files themselves)
```bash
# 1. Hard-coded colours in screens/features
grep -rEn "#[0-9A-Fa-f]{3,8}\b|rgba?\(" src/app src/features src/components --include=*.tsx | grep -v "__tests__"

# 2. Raw typography
grep -rEn "fontSize:|fontFamily:|fontWeight:" src/app src/features src/components --include=*.tsx

# 3. Magic radius / spacing (numbers instead of tokens)
grep -rEn "borderRadius: [0-9]+|(padding|margin|gap)[A-Za-z]*: [0-9]+" src/app src/features --include=*.tsx

# 4. Raw platform primitives that have a kit equivalent
grep -rEn "import \{[^}]*\b(Text|Switch|TextInput|Modal)\b[^}]*\} from 'react-native'" src/app src/features --include=*.tsx

# 5. Icon-only pressables without labels
grep -rn "<IconButton" src --include=*.tsx | grep -v "label="

# 6. Pressables without accessibilityRole
grep -rn "<Pressable" src --include=*.tsx | grep -v "accessibilityRole"

# 7. Inline SQL / fetch in routes
grep -rEn "getAllAsync|runAsync|execAsync|fetch\(" src/app --include=*.tsx

# 8. Duplicate component names (candidates for merge)
grep -rhEn "^(export )?function [A-Z][A-Za-z]+" src --include=*.tsx | sed -E 's/.*function ([A-Za-z]+).*/\1/' | sort | uniq -d

# 9. Unreviewed console / TODO
grep -rEn "console\.log|TODO|FIXME" src --include=*.ts --include=*.tsx | grep -v __tests__
```
Pattern 3 will have legitimate hits for half-steps (`space.xs + 2`) and icon-size maths; judge each.

## Visual consistency
- [ ] Background `background`; cards `surface` with hairline border + card elevation
- [ ] Gutter 16 (24 wide), section gap 16, card padding 16, inner gap 12
- [ ] Section titles use `SectionHeader` (overline)
- [ ] Row min-height 56; divider inset equals leading badge width + gap
- [ ] Icon badges 34/36/40 with 12% tint; same icon family & stroke
- [ ] One primary button per view; destructive = danger variant, last
- [ ] Radii only from scale; sheets/hero 22
- [ ] Dark mode checked: no pure black/white, borders visible, text contrast OK

## Typography
- [ ] Only `Text` with variant/tone; no inline size/weight
- [ ] Numbers tabular; hero values auto-fit 1 line
- [ ] Sentence case; no ALL CAPS typed manually
- [ ] Titles carry header role; long text truncated or wraps intentionally

## Components & reuse
- [ ] Searched `ui/` and `components/` before creating anything
- [ ] No new Button/Card/Chip/Switch/Sheet look-alikes
- [ ] Repeated pattern ×3 → extracted to shared component (and reported)
- [ ] Domain-specific logic not added to generic primitives

## Navigation
- [ ] Right level: tab root / push / modal form
- [ ] Standard header options (single definition)
- [ ] Back/gesture works; unsaved-input guard on forms
- [ ] Params parse safely; one-shot deep-link actions cleared
- [ ] Safe-area edges correct for header/tab-bar combination

## Responsive
- [ ] 320 px width: no clipped text, no horizontal scroll except intended strips
- [ ] ≥768: centred max width, dashboards two columns, sheets as dialogs
- [ ] Landscape / foldable not broken
- [ ] Keyboard never covers focused field or primary action

## Accessibility
- [ ] Role + label + state on all interactive elements
- [ ] Icon-only controls labelled with the *action* ("Skip Netflix"), not the icon
- [ ] Single-select uses radio semantics; toggles use switch/checkbox
- [ ] Not colour-only; contrast ≥4.5:1 text, ≥3:1 UI
- [ ] Targets ≥44 (hitSlop ok)
- [ ] Modals trap/announce; toast is live region; decorative visuals hidden
- [ ] Works with 200% font scale

## States
- [ ] Loading skeleton matches layout; no layout jump
- [ ] Empty: message + next step; distinguishes first-use vs filtered
- [ ] Error: inline/Toast with recovery; offline fallback; boundary present
- [ ] Success: toast (+Undo) or navigation; no silent success
- [ ] Disabled controls explain why
- [ ] Hidden/masked-value mode respected (if product has it)

## Feedback & interaction
- [ ] Highest-appropriate rung: pressed < haptic < toast < inline < alert
- [ ] Reversible → Undo (no confirm); irreversible → confirm with consequence
- [ ] Haptics only on selection/primary/FAB
- [ ] Motion opacity/transform only, ≤200 ms, purposeful

## Simplicity & code hygiene
- [ ] No unused props/styles/imports; no dead branches
- [ ] Logic in `domain/`/hooks, JSX declarative
- [ ] File < ~400 lines or split into section components
- [ ] No premature abstraction (one use ≠ shared)
- [ ] typecheck ✔ lint ✔ tests ✔

## Polish
- [ ] Pressed states everywhere; no flash of wrong content; no flicker on param change
- [ ] Consistent copy tone; no jargon; no "Error: [object Object]"
- [ ] Consistent action placement (e.g. visibility toggle first in header)
- [ ] First-run and returning-user paths both feel finished
