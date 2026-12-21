# Personal product skills

Reusable, domain-neutral design + engineering skills extracted from the Finora app. **Project-local** (not installed globally).

| Skill | Purpose |
|---|---|
| `personal-product-system/` | Master entry point; routes to the rest, adapts to domain/platform/brand |
| `personal-design-system/` | Tokens: colour, type, spacing, radius, elevation, icons (+ `design-tokens.json`) |
| `premium-dashboard-design/` | Overview/home screen blueprint |
| `settings-profile-experience/` | Settings, profile, privacy, destructive flows |
| `reusable-ui-components/` | Component specs, states, a11y, consistency rules |
| `application-navigation/` | Shell, tabs, stack/modal rules, safe area, responsive |
| `premium-ux-interactions/` | Motion, haptics, feedback, validation, errors, perceived speed |
| `scalable-app-architecture/` | Layering, state, data, errors, naming, config |
| `product-quality-review/` | Pre-completion consistency review + grep scan |

Each folder: `SKILL.md` (front-matter `name` + `description`) + `references/` loaded on demand.

## Use
- Master: "Use my personal-product-system skill to develop this application." (Claude should read `skills/personal-product-system/SKILL.md` first.)
- Individual: "Use `skills/<name>/SKILL.md` to …".
- Claude Code auto-discovers project skills only in `.claude/skills/`. To make them auto-discoverable later, copy or symlink these folders there (or to `~/.claude/skills` for global use). Not done on purpose.

Legend inside skills: **[Implemented]** exists in source · **[Recommended]/[Optional]** proposed additions. Known source drift: `personal-product-system/references/finora-inconsistencies.md`.
