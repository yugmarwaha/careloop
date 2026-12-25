The `README.md` files form a linked map of the repo, so a new session finds what it needs without reading the whole tree.

Start at the root `README.md` and follow links down to the folders your task touches, reading each folder's `README.md` before its files. When the map fails to lead you to something, fix the map.

A folder's `README.md` says what the folder is for, gives one line per file that matters, and links each subfolder's `README.md`. Describe how the parts connect and leave the details to the code.

When a change adds, removes, renames, or repurposes anything in a folder, update that folder's `README.md` in the same commit. A new folder gets its `README.md`, and a link from its parent, in the commit that creates it.

Generated folders and `ai_log/` get no `README.md`. Neither does `.claude/`: every `.md` in `.claude/rules/` loads as a rule. The root map describes `.claude/` instead.
