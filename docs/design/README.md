# Workspace design reviews

Start here before changing the frontend. The tables track the current review. Mark each area **Open**, **In review**, **Approved** or **Keep current**. Only the user can approve a design or choose to keep the current one.

| Review | Scope |
| --- | --- |
| [Shared interface](shared.md) | Patterns used in more than one workspace |
| [Patient](patient.md) | The patient's own portal |
| [Administrator](admin.md) | Accounts, access and auditing |
| [Clinicians and nurses](staff.md) | Staff worklists and patient charts |

See the [staff review](staff.md) for the [existing layouts](staff-baseline.md) and approved changes to staff controls.

## Review independent flows in parallel

1. Use the [local design skills](../design-skills.md) to build isolated, interactive prototypes with synthetic data. Show each direction in context and explain its tradeoffs.
2. Record the outcome under the relevant table. If all options are rejected, record why, keep the area open and try new directions. Mark selected designs Approved and start the next open reviews. Skip completed screens unless the user reopens them.
3. Describe the approved design precisely enough to rebuild it after the temporary preview is removed. Link the table row to the notes.

Use these headings for each flow. Omit empty sections.

- **Goal** — Who is doing what?
- **Options** — What differed, which approaches were rejected and why?
- **Agreed design** — What stays, what changes and how do controls respond? Include role differences, narrow screens, keyboard use and applicable loading, empty, error, retry and success states.
- **Open questions** — What still needs a prototype or a user decision?
- **Acceptance checks** — What should the reviewer be able to see and do?

Keep shared choices in one place and link to them from each workspace. When a review outgrows one page, move its table into a folder named for the area, use its README as the index and give each flow a descriptive file such as `patient/documents.md`. Keep revisions in Git.

## Before implementation

Use the design chat for comparisons and feedback. Reuse a completed implementation chat in this project for the next approved work. Check its status and file ownership first. Run independent changes in parallel and keep edits to the same component together. Keep existing screens marked Keep current. Leave open choices unchanged and resolve any dependency on an undecided design before implementing that part.

Agree on any behavior changes in the relevant [specs](../specs/README.md) before coding and commit them with the implementation. Follow the [decision criteria](../specs/README.md#spec-or-decision) for significant tradeoffs. Keep visual choices here.

## Before each implementation commit

Compare the changed files with their folder READMEs. Update the affected entries, parent links and any descriptions of shared behavior in the same commit. Check links and search for outdated names or instructions. Follow the [repository README rules](../../AGENTS.md#readmes) for changes that affect setup or the main workflow.
