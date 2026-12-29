"""Collect fresh Codex sessions separately from the recorded benchmark."""
import argparse
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

from score import HERE, TASKS, ARMS, extract, read, records


def collect(task, arm, output, model):
    folder = TASKS[task][0]
    commit, _ = records(task)
    prompt = read(folder / "prompt.txt")
    if arm.startswith("b"):
        prompt += "\nRepository map:\n" + read(folder / "map.md")
    base = output / task
    base.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="tcalc-run-") as tmp:
        checkout = Path(tmp) / arm
        extract(commit, checkout)
        args = [str(HERE / "checkout.mjs"), str(checkout), str(base / (arm + ".reads"))]
        command = [
            shutil.which("codex.exe") or shutil.which("codex.cmd") or "codex",
            "exec", "--ignore-user-config", "--ephemeral", "--skip-git-repo-check",
            "--sandbox", "read-only", "--json", "-C", str(checkout),
            "-c", 'mcp_servers.checkout.command="node"',
            "-c", "mcp_servers.checkout.args=" + json.dumps(args),
            "-c", 'mcp_servers.checkout.tools.read.approval_mode="approve"',
            "-c", 'mcp_servers.checkout.tools.search.approval_mode="approve"',
            "--output-schema", str(HERE / "schema.json"), "-o", str(base / (arm + ".answer")),
        ]
        if model:
            command.extend(["-m", model])
        with (base / (arm + ".jsonl")).open("wb") as events:
            subprocess.run(command + ["-"], input=prompt.encode(), stdout=events, check=True)
        events = [json.loads(line) for line in read(base / (arm + ".jsonl")).splitlines()]
        turns = [e["usage"] for e in events if e["type"] == "turn.completed"]
        if len(turns) != 1 or not (base / (arm + ".reads")).exists():
            raise RuntimeError(f"Check usage and checkout access for {task}/{arm}")
        print(task, arm, turns[0], flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--model")
    options = parser.parse_args()
    for tool in ["codex", "rg", "git", "node"]:
        if not shutil.which(tool):
            parser.error(f"Missing {tool}")
    output = options.output.resolve()
    output.mkdir(parents=True, exist_ok=False)
    (output / "runner.json").write_text(json.dumps({
        "model": options.model or "default",
        "version": subprocess.check_output(["codex", "--version"], text=True).strip() if shutil.which("codex.exe") or not shutil.which("codex.cmd") else "see session logs",
    }))
    for name in TASKS:
        for arm in ARMS[1:]:
            collect(name, arm, output, options.model)
