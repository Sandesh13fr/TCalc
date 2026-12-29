"""Audit recorded usage, or replay each patch on its historical source tree."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
TASKS = {
    "team": (HERE.parent / "team-preference-pairs", [
        "apps/cli/src/commands/recommend.ts",
        "packages/recommender/src/recommendModels.ts",
    ], ["apps/cli/tests/recommendCommand.test.ts", "packages/recommender/tests/recommendModels.test.ts"]),
    "catalog": (HERE / "catalog", [
        "apps/vscode-extension/src/commands/updateModelCatalogCommand.ts",
        "packages/model-catalog/src/loadModelCatalog.ts",
    ], ["packages/model-catalog/tests/loadModelCatalog.test.ts", "held.test.ts"]),
    "tokens": (HERE / "tokens", [
        "packages/mcp-server/src/tools/estimateFilesTokensTool.ts",
        "packages/mcp-server/package.json",
    ], ["packages/mcp-server/tests/estimateFilesTokensTool.test.ts", "held.test.ts"]),
}
ARMS = ["control", "a1", "b1", "a2", "b2", "a3", "b3"]


def read(file):
    return file.read_text(encoding="utf-8-sig")


def records(task):
    data = json.loads(read(TASKS[task][0] / "results.json"))
    runs = {r.get("arm", r.get("run")): r for r in data["runs"]}
    if len(data["runs"]) != len(ARMS) or set(runs) != set(ARMS):
        raise ValueError(f"{task}: expected a control and three complete pairs")
    return data["commit"], runs


def audit(fresh=None):
    overall = []
    for task in TASKS:
        _, runs = records(task) if fresh is None else fresh[task]
        pairs = []
        for arm in ARMS[1:]:
            run = runs[arm]
            usage = run["usage"]
            inp, cached, out = (usage[k] for k in ("input_tokens", "cached_input_tokens", "output_tokens"))
            if not 0 <= cached <= inp or out < 0 or (fresh is None and not run["edits"]):
                raise ValueError(f"Invalid record {task}/{arm}")
            ok = run["passed"] == run["total"] > 0 and not run["failed"] and run.get("typecheck", True)
            pairs.append((inp + out, inp - cached, inp - cached + out, int(ok)))
        overall.extend(pairs)
        report(task, pairs)
    report("combined", overall)


def report(task, rows):
    print(task)
    for label, values in zip(["total", "uncached input", "uncached + output", "passing fixes"], zip(*rows)):
        a, b = sum(values[::2]), sum(values[1::2])
        change = f"{(b / a - 1):+.2%}" if a else "N/A"
        print(f"  {label:20} {a:10,} -> {b:10,}  {change}")


def extract(commit, dest):
    archive = dest.parent / "source.tar"
    subprocess.run(["git", "archive", "--format=tar", "-o", archive, commit], cwd=ROOT, check=True)
    with tarfile.open(archive) as contents:
        contents.extractall(dest, filter="data")


def link_dependency(work, name, source):
    link = work / "node_modules" / name
    link.parent.mkdir(parents=True, exist_ok=True)
    target = (source / "node_modules" / name).resolve(strict=True)
    if os.name == "nt":
        subprocess.run(["powershell.exe", "-NoProfile", "-Command",
                        "New-Item -ItemType Junction -Path $env:BENCH_LINK -Target $env:BENCH_TARGET | Out-Null"],
                       env=dict(os.environ, BENCH_LINK=str(link), BENCH_TARGET=str(target)), check=True)
    else:
        link.symlink_to(target, target_is_directory=True)


def prepare(task, work):
    folder, files, tests = TASKS[task]
    shutil.copy(HERE / "eval.config.mjs", work)
    if task == "team":
        shutil.copy(folder / "recommendCommand.test.ts", work / tests[0])
    else:
        shutil.copy(folder / "held.test.ts", work)
    if task == "catalog":
        shutil.copy(folder / "vscode.ts", work)
    if task == "tokens":
        for name in ["zod", "@modelcontextprotocol/sdk"]:
            link_dependency(work, name, ROOT / "packages/mcp-server")
        link_dependency(work, "typescript", ROOT)
    options = {
        "composite": False, "noEmit": True, "rootDir": ".",
        "typeRoots": [(ROOT / p).as_posix() for p in ["node_modules/@types", "apps/vscode-extension/node_modules/@types"]],
        "types": ["node", "vscode"],
        "paths": {"@wma/*": ["./packages/*/src/index.ts"],
                  "ignore": [(ROOT / "packages/scanner/node_modules/ignore/index.d.ts").as_posix()]},
    }
    config = {"extends": "./tsconfig.base.json", "compilerOptions": options,
              "files": [f for f in files if f.endswith(".ts")], "include": []}
    (work / "check.json").write_text(json.dumps(config), encoding="utf8")


def apply_edits(work, allowed, edits):
    for edit in edits:
        name = edit["file"]
        if name not in allowed:
            raise ValueError(f"Unexpected edit to {name}")
        file = work / name
        text = read(file)
        if text.count(edit["old"]) != 1:
            raise ValueError(f"Expected one matching original in {name}")
        file.write_text(text.replace(edit["old"], edit["new"]), encoding="utf8")


def replay(task, fresh=None):
    commit, runs = records(task)
    _, files, tests = TASKS[task]
    with tempfile.TemporaryDirectory(prefix="tcalc-") as tmp:
        source = Path(tmp) / "source"
        extract(commit, source)
        for arm in ARMS:
            row = runs[arm]
            work = Path(tmp) / arm
            shutil.copytree(source, work)
            prepare(task, work)
            is_new = fresh is not None and arm != "control"
            if is_new:
                events = [json.loads(line) for line in read(fresh / task / (arm + ".jsonl")).splitlines()]
                usage, = [event["usage"] for event in events if event["type"] == "turn.completed"]
                edits = json.loads(read(fresh / task / (arm + ".answer")))["edits"]
                row = runs[arm] = {"usage": usage, "edits": edits, "passed": 0, "total": runs["control"]["total"]}
            try:
                apply_edits(work, files, row.get("edits", []))
            except ValueError as error:
                if not is_new:
                    raise
                row["failed"] = [str(error)]
                print(task, arm, error)
                continue
            env = dict(os.environ, TEST_IGNORE_PATH=(ROOT / "packages/scanner/node_modules/ignore/index.js").as_posix())
            test = subprocess.run(["node", ROOT / "node_modules/vitest/vitest.mjs", "run",
                                   "--config", "eval.config.mjs", *tests, "--reporter=json"],
                                  cwd=work, env=env, stdout=subprocess.PIPE)
            stats = json.loads(test.stdout)
            failed = [a["title"] for s in stats["testResults"] for a in s["assertionResults"] if a["status"] == "failed"]
            if is_new:
                types = subprocess.run(["node", ROOT / "node_modules/typescript/bin/tsc", "-p", "check.json"], cwd=work)
                row.update(passed=stats["numPassedTests"], failed=failed, typecheck=types.returncode == 0)
                if test.returncode and not failed:
                    row["failed"] = ["Test suite error"]
                print(task, arm, row["passed"], "/", row["total"], "typecheck", row["typecheck"])
                continue
            if (test.returncode != int(arm == "control") or sorted(failed) != sorted(row["failed"])
                    or stats["numPassedTests"] != row["passed"] or stats["numTotalTests"] != row["total"]
                    or any(s.get("message") for s in stats["testResults"])):
                raise RuntimeError(f"{task}/{arm}: unexpected test outcome: {stats}")
            subprocess.run(["node", ROOT / "node_modules/typescript/bin/tsc", "-p", "check.json"], cwd=work, check=True)
            print(f"{task}/{arm}: {row['passed']}/{row['total']} as recorded, types OK", flush=True)


    return commit, runs


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--replay", action="store_true")
    mode.add_argument("--fresh", type=Path, help="evaluate reviewed answers from collect.py")
    args = parser.parse_args()
    if args.fresh:
        results = {task: replay(task, args.fresh) for task in TASKS}
        (args.fresh / "scores.json").write_text(json.dumps(results, indent=2), encoding="utf8")
        audit(results)
    else:
        audit()
        if args.replay:
            for task_name in TASKS:
                replay(task_name)
