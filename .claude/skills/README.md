# Claude Code design skills for GameSpeed

Claude Code loads these project skills automatically when it works in this repo. They are the same design skills used in Athlete Houze (PR #79 there), so the apps in the Athlete Houze ecosystem share one design method. They add no packages, no hooks and no background network calls.

**The repo's own rules come first.** `CLAUDE.md`, the camera release gates in `docs/camera/` and the honesty rules checked by `src/tests/publicCopyHonesty.test.tsx` win over anything a skill suggests. The visual direction is the primal instincts look described in `docs/design/primal-instincts.md`.

## What is here

| Skill | Source | What it does |
| --- | --- | --- |
| `design-taste-frontend` | Taste Skill 2.6.0, compact release ZIP from github.com/Leonxlnx/taste-skill (SHA-256 `9b7262eb51a2d6c08e924ccf037743f3dc72870dd9405ddf4d73c56a29e67c02`), MIT | Art direction and anti-generic design rules, plus local Node scripts for style picks |
| `emil-design-eng`, `animate`, `animation-performance`, `animation-vocabulary`, `apple-design`, `break-ui`, `choreograph`, `find-animation-opportunities`, `fix-layout-shift`, `gestures`, `improve-animations`, `interrupt-ui`, `learn-taste`, `mobile-native`, `pick-ui-library`, `prototype`, `remove-animations`, `review-animations`, `ui-research` | github.com/emilkowalski/skills at `82d613b`, MIT | Design-engineering guidance: motion, interaction, layout shift, worst-case data, mobile feel. Markdown only |

Each folder keeps its upstream `LICENSE`. Files are copied unchanged from the Athlete Houze repo.

## Left out on purpose

- **`playwright-cli`**: it relies on Playwright, which this repo doesn't install. Adding it would be a new dependency.
- The same left-outs as Athlete Houze: the full Taste Skill kit (auto Stop hook, outside fetches), Impeccable (edit hook, binary download, telemetry), and Emil's Swift, Expo, Sonner and router skills.
- **Figma MCP**: needs your own Figma sign-in, so it is connected per machine: `claude mcp add --transport http figma https://mcp.figma.com/mcp`, then `/mcp`, pick `figma`, **Authenticate**.

## Using them

Ask for design work as usual ("polish the results screen"), or name a skill: `/emil-design-eng`, `/design-taste-frontend`, `/review-animations`. Taste Skill's scripts need Node 22+ and write to `.taste-skill/` (git-ignored).
