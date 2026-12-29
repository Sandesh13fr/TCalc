<p align="center">
  <img src="./assets/readme/hero.svg" width="100%" alt="TCalc scans a local workspace and helps create a budgeted map for coding agents">
</p>

<p align="center">
  <a href="https://marketplace.visualstudio.com/items?itemName=Sandesh13fr.tcalc"><img alt="VS Code Marketplace" src="https://img.shields.io/badge/VS_Code-Marketplace-007ACC?logo=visualstudiocode&logoColor=white"></a>
  <a href="https://open-vsx.org/extension/Sandesh13fr/tcalc"><img alt="Open VSX" src="https://img.shields.io/badge/Open_VSX-TCalc-C160EF"></a>
  <a href="https://github.com/Sandesh13fr/TCalc/releases"><img alt="GitHub release" src="https://img.shields.io/github/v/release/Sandesh13fr/TCalc?logo=github"></a>
  <a href="https://tcalc-one.vercel.app/"><img alt="TCalc website" src="https://img.shields.io/badge/website-TCalc-1968FF"></a>
  <a href="https://github.com/Sandesh13fr/TCalc/actions/workflows/ci.yml"><img alt="CI status" src="https://github.com/Sandesh13fr/TCalc/actions/workflows/ci.yml/badge.svg"></a>
  <a href="./LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-3BA4FF"></a>
</p>

<p align="center">
  Give your coding agent a map of the repository before it starts reading files. TCalc scans your workspace and uses your token budget as a target when building the map.<br>
  <strong>Everything runs locally: no telemetry, cloud calls, or source upload.</strong>
</p>

<p align="center">
  <a href="#generate-your-first-repo-map">Generate a repo map</a> ·
  <a href="#repo-map-benchmark">Benchmark</a> ·
  <a href="#start-in-vs-code">Install</a> ·
  <a href="#use-the-cli">CLI</a> ·
  <a href="#connect-your-coding-agent">Coding agents</a>
  &middot; <a href="https://tcalc-one.vercel.app/">Website</a>
</p>

## Generate your first repo map

Install the [VS Code extension](https://marketplace.visualstudio.com/items?itemName=Sandesh13fr.tcalc), open your project, and run **TCalc: Scan Workspace** from the Command Palette. Then run **TCalc: Generate Repo Map**, choose a map type and token budget, and save the generated `repo-map.md`. Give that map to your coding agent as a starting point and let it open the source files needed for the task.

<img src="./docs/assets/screenshots/repo-map.png" width="100%" alt="A TCalc repo map generated within a token budget">

The map summarizes repository structure and symbols; it does not contain full source file bodies. It helps an agent choose where to look, but it does not replace reading code or running tests. TCalc applies workspace ignore rules and safety exclusions while scanning.

## Repo map benchmark

Across nine paired runs on three TCalc bugs, Codex used **13.8% fewer total tokens** with a repo map. All 18 fixes passed their targeted tests and TypeScript checks. The difference came from cached input. Uncached input rose **0.6%**, from 270,451 to 272,122 tokens.

| Bug and raw results | Without map | With map | Change in total tokens |
| --- | ---: | ---: | ---: |
| [Team preferences lost during ranking](./docs/research/team-preference-pairs/results.json) | 545,660 | 380,149 | −30.3% |
| [VS Code hid catalog errors](./docs/research/multi-package-pairs/catalog/results.json) | 587,400 | 466,784 | −20.5% |
| [MCP and scanner token counts disagreed](./docs/research/multi-package-pairs/tokens/results.json) | 602,179 | 649,216 | +7.8% |
| **Total** | **1,735,239** | **1,496,149** | **−13.8%** |

Each pair started from the same historical commit with the same task and checkout tools. One run also received a map generated with a 2,000-token budget. Totals include all reported input and output, including the map. These results cover three tasks and measure token usage, not billing.

[Read the methodology and replay the fixes](./docs/research/multi-package-pairs/README.md) or check the totals locally with Python 3.12+.

```bash
python docs/research/multi-package-pairs/score.py
```

## Start in VS Code

Install **TCalc** from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=Sandesh13fr.tcalc) or [Open VSX](https://open-vsx.org/extension/Sandesh13fr/tcalc). With the `code` command on your PATH, the Marketplace extension also installs in one line:

```bash
code --install-extension Sandesh13fr.tcalc
```

Open a workspace, run **TCalc: Scan Workspace**, then **TCalc: Generate Repo Map**. For the broader guided flow, run:

```text
Command Palette → TCalc: Quick Start
```

The guided flow scans the open workspace, sets a goal, compares models, and opens the dashboard. You can also install a downloaded release directly:

```bash
code --install-extension tcalc-*.vsix
```

See the [VSIX installation guide](./docs/install-vsix.md) for the local package workflow. A source-built [JetBrains plugin](./docs/jetbrains-plugin.md) is also available as an MVP for IntelliJ-based IDEs.

## Use the CLI

The standalone CLI is not published as an installable package yet. To use it now, build from source and generate a map:

Building from source needs **Node.js 22** and **pnpm 11.5.2**. For the fork, clone, and setup walkthrough, see [CONTRIBUTING.md](./CONTRIBUTING.md).

```bash
pnpm install
pnpm build

pnpm cli repo-map ./my-project --budget 8000
pnpm cli repo-map ./my-project --budget 8000 --output repo-map.md
```

The output path is optional. The first command prints the map; the second saves it. Other commands scan workspaces, recommend models, generate agent rules and reports, validate model catalogs, create MCP configs, and start the local MCP server. Run `pnpm cli --help` for the complete command list. Standalone CLI packaging is tracked in [#277](https://github.com/Sandesh13fr/TCalc/issues/277); bundled catalog portability is tracked in [#17](https://github.com/Sandesh13fr/TCalc/issues/17).

### Ignore sources and precedence

TCalc applies ignore patterns in this order, with later matching rules taking precedence under normal gitignore semantics:

1. root `.gitignore`;
2. root `.cursorignore`;
3. root `.aiderignore`;
4. root `.continueignore`;
5. root `.tcalcignore`;
6. any explicit additional ignore files supplied by an integration;
7. nested `.gitignore` files, scoped to their containing directory;
8. workspace `exclude` patterns from TCalc configuration.

Nested ignore discovery skips version-control metadata and directories already excluded by higher-level rules. As with Git, a file cannot be re-included when its parent directory remains ignored. File-size, binary, generated-file, secret, and other safety exclusions are applied separately after path ignores and cannot be weakened by a negated ignore rule.

## Choose a privacy mode

TCalc applies the same privacy setting in its CLI, VS Code UI, and shared configuration:

| Mode | Recommendation guarantee |
| --- | --- |
| `local-first` (default) | Only catalog entries with `supportsLocal: true` are eligible. Cloud models and hybrid entries without a verified local execution path are rejected. If none qualify, TCalc reports that no eligible model is available instead of silently falling back to cloud execution. |
| `cloud-ok` | Cloud, hybrid, and local catalog entries may be recommended according to fit, quality, and cost. This expands recommendation eligibility; it does not upload source code or invoke a provider by itself. |

Set `privacyMode` in the workspace's `.tcalc.json` or use the corresponding privacy selector exposed by the CLI/VS Code integration. For example:

```json
{
  "privacyMode": "local-first"
}
```

Workspace scanning, token estimation, repo-map generation, and reports remain local in both modes. Selecting `cloud-ok` only permits cloud-capable models to appear in recommendations; any later provider execution and credentials are controlled by the user's chosen external tool.

## Explore the scan and model recommendations

<img src="./docs/assets/screenshots/dashboard.png" width="100%" alt="TCalc dashboard showing workspace token totals, model recommendations, and token-heavy files and folders">

TCalc also estimates tokens by file, folder, and language. Its model comparison uses the scanned context, selected goal, catalog data, and estimated costs to show options. These are planning estimates, not measured coding-agent token usage or a guarantee that a model will complete a task.

<img src="./docs/assets/screenshots/model-comparison.png" width="100%" alt="TCalc model comparison with fit, context, and estimated cost">

## Connect your coding agent

TCalc can expose the same scan, recommendation, repo-map, rules, and report capabilities over stdio MCP. It also generates agent rule files and client configuration without uploading source code.

| Tool | Integration | Guide |
| --- | --- | --- |
| [Cursor](https://cursor.com/) | MCP + `.cursorrules` | [Setup](./docs/integrations/cursor.md) |
| [Continue](https://continue.dev/) | MCP | [Setup](./docs/integrations/continue.md) |
| [Claude Desktop](https://claude.ai/download) | MCP | [Setup](./docs/integrations/claude-desktop.md) |
| [Claude Code](https://docs.anthropic.com/en/docs/claude-code) | MCP + `CLAUDE.md` | [Setup](./docs/integrations/claude-code.md) |
| [Cline](https://github.com/cline/cline) | MCP | [Setup](./docs/integrations/cline.md) |
| [Roo](https://github.com/RooVeteran/Roo) | MCP | [Setup](./docs/integrations/roo.md) |
| Any stdio MCP client | MCP | [Generic setup](./docs/integrations/generic-mcp.md) |

```bash
# Generate a client config
pnpm cli mcp-config --target cursor
pnpm cli mcp-config --target continue --output continue-mcp.yaml

# Start the experimental local server
pnpm cli mcp
```

<img src="./docs/assets/screenshots/agent-rules.png" width="100%" alt="Goal-aware AGENTS.md rules generated by TCalc for a scanned workspace">

> [!NOTE]
> The MCP server is an experimental MVP: stdio transport only, with no hosted mode. Repo maps are structural and do not expose full source file bodies. See the [MCP documentation](./docs/mcp-server.md) for tools, resources, prompts, security boundaries, and current limits.

## Repository map

<details>
<summary><strong>Packages and applications</strong></summary>

| Package | Role |
| --- | --- |
| `@wma/core` | Shared types, configuration, and constants |
| `@wma/scanner` | Workspace discovery, ignores, and classification |
| `@wma/tokenizers` | Heuristic and provider-specific token estimation |
| `@wma/model-catalog` | Model metadata and catalog validation |
| `@wma/recommender` | Goal-aware fit, scoring, and cost estimates |
| `@wma/repo-map` | Context-budgeted structural maps and symbols |
| `@wma/agent-rules` | Rules for Codex, Claude Code, Cursor, and other agents |
| `@wma/reports` | Markdown and JSON reports |
| `@wma/mcp-server` | Local stdio MCP tools, resources, and prompts |
| `apps/cli` | Commander-based CLI |
| `apps/vscode-extension` | VS Code dashboard and commands |
| `apps/jetbrains-plugin` | IntelliJ Platform plugin MVP |
| `apps/dashboard` | Next.js website, documentation, local report viewer, and optional report service |

</details>

## Project guides

### First contribution? Start here

[![First-timers-only friendly](https://img.shields.io/badge/first--timers--only-friendly-blue.svg?style=flat-square)](https://www.firsttimersonly.com/)

Browse [available beginner issues](https://github.com/Sandesh13fr/TCalc/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22%20label%3Aup-for-grabs%20no%3Aassignee) and read the [first-contribution walkthrough](./CONTRIBUTING.md#your-first-open-source-contribution). Tasks labelled `first-timers-only` are reserved for your first open-source PR. Comment to request assignment before starting; maintainers can help with setup and review feedback.

### Troubleshooting VS Code test output

- Missing `catalogs/models.json` or `.tcalc/models.json` files are optional workspace overrides; TCalc uses the catalogue bundled with the extension when neither exists.
- Messages that reference `embeddings.vscode-cdn.net` come from VS Code/Copilot semantic tooling, not TCalc. Update VS Code and Copilot, then run **Developer: Reload Window**. TCalc does not fetch remote embeddings. VS Code documents both its [CDN network endpoint](https://code.visualstudio.com/docs/setup/network) and that [embedding-backed features require connectivity](https://code.visualstudio.com/docs/agent-customization/language-models).

- [Configuration schema](./instructions.md)
- [Coding-agent integrations](./docs/integrations/README.md)
- [CI reporter](./docs/ci-reporter.md)
- [Release checklist](./docs/release-checklist.md)
- [Contributing](./CONTRIBUTING.md)
- [Security policy](./SECURITY.md)

## License

[MIT](./LICENSE)
