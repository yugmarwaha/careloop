# Workflow

This file lists every checkpoint in the order of work. Start a checkpoint only when everything in its **Needs** column is merged to `main`, or is your own work on the branch you start from. Rows in one stage that need nothing from each other can run at the same time. The dates and the full description of each checkpoint are in [`schedule.md`](schedule.md).

## Read a checkpoint ID

A checkpoint ID such as `RT7CP3` has three parts:

| Part | Example | Meaning |
|---|---|---|
| Teammate letter | `R` | Who owns the checkpoint. |
| Task | `T7` | The task in `requirements.md` that the checkpoint belongs to. `T7` is **T7 — Evaluation of the AI feature**. |
| Checkpoint number | `CP3` | The teammate's own third checkpoint in that task. |

So `RT7CP3` is Rishabh's third checkpoint in T7. Each teammate numbers checkpoints separately in each task, so `RT7CP1` and `YT7CP1` are two different pieces of work.

| Letter | Teammate | NetID |
|---|---|---|
| `S` | Samarth | sbhargava24 |
| `Y` | Yug | ymarwaha |
| `D` | Devansh | dgupta57 |
| `R` | Rishabh | raggarwal24 |

## Tasks

Every checkpoint belongs to one of these tasks from `requirements.md`:

- **Task T0 — Verify AI session logging**: `ST0CP1`, `ST0CP2`, `YT0CP1`, `YT0CP2`, `DT0CP1`, `DT0CP2`, `RT0CP1`, `RT0CP2`
- **Task T1 — Team, repository and workflow**: `ST1CP1`, `ST1CP2`, `YT1CP1`, `YT1CP2`, `DT1CP1`, `DT1CP2`, `RT1CP1`, `RT1CP2`
- **Task T2 — Proposal and mock-ups**: `ST2CP1`, `ST2CP2`, `YT2CP1`, `YT2CP2`, `DT2CP1`, `DT2CP2`, `RT2CP1`, `RT2CP2`, `RT2CP3`
- **Task T3 — Specification**: `ST3CP1`, `ST3CP2`, `ST3CP3`, `ST3CP4`, `YT3CP1`, `YT3CP2`, `YT3CP3`, `YT3CP4`, `DT3CP1`, `DT3CP2`, `DT3CP3`, `DT3CP4`, `RT3CP1`, `RT3CP2`, `RT3CP3`, `RT3CP4`
- **Task T4 — Build the application**: `ST4CP1`, `ST4CP2`, `ST4CP3`, `ST4CP4`, `ST4CP5`, `ST4CP6`, `ST4CP7`, `ST4CP8`, `ST4CP9`, `YT4CP1`, `YT4CP2`, `YT4CP3`, `YT4CP4`, `YT4CP5`, `YT4CP6`, `YT4CP7`, `YT4CP8`, `YT4CP9`, `YT4CP10`, `DT4CP1`, `YT4CP11`, `DT4CP3`, `DT4CP4`, `DT4CP5`, `DT4CP6`, `DT4CP7`, `DT4CP8`, `DT4CP9`, `RT4CP2`, `RT4CP3`, `RT4CP4`, `RT4CP5`, `RT4CP6`, `RT4CP7`, `RT4CP8`, `RT4CP9`
- **Task T5 — CI pipeline**: `ST5CP1`, `ST5CP2`, `YT5CP1`, `YT5CP2`, `DT5CP1`, `DT5CP2`, `RT5CP1`, `RT5CP2`
- **Task T6 — Deployment**: `ST6CP1`, `ST6CP2`, `YT6CP1`, `YT6CP2`, `DT6CP1`, `RT6CP1`
- **Task T7 — Evaluation of the AI feature**: `ST7CP1`, `ST7CP2`, `ST7CP3`, `YT7CP1`, `YT7CP2`, `YT7CP3`, `DT7CP1`, `DT7CP2`, `DT7CP3`, `DT7CP4`, `DT7CP5`, `RT7CP1`, `RT7CP2`, `RT7CP3`
- **Task T8 — Security, privacy and responsible AI**: `ST8CP1`, `ST8CP2`, `ST8CP3`, `ST8CP4`, `YT8CP1`, `YT8CP2`, `YT8CP3`, `DT8CP1`, `DT8CP2`, `RT8CP1`, `RT8CP2`
- **Task T9 — Documentation**: `ST9CP1`, `ST9CP2`, `YT9CP1`, `YT9CP2`, `DT9CP1`, `DT9CP2`, `DT9CP3`, `RT9CP1`, `RT9CP2`, `RT9CP3`
- **Task T10 — Video**: `ST10CP1`, `ST10CP2`, `YT10CP1`, `DT10CP1`, `DT10CP2`, `RT10CP1`, `RT10CP2`, `RT10CP3`
- **Task T11 — Expo**: `ST11CP1`, `ST11CP2`, `YT11CP1`, `YT11CP2`, `DT11CP1`, `DT11CP2`, `RT11CP1`, `RT11CP2`

## Stage 1 (Sat Nov 21): set up identities, scaffolds, and cloud access

| # | Checkpoint | Task | Owner | What | Needs |
|---|---|---|---|---|---|
| 1 | `ST1CP1` | T1 | Samarth | Set commit email | nothing |
| 2 | `YT1CP1` | T1 | Yug | Set commit email | nothing |
| 3 | `DT1CP1` | T1 | Devansh | Set commit email | nothing |
| 4 | `RT1CP1` | T1 | Rishabh | Set commit email | nothing |
| 5 | `ST1CP2` | T1 | Samarth | Review duty | `ST1CP1` |
| 6 | `YT1CP2` | T1 | Yug | Review duty | `YT1CP1` |
| 7 | `DT1CP2` | T1 | Devansh | Review duty | `DT1CP1` |
| 8 | `RT1CP2` | T1 | Rishabh | Review duty | `RT1CP1` |
| 9 | `ST0CP1` | T0 | Samarth | Verify session logging | `ST1CP1` |
| 10 | `YT0CP1` | T0 | Yug | Verify session logging | `YT1CP1` |
| 11 | `DT0CP1` | T0 | Devansh | Verify session logging | `DT1CP1` |
| 12 | `RT0CP1` | T0 | Rishabh | Verify session logging | `RT1CP1` |
| 13 | `ST2CP1` | T2 | Samarth | Update own proposal rows | nothing |
| 14 | `YT2CP1` | T2 | Yug | Update own proposal rows | nothing |
| 15 | `DT2CP1` | T2 | Devansh | Update own proposal rows | nothing |
| 16 | `RT2CP1` | T2 | Rishabh | Update own proposal rows | nothing |
| 17 | `RT2CP2` | T2 | Rishabh | Update proposal schedule | nothing |
| 18 | `ST4CP1` | T4 | Samarth | Backend scaffold | nothing |
| 19 | `YT4CP10` | T4 | Yug | Frontend scaffold | nothing |
| 20 | `YT4CP1` | T4 | Yug | Gemini model client | nothing |
| 21 | `DT4CP1` | T4 | Devansh | Synthetic data generator | nothing |
| 22 | `ST6CP1` | T6 | Samarth | Workload Identity Federation | nothing |
| 23 | `YT6CP1` | T6 | Yug | Compute Engine VM | nothing |

## Stage 2 (Sun Nov 22): tables, Compose, and CI jobs

| # | Checkpoint | Task | Owner | What | Needs |
|---|---|---|---|---|---|
| 24 | `ST0CP2` | T0 | Samarth | Log a second day | `ST0CP1` |
| 25 | `YT0CP2` | T0 | Yug | Log a second day | `YT0CP1` |
| 26 | `DT0CP2` | T0 | Devansh | Log a second day | `DT0CP1` |
| 27 | `RT0CP2` | T0 | Rishabh | Log a second day | `RT0CP1` |
| 28 | `YT4CP11` | T4 | Yug | Patients table | `ST4CP1` |
| 29 | `ST4CP2` | T4 | Samarth | Users and assignments tables | `YT4CP11` |
| 30 | `YT4CP3` | T4 | Yug | Fact schema and tables | `ST4CP1` |
| 31 | `YT4CP2` | T4 | Yug | Docker Compose | `ST4CP1`, `YT4CP10` |
| 32 | `RT4CP2` | T4 | Rishabh | Accessible components | `YT4CP2` |
| 33 | `ST5CP1` | T5 | Samarth | Backend CI jobs | `ST4CP1` |
| 34 | `RT5CP1` | T5 | Rishabh | Frontend CI jobs | `YT4CP2` |
| 35 | `DT5CP1` | T5 | Devansh | Fake model responses | `YT4CP1`, `DT4CP1` |
| 36 | `ST2CP2` | T2 | Samarth | Fix own feedback items | the **Proposal feedback** issue (arrives by Nov 22) |
| 37 | `YT2CP2` | T2 | Yug | Fix own feedback items | the **Proposal feedback** issue (arrives by Nov 22) |
| 38 | `DT2CP2` | T2 | Devansh | Fix own feedback items | the **Proposal feedback** issue (arrives by Nov 22) |
| 39 | `RT2CP3` | T2 | Rishabh | Fix own feedback items | the **Proposal feedback** issue (arrives by Nov 22) |

## Stage 3 (Mon Nov 23): sign-in, the worker, and model checks

| # | Checkpoint | Task | Owner | What | Needs |
|---|---|---|---|---|---|
| 40 | `ST4CP3` | T4 | Samarth | Sign-in and access API | `ST4CP2` |
| 41 | `ST4CP4` | T4 | Samarth | Output validation and guardrails | `YT4CP1`, `YT4CP3` |
| 42 | `YT4CP4` | T4 | Yug | Job queue and worker | `YT4CP2`, `YT4CP3` |
| 43 | `YT5CP1` | T5 | Yug | Smoke-test job | `YT4CP2`, `YT4CP1` |
| 44 | `DT7CP1` | T7 | Devansh | Evaluation script skeleton | `YT4CP1` |
| 45 | `RT7CP1` | T7 | Rishabh | Summary eval cases | `DT4CP1` |
| 46 | `ST3CP1` | T3 | Samarth | Spec rows: data model and API | `YT4CP3` |
| 47 | `YT3CP1` | T3 | Yug | Spec rows: data model and API | `YT4CP3` |
| 48 | `DT3CP1` | T3 | Devansh | Spec rows: data model and API | `YT4CP3` |
| 49 | `RT3CP1` | T3 | Rishabh | Spec rows: data model and API | `YT4CP3` |
| 50 | `DT3CP2` | T3 | Devansh | Spec: acceptance and AI pipeline | nothing |
| 51 | `RT3CP2` | T3 | Rishabh | Spec: acceptance and AI pipeline | nothing |

## Stage 4 (Tue Nov 24): document, patient, and fact APIs, and extraction

| # | Checkpoint | Task | Owner | What | Needs |
|---|---|---|---|---|---|
| 52 | `RT4CP3` | T4 | Rishabh | Audit log | `ST4CP3` |
| 53 | `RT4CP4` | T4 | Rishabh | Fact review API | `RT4CP3`, `YT4CP3`, `ST4CP3` |
| 54 | `ST4CP5` | T4 | Samarth | Sign-in screen | `ST4CP3`, `RT4CP2` |
| 55 | `ST6CP2` | T6 | Samarth | Deploy job | `ST6CP1`, `YT6CP1`, `YT4CP2` |
| 56 | `YT4CP5` | T4 | Yug | Document API | `YT4CP4`, `ST4CP3` |
| 57 | `YT4CP6` | T4 | Yug | Document reading and extraction | `YT4CP4`, `ST4CP4`, `DT4CP1` |
| 58 | `DT4CP3` | T4 | Devansh | Patient API | `ST4CP3`, `YT4CP3` |
| 59 | `DT4CP4` | T4 | Devansh | Drug-name normalization | `YT4CP1`, `ST4CP4` |
| 60 | `DT7CP2` | T7 | Devansh | Conflict eval cases and scorer | `DT7CP1`, `DT4CP1` |
| 61 | `ST3CP2` | T3 | Samarth | Spec: acceptance and AI pipeline | nothing |
| 62 | `YT3CP2` | T3 | Yug | Spec: acceptance and AI pipeline | nothing |

## Stage 5 (Wed Nov 25): first spec merged, conflicts, and embeddings

| # | Checkpoint | Task | Owner | What | Needs |
|---|---|---|---|---|---|
| 63 | `ST4CP6` | T4 | Samarth | Admin API | `ST4CP3`, `RT4CP3` |
| 64 | `ST4CP7` | T4 | Samarth | Chunks and embeddings | `YT4CP6` |
| 65 | `YT4CP7` | T4 | Yug | Patient workspace screen | `YT4CP5`, `ST4CP5` |
| 66 | `YT6CP2` | T6 | Yug | Vertex AI from the VM | `YT6CP1`, `YT4CP6`, `ST6CP2` |
| 67 | `DT4CP5` | T4 | Devansh | Conflict rules C1 to C4 | `DT4CP4`, `YT4CP6` |
| 68 | `DT6CP1` | T6 | Devansh | Seed the deployed database | `DT4CP1`, `ST4CP2`, `YT4CP3`, `ST6CP2` |
| 69 | `RT4CP5` | T4 | Rishabh | Evidence check | `YT4CP6` |
| 70 | `ST3CP3` | T3 | Samarth | Spec: roles and access | `ST3CP1` |
| 71 | `YT3CP3` | T3 | Yug | Spec: stack | `YT4CP2` |
| 72 | `DT3CP3` | T3 | Devansh | Spec: scope summary | `ST3CP1`, `YT4CP3`, `DT3CP1`, `RT3CP1` |
| 73 | `RT3CP3` | T3 | Rishabh | Spec: screens and first merge | `ST3CP1`, `YT4CP3`, `DT3CP1`, `RT3CP1`, `ST3CP2`, `YT3CP2`, `DT3CP2`, `RT3CP2`, `ST3CP3`, `YT4CP2`, `DT3CP3` |

## Stage 6 (Thu Nov 26): screens and the summary

| # | Checkpoint | Task | Owner | What | Needs |
|---|---|---|---|---|---|
| 74 | `ST4CP8` | T4 | Samarth | Admin screen | `ST4CP6`, `ST4CP5` |
| 75 | `YT4CP8` | T4 | Yug | Timeline | `RT4CP4`, `ST4CP5` |
| 76 | `DT4CP6` | T4 | Devansh | Conflict API | `DT4CP5`, `ST4CP3`, `RT4CP3` |
| 77 | `DT4CP7` | T4 | Devansh | Patient list screen | `DT4CP3`, `ST4CP5` |
| 78 | `RT4CP6` | T4 | Rishabh | Fact review screen | `RT4CP4`, `YT4CP5`, `ST4CP5` |
| 79 | `RT4CP7` | T4 | Rishabh | Summary generation | `RT4CP4`, `ST4CP4`, `YT4CP5` |
| 80 | `ST7CP1` | T7 | Samarth | Validation and security eval cases | `DT4CP1` |
| 81 | `YT7CP1` | T7 | Yug | Extraction eval cases | `DT4CP1` |
| 82 | `YT8CP1` | T8 | Yug | Upload guardrails | `YT4CP5` |
| 83 | `ST8CP1` | T8 | Samarth | Threat model skeleton | `YT4CP2` |

## Stage 7 (Fri Nov 27): remaining screens, search, and threats

| # | Checkpoint | Task | Owner | What | Needs |
|---|---|---|---|---|---|
| 84 | `ST4CP9` | T4 | Samarth | Evidence search | `ST4CP7`, `RT4CP6` |
| 85 | `RT4CP8` | T4 | Rishabh | Summary screen | `RT4CP7`, `ST4CP5` |
| 86 | `DT4CP8` | T4 | Devansh | Conflicts screen | `DT4CP6`, `YT4CP5`, `ST4CP5` |
| 87 | `DT4CP9` | T4 | Devansh | Patient list status | `DT4CP6`, `DT4CP7`, `RT4CP7` |
| 88 | `ST8CP2` | T8 | Samarth | Access-control tests | `ST4CP3`, `YT4CP5`, `DT4CP6`, `RT4CP4`, `RT4CP7`, `ST4CP9` |
| 89 | `YT7CP2` | T7 | Yug | Extraction scorer | `DT7CP1`, `YT4CP6` |
| 90 | `RT7CP2` | T7 | Rishabh | Summary scorer | `DT7CP1`, `RT4CP7` |
| 91 | `YT8CP2` | T8 | Yug | Threats: upload path | `ST8CP1`, `YT4CP6` |
| 92 | `DT8CP1` | T8 | Devansh | Threats: conflict path | `ST8CP1`, `DT4CP5` |
| 93 | `RT8CP1` | T8 | Rishabh | Threats: notes and summary | `ST8CP1`, `RT4CP7` |
| 94 | `DT10CP1` | T10 | Devansh | Video script | nothing |

## Stage 8 (Sat Nov 28): deployed check, evaluation run, and feature freeze

| # | Checkpoint | Task | Owner | What | Needs |
|---|---|---|---|---|---|
| 95 | `YT4CP9` | T4 | Yug | Model-detected contradictions (C5) | `ST4CP9`, `DT4CP5` |
| 96 | `RT4CP9` | T4 | Rishabh | Accessibility pass | `ST4CP5`, `ST4CP8`, `ST4CP9`, `YT4CP7`, `YT4CP8`, `DT4CP7`, `DT4CP8`, `DT4CP9`, `RT4CP6`, `RT4CP8` |
| 97 | `RT6CP1` | T6 | Rishabh | Deployed workflow check | `ST4CP8`, `ST4CP9`, `YT4CP7`, `YT4CP8`, `DT4CP8`, `DT4CP9`, `RT4CP8`, `YT6CP2`, `DT6CP1` |
| 98 | `RT8CP2` | T8 | Rishabh | Human control | `RT4CP6`, `RT4CP8`, `DT4CP8` |
| 99 | `ST7CP2` | T7 | Samarth | Validation and security scorer | `DT7CP1`, `ST4CP4`, `ST4CP9` |
| 100 | `ST8CP3` | T8 | Samarth | Fairness test | `YT4CP6`, `DT4CP5`, `RT4CP7`, `DT7CP1`, `DT4CP1` |
| 101 | `DT7CP3` | T7 | Devansh | Full evaluation run | `YT7CP1`, `YT7CP2`, `ST7CP1`, `ST7CP2`, `RT7CP1`, `RT7CP2`, `DT7CP2`, `DT4CP5` |
| 102 | `YT3CP4` | T3 | Yug | Spec: match what was built | `YT4CP9` |
| 103 | `DT3CP4` | T3 | Devansh | Spec: match what was built | `DT4CP9` |

## Stage 9 (Sun Nov 29): fixes, READMEs, and video clips

| # | Checkpoint | Task | Owner | What | Needs |
|---|---|---|---|---|---|
| 104 | `ST7CP3` | T7 | Samarth | Fix own eval failures | `DT7CP3` |
| 105 | `YT7CP3` | T7 | Yug | Fix own eval failures | `DT7CP3` |
| 106 | `DT7CP4` | T7 | Devansh | Fix own eval failures | `DT7CP3` |
| 107 | `RT7CP3` | T7 | Rishabh | Fix own eval failures | `DT7CP3` |
| 108 | `ST5CP2` | T5 | Samarth | Close own test gaps | `ST4CP9`, `DT5CP1` |
| 109 | `YT5CP2` | T5 | Yug | Close own test gaps | `YT4CP9`, `DT5CP1` |
| 110 | `DT5CP2` | T5 | Devansh | Close own test gaps | `DT4CP9`, `DT5CP1` |
| 111 | `RT5CP2` | T5 | Rishabh | Close own test gaps | `RT4CP9`, `DT5CP1` |
| 112 | `ST3CP4` | T3 | Samarth | Spec: match what was built | `ST4CP9` |
| 113 | `DT8CP2` | T8 | Devansh | SAST and secret findings | every T4 checkpoint |
| 114 | `ST9CP1` | T9 | Samarth | Backend README | `ST4CP9` |
| 115 | `RT9CP1` | T9 | Rishabh | Frontend README | `RT4CP9` |
| 116 | `DT9CP1` | T9 | Devansh | Eval and data READMEs | `DT7CP3` |
| 117 | `YT9CP1` | T9 | Yug | Root README | `RT6CP1` |
| 118 | `RT10CP1` | T10 | Rishabh | Video: how the AI works | `DT10CP1` |
| 119 | `ST10CP1` | T10 | Samarth | Video: record own screens | `DT10CP1`, `RT6CP1` |
| 120 | `YT10CP1` | T10 | Yug | Video: record own screens | `DT10CP1`, `RT6CP1` |
| 121 | `DT10CP2` | T10 | Devansh | Video: record own screens | `DT10CP1`, `RT6CP1` |
| 122 | `RT10CP2` | T10 | Rishabh | Video: record own screens | `DT10CP1`, `RT6CP1` |

## Stage 10 (Mon Nov 30): final documents, video, checklist, and rehearsal

| # | Checkpoint | Task | Owner | What | Needs |
|---|---|---|---|---|---|
| 123 | `DT7CP5` | T7 | Devansh | Final eval results and report | `ST7CP3`, `YT7CP3`, `DT7CP4`, `RT7CP3`, `ST8CP3` |
| 124 | `YT8CP3` | T8 | Yug | No-secrets check | every T4 checkpoint |
| 125 | `ST8CP4` | T8 | Samarth | Finish the threat model | `YT8CP2`, `DT8CP1`, `RT8CP1`, `DT8CP2` |
| 126 | `RT10CP3` | T10 | Rishabh | Video: assemble | `ST10CP1`, `YT10CP1`, `DT10CP2`, `RT10CP1`, `RT10CP2` |
| 127 | `ST10CP2` | T10 | Samarth | Video: frame check | `RT10CP3` |
| 128 | `DT9CP2` | T9 | Devansh | Fresh-clone check | `YT9CP1` |
| 129 | `RT3CP4` | T3 | Rishabh | Spec: changes and final merge | `ST3CP4`, `YT3CP4`, `DT3CP4`, `RT4CP9`, `RT8CP2` |
| 130 | `RT11CP1` | T11 | Rishabh | Demo plan | `RT6CP1` |
| 131 | `DT11CP1` | T11 | Devansh | Demo inputs | `DT6CP1`, `RT6CP1` |
| 132 | `ST11CP1` | T11 | Samarth | Q&A sheet | `ST8CP4`, `DT7CP5` |
| 133 | `YT11CP1` | T11 | Yug | Backup plan | `RT10CP3` |
| 134 | `ST9CP2` | T9 | Samarth | Member document | `ST7CP3`, `ST8CP4`, `ST10CP2` |
| 135 | `YT9CP2` | T9 | Yug | Member document | `YT7CP3`, `YT8CP3`, `RT10CP3` |
| 136 | `DT9CP3` | T9 | Devansh | Member document | `DT7CP5`, `DT9CP2` |
| 137 | `RT9CP2` | T9 | Rishabh | Member document | `RT7CP3`, `RT3CP4` |
| 138 | `RT9CP3` | T9 | Rishabh | Submission checklist | every checkpoint above, except T11 |
| 139 | `ST11CP2` | T11 | Samarth | Rehearse the demo | `RT11CP1`, `DT11CP1`, `ST11CP1` |
| 140 | `YT11CP2` | T11 | Yug | Rehearse the demo | `RT11CP1`, `DT11CP1`, `YT11CP1` |
| 141 | `DT11CP2` | T11 | Devansh | Rehearse the demo | `RT11CP1`, `DT11CP1` |
| 142 | `RT11CP2` | T11 | Rishabh | Rehearse the demo | `RT11CP1`, `DT11CP1` |

## After Nov 30

These dates are fixed by the course. Nothing new is built after Nov 30.

1. Tue Dec 1, 11:59 PM: the proposal changes are due. The T2 checkpoints merged them by Nov 27.
2. Tue Dec 8, 11:59 PM: final submission. Everything is on `main` by Nov 30.
3. Thu Dec 10: the second timed rehearsal of the 10-minute demo, with every member.
4. Fri Dec 11, 5:05 to 7:05 PM: the expo. Two members present, one in each block, and every member evaluates other projects in Showcase.
