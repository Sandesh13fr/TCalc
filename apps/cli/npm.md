# TCalc CLI

Generate a Markdown map of your project for a coding agent. Requires Node.js 22 or newer.

```sh
npm install -g tcalc-cli
tcalc repo-map . --budget 8000 --output repo-map.md
```

Review the map before sharing it. The budget is an estimate. Run `tcalc scan .` for a file breakdown, `tcalc recommend .` for model suggestions or `tcalc mcp` for the stdio server.

[Documentation and benchmark](https://github.com/Sandesh13fr/TCalc)
