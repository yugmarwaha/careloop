# CareLoop design skills

In Codex, mention a skill by name. Try “$ui-research the sign-in page before we change anything.”

| Skill | When to use it |
| --- | --- |
| `$ui-research` | Compare real interfaces and recommend a direction before coding. |
| `$prototype` | Build a few versions and switch between them to compare. |
| `$pick-ui-library` | Check existing dependencies and choose a library for new controls. |
| `$emil-design-eng` | Polish spacing, alignment, button feedback and motion. |
| `$improve-animations` | Review existing animations and fix awkward timing or stutter. |
| `$break-ui` | Test long patient names, missing fields and empty lists. |
| `$fix-layout-shift` | Keep controls from jumping as data loads or errors appear. |
| `$mobile-native` | Improve touch controls, input zoom and phone layouts. |

[Local skill files](../.agents/skills/) · [Emil Kowalski’s original library](https://github.com/emilkowalski/skills)

Claude Code loads the same skills when you open this repository, through the [`.claude/skills`](../.claude/README.md) link. Type `/ui-research` instead of `$ui-research`. `/prototype` and `/pick-ui-library` run only when you type them.

Claude Code 2.1.277 and later can [read AGENTS.md directly](https://code.claude.com/docs/en/memory#agentsmd) in supported sessions. Our one-line CLAUDE.md import preserves compatibility.
