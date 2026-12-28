# CareLoop design skills

Mention a skill by name in Codex. Try “$ui-research the sign-in page before we change anything.”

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

In Claude Code, start `claude --plugin-dir .agents` from this repository to load the same skills for that session. Check `/skills` for their plugin names. [Claude Code plugin layout](https://code.claude.com/docs/en/plugins-reference).

Claude Code 2.1.277 and later can [read AGENTS.md directly](https://code.claude.com/docs/en/memory#agentsmd) in supported sessions. Our one-line CLAUDE.md import preserves compatibility.
