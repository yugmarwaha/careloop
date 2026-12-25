# docs

The project's required documents. The code and the evaluation set live elsewhere.

| File | What it is |
|---|---|
| `proposal.md` | The proposal. Due Wed Nov 18, 11:59 PM. |
| `spec.md` | The specification. The optional first version is due Wed Nov 25, and the final version Tue Dec 8. |
| `schedule.md` | Who does each checkpoint of each task, and on which day, to finish by Mon Nov 30. |
| `workflow.md` | Every checkpoint in the order of work, with what each one needs first. |
| `ux-redesign.md` | The frontend redesign: personas, workflows, the design system, the components to build in order, and the usability metrics. |
| `deployment.md` | The Google Cloud VM, its service account and IP, how it calls the OpenAI API with its key, and the commands that rebuild it. |
| `evaluation.md` | How the AI feature was scored, the scores, the failures found and what changed because of them, with the fairness results. Each teammate writes the section for their own cases. |
| `expo.md` | What the team needs at the expo table on Dec 11: the demo plan, the demo inputs, the backup plan, and short answers on security, fairness and the evaluation. Each teammate writes the section for their own checkpoint. |
| `accessibility.md` | The keyboard and screen-reader audit (`RT4CP9`) and the same pass on each screen built after it, the patient list (`DT4CP7`, `DT4CP9`) and the Possible conflicts tab (`DT4CP8`): how it was checked, what passes, what was fixed, and what is still unchecked. |
| `threat-model.md` | How data moves through CareLoop, its trust boundaries, and each threat with how it is reduced or why it is accepted. Each teammate adds their slice's threats. |


Read a subfolder's `README.md` before you work in it:

- [`performance/`](performance/README.md): what we measured and changed to make the pipeline and the app faster, with the times before and after.
- [`plans/`](plans/README.md): implementation plans for agreed features not yet built, task by task, such as the patient portal.
- [`decisions/`](decisions/README.md): one record per design decision, with the options we rejected and why. Read the ones for your area before you change it.
- [`mockups/`](mockups/README.md): the mock-ups of the main screens, due with the proposal.
- [`video/`](video/README.md): the 2-minute demo video, due Tue Dec 8.
- [`images/`](images/README.md): images that the Markdown documents embed.
