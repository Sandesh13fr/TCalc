import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const version = JSON.parse(readFileSync("apps/cli/package.json")).version;
const artifact = path.resolve("dist", "tcalc-cli-" + version + ".tgz");
const temp = mkdtempSync(path.join(tmpdir(), "tcalc-install-"));
const project = path.join(temp, "sample project");
const windows = process.platform === "win32";
const cli = path.join(temp, "node_modules/.bin/tcalc");
const options = { cwd: project, encoding: "utf8" };
function run(...args) {
  return windows
    ? execFileSync(
        "cmd.exe",
        ["/d", "/c", "..\\node_modules\\.bin\\tcalc.cmd", ...args],
        options,
      )
    : execFileSync(cli, args, options);
}
try {
  mkdirSync(project);
  writeFileSync(
    path.join(project, "index.js"),
    "export function sample() { return 42; }",
  );
  writeFileSync(path.join(temp, "package.json"), '{"private":true}');
  const npm = windows ? ["cmd.exe", "/d", "/c", "npm"] : ["npm"];
  const archive = "release.tgz";
  copyFileSync(artifact, path.join(temp, archive));
  execFileSync(
    npm[0],
    [
      ...npm.slice(1),
      "install",
      "--ignore-scripts",
      "--no-fund",
      "--no-audit",
      "./release.tgz",
    ],
    { cwd: temp },
  );
  const installed = path.join(temp, "node_modules/tcalc-cli");
  for (const entry of readdirSync(installed, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (entry.isDirectory()) continue;
    const file = path.join(entry.parentPath, entry.name);
    const rel = path.relative(installed, file).replaceAll("\\", "/");
    assert.match(
      rel,
      /^(LICENSE|README\.md|package\.json|catalogs\/(models|providers)\.json|(apps\/cli|packages\/[\w-]+)\/dist\/[\w./-]+\.js)$/,
    );
    assert.doesNotMatch(
      readFileSync(file, "utf8"),
      /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|npm_[A-Za-z0-9]{36}|ghp_[A-Za-z0-9]{36}/,
    );
  }
  assert.match(run("--help"), /tcalc repo-map/);
  assert.equal(run("--version").trim(), version);
  assert.match(run("scan", "."), /Included Files:\s+1/);
  run("repo-map", ".", "--budget", "8000", "--output", "repo-map.md");
  assert.match(
    readFileSync(path.join(project, "repo-map.md"), "utf8"),
    /index\.js/,
  );
  const recommend = (...args) =>
    JSON.parse(run("recommend", ".", "--format", "json", ...args))
      .cheapestSufficient.modelId;
  assert.ok(recommend());
  const bundled = path.join(installed, "catalogs/models.json");
  const model = JSON.parse(readFileSync(bundled)).models.find(
    (m) => m.supportsLocal && m.privacyMode === "local",
  );
  const catalog = (id) =>
    JSON.stringify({
      updatedAt: new Date().toISOString().slice(0, 10),
      models: [{ ...model, id }],
    });
  writeFileSync(bundled, "{");
  const broken = spawnSync(
    process.execPath,
    [path.join(installed, "apps/cli/dist/index.js"), "recommend", "."],
    options,
  );
  assert.notEqual(broken.status, 0);
  assert.match(broken.stderr, /Cannot load bundled catalog/);
  mkdirSync(path.join(project, ".tcalc"));
  writeFileSync(path.join(project, ".tcalc/models.json"), catalog("workspace"));
  writeFileSync(path.join(project, "explicit.json"), catalog("explicit"));
  assert.equal(recommend(), "workspace");
  const validation = JSON.parse(
    run("catalog", "validate", "--format", "json", "--max-age-days", "99999"),
  );
  assert.equal(
    validation.catalogPath,
    path.join(project, ".tcalc/models.json"),
  );
  assert.equal(validation.modelCount, 1);
  assert.equal(recommend("--catalog", "explicit.json"), "explicit");
  const config = JSON.parse(run("mcp-config", "--target", "cursor")).mcpServers
    .tcalc;
  const request = {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "test", version: "1" },
    },
  };
  const response = execFileSync(config.command, config.args, {
    env: { ...process.env, ...config.env },
    ...options,
    timeout: 15000,
    input: JSON.stringify(request) + "\n",
  });
  assert.equal(JSON.parse(response).result.serverInfo.name, "wma-mcp");
  console.log(
    "Standalone installation passed",
    process.platform,
    process.version,
  );
} finally {
  rmSync(temp, { recursive: true, force: true });
}
