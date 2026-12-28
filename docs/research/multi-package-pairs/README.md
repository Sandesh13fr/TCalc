# Repo map benchmark

We asked Codex to fix three bugs that crossed package boundaries. Each task had three trials without a map (a1–a3) and three with one (b1–b3). Each numbered pair used the same source snapshot, prompt, tool permissions and response schema. The control is the original buggy source. It contributes no agent tokens.

| Task | Starting revision | Tests passed before edits | Tests passed per fix | Inputs and records |
| --- | --- | ---: | ---: | --- |
| CLI team preferences and ranking | [df33712](https://github.com/Sandesh13fr/TCalc/commit/df33712ac1b65227008c249efa4038a1baac12ae) | 26/31 | 31/31 | [Prompt](../team-preference-pairs/prompt.txt) · [Map](../team-preference-pairs/map.md) · [Results](../team-preference-pairs/results.json) |
| Catalog loader and VS Code diagnostics | [cf73bb7](https://github.com/Sandesh13fr/TCalc/commit/cf73bb7707f68aedf1896b0a70868feea67cd374) | 8/12 | 12/12 | [Prompt](catalog/prompt.txt) · [Map](catalog/map.md) · [Results](catalog/results.json) |
| MCP estimates and scanner parity | [5f95d35](https://github.com/Sandesh13fr/TCalc/commit/5f95d35ed58633004da74ffa9e29aab09903ce29) | 7/14 | 14/14 | [Prompt](tokens/prompt.txt) · [Map](tokens/map.md) · [Results](tokens/results.json) |

## Verify the numbers

Run from the repository root with Python 3.12 or later. The default command uses only the standard library and the three JSON files. It checks for complete pairs, sums the recorded usage and counts passing fixes.

```bash
python docs/research/multi-package-pairs/score.py
```

| Metric | Without map | With map | Change |
| --- | ---: | ---: | ---: |
| Total input and output | 1,735,239 | 1,496,149 | −13.78% |
| Uncached input | 270,451 | 272,122 | +0.62% |
| Uncached input plus output | 278,215 | 278,832 | +0.22% |
| Fixes passing targeted checks | 9/9 | 9/9 | 0 |

Each record contains the runner's turn-completed usage, tool activity and exact replacement edits. Total equals input_tokens + output_tokens. Cached input is included in input_tokens, and reasoning tokens are included in output_tokens. Subtract cached_input_tokens once to obtain uncached input. Changes use the sum across all runs in each condition, divided by the corresponding baseline sum. The older [two-task CSV](summary.csv) covers only catalog and MCP runs.

## Replay the patches without an AI account

Use a full Git clone with the historical commits above, Node.js 22 or 24, pnpm 11.5.2 and Python 3.12+. If a shallow clone lacks those commits, fetch the full Development history. Run from the root.

```bash
pnpm install --frozen-lockfile
python docs/research/multi-package-pairs/score.py --replay
```

The script extracts each commit into a temporary directory, checks the exact failing tests on the control, then applies each patch to a separate copy. Every replacement must match exactly once. It runs Vitest and a targeted TypeScript check against that copy. A successful replay ends with tokens/b3 passing 14/14 and exits with status zero. Each condition should pass 171 test executions across nine fixes.

- [Team tests](../team-preference-pairs/recommendCommand.test.ts) use temporary team policies and tied models. The harness also runs the historical recommender tests.
- [Catalog tests](catalog/held.test.ts) use a [VS Code stub](catalog/vscode.ts), real temporary files and simulated EACCES. The first probe used a file as a directory, which returned ENOENT on Windows. We replaced it with controlled EACCES and rescored the unchanged patches and control.
- [MCP tests](tokens/held.test.ts) compare the same files and batch totals with scanner output and check the workspace dependency declaration. Catalog and MCP trials also run the corresponding historical package test file.

The evaluator resolves workspace packages directly from the extracted source, using dependencies installed from the benchmark checkout. It checks the affected code paths. Full builds, extension-host tests and per-patch lockfile installs are outside this measurement.

## Run a fresh comparison

The original runs used Codex CLI 0.162.1 on Windows with its account-default model. The exact model identifier was not recorded. Each ephemeral session could search and read its checkout through [two MCP tools](checkout.mjs). Search returned up to four matches per file and 14,000 characters total. Reads returned up to 22,000 characters. Agents submitted [structured edits](schema.json) before seeing the held-out tests. The map condition appended a saved Markdown map generated with a 2,000-token budget. Temporary root paths in the saved maps are redacted.

Install ripgrep and sign in to Codex CLI. The next command starts 18 new model sessions using your account and saves event logs, read logs and edits in a new directory outside the repository. Pass `--model MODEL_ID` to select an available model. Review the generated .answer files before executing the proposed code in the second command.

```bash
python -B docs/research/multi-package-pairs/collect.py ../tcalc-trials
python docs/research/multi-package-pairs/score.py --fresh ../tcalc-trials
```

The second command writes scores.json in the trial directory. The original sessions ran concurrently within tasks. The collector runs sequentially so a single account can repeat the protocol. Cache reuse, model versions, tool choices and scheduling can change usage. The saved records support auditing the arithmetic and replaying correctness. Fresh runs produce new observations. The aggregate reduction came from cached input, and the MCP task used more total tokens with a map. These experiments do not establish a general cost saving.
