import {
  existsSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const root = fileURLToPath(new URL("../", import.meta.url));
const stage = mkdtempSync(path.join(tmpdir(), "tcalc-package-"));
const output = path.resolve(process.argv[2] ?? "dist");
mkdirSync(output, { recursive: true });
const read = (file) => JSON.parse(readFileSync(path.join(root, file), "utf8"));
const cli = read("apps/cli/package.json");
const manifest = {
  name: "tcalc-cli",
  version: cli.version,
  description:
    "Generate local repository maps and estimate workspace tokens for coding agents.",
  repository: {
    type: "git",
    url: "git+https://github.com/Sandesh13fr/TCalc.git",
  },
  type: "module",
  license: "MIT",
  engines: { node: ">=22" },
  bin: { tcalc: "apps/cli/dist/index.js" },
  imports: {},
  dependencies: {},
};
const visited = new Set();
function stagePackage(dir) {
  if (visited.has(dir)) return;
  visited.add(dir);
  const pkg = read(path.join(dir, "package.json"));
  for (const [name, range] of Object.entries(pkg.dependencies ?? {})) {
    if (range === "workspace:*") {
      const subdir = "packages/" + name.slice("@wma/".length);
      manifest.imports["#" + name.slice(1)] = "./" + subdir + "/dist/index.js";
      stagePackage(subdir);
    } else {
      if (manifest.dependencies[name] && manifest.dependencies[name] !== range)
        throw Error("Dependency conflict: " + name);
      manifest.dependencies[name] = range;
    }
  }
  const dist = path.join(root, dir, "dist");
  for (const rel of readdirSync(dist, { recursive: true })) {
    if (!rel.endsWith(".js")) continue;
    // Ignore stale output left by deleted or renamed source files.
    if (!existsSync(path.join(root, dir, "src", rel.slice(0, -3) + ".ts")))
      continue;
    const dest = path.join(stage, dir, "dist", rel);
    mkdirSync(path.dirname(dest), { recursive: true });
    const code = readFileSync(path.join(dist, rel), "utf8");
    const compiled = code
      .replace(/(from\s+["'])@wma\//g, "$1#wma/")
      .replace(/^\/\/# sourceMappingURL=.*$/gm, "");
    if (/["']@wma\//.test(compiled))
      throw Error("Unresolved internal import in " + rel);
    writeFileSync(dest, compiled);
  }
}

try {
  stagePackage("apps/cli");
  mkdirSync(path.join(stage, "catalogs"));
  for (const file of [
    "catalogs/models.json",
    "catalogs/providers.json",
    "LICENSE",
  ]) {
    cpSync(path.join(root, file), path.join(stage, file));
  }
  cpSync(path.join(root, "apps/cli/npm.md"), path.join(stage, "README.md"));
  writeFileSync(
    path.join(stage, "package.json"),
    JSON.stringify(manifest, null, 2),
  );
  const command =
    process.platform === "win32" ? ["cmd.exe", "/d", "/c", "npm"] : ["npm"];
  const packed = execFileSync(
    command[0],
    [...command.slice(1), "pack", "--json", "--ignore-scripts"],
    { cwd: stage },
  );
  const [artifact] = JSON.parse(packed);
  const target = path.join(output, artifact.filename);
  cpSync(path.join(stage, artifact.filename), target);
  console.log(target);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
