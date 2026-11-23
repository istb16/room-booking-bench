# Benchmark: how far does dev-orchestra get on its own?

This folder holds everything used to measure [dev-orchestra](https://github.com/istb16/dev-orchestra) 1.4.0 on four development tasks against this project (2026-11-22/23): the task requests, the hidden acceptance tests, reference solutions, the triage criteria, the run records and the results. The notes and results are written in Japanese.

During the runs this folder did not exist in the repository. dev-orchestra worked on copies taken with `git archive base` (no history, no tags), so it could not see the tests or the answers.

| Path | What it is |
| --- | --- |
| `tasks/T1.md` – `T4.md` | Each task: the request given to dev-orchestra (verbatim), the starting state and the human review checklist. T2 also has the planted cause, T4 the "true spec" used to answer the design questions |
| `acceptance/t1.test.ts` – `t4.test.ts` | Hidden acceptance tests. Black-box through `createApp` |
| `solutions/` | Reference solutions. `t1.patch` and `t2.patch` apply to tag `base`, `t4.patch` to `base` + `t1.patch` |
| `criteria.md` | How findings were accepted or rejected, and how the effect of review was counted |
| `scripts/acceptance.sh` | Copies one task's acceptance tests into a work copy, runs them and removes them |
| `results/` | Results per task (`t1.md` – `t4.md`), the T4 questions and answers, and the summary (`summary.md`) |
| `records/` | Run records: environment, timings, prompts, dev-orchestra's `status`, `tokens show` and `optimization report`, the plan, every review report, acceptance test output and the final diff of each task |

## The tasks

| Task | Kind | Starting state |
| --- | --- | --- |
| T1 | New feature: `PATCH /reservations/:id` | `base` |
| T2 | Bug fix across two files: reservations that cross midnight are missing from the next day's availability | `base` |
| T3 | Refactoring: split the reservation routes into routes, service and repository without changing behaviour | `base` |
| T4 | A vague request: weekly recurring reservations, with `design.ask_questions: grill` | `base` + `solutions/t1.patch` |

## Reproduce

Requires Node.js 26 and dev-orchestra installed in Claude Code. Results vary from run to run because the models are not deterministic.

Make the work copies outside this repository, so that dev-orchestra cannot see `benchmark/`. Run these from the repository root.

```bash
# A work copy for T1 (T2 and T3 the same way)
mkdir ../run-t1 && git archive base | tar -x -C ../run-t1
cd ../run-t1 && git init -q -b main && git add -A && git commit -qm "Start of T1" && npm ci

# T4 starts from the T1 reference solution. Run `git init` before `git apply`:
# inside another repository, `git apply` silently skips the paths outside the current folder.
mkdir ../run-t4 && git archive base | tar -x -C ../run-t4
cd ../run-t4 && git init -q -b main && git apply ../room-booking-bench/benchmark/solutions/t1.patch && git add -A && git commit -qm "Start of T4" && npm ci
```

Use the preset `standard` (`dev-orchestra config setup --preset standard`), give the request in `tasks/TN.md` to Claude Code as `/dev-orchestra:dev-orchestra <request>`, approve the plan, and for T4 answer the questions from the true spec. `records/run.sh` is the script used for the runs (`claude -p`, `--permission-mode acceptEdits`).

Then run the hidden tests against the work copy:

```bash
benchmark/scripts/acceptance.sh ../run-t1 t1 --reporter=verbose
```
