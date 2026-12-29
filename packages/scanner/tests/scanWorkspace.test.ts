import { afterEach, describe, expect, it, vi } from "vitest";
import {
  mkdtemp,
  mkdir,
  rm,
  stat,
  symlink,
  writeFile,
  readFile,
  utimes,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { scanWorkspace } from "../src/scanWorkspace.js";
import { countWorkspaceTokens } from "@wma/tokenizers";
import { SCAN_CACHE_VERSION } from "../src/scanCache.js";

vi.mock("node:fs/promises", async (original) => {
  const fs = await original<typeof import("node:fs/promises")>();
  return { ...fs, stat: vi.fn(fs.stat), readFile: vi.fn(fs.readFile) };
});

const cleanup: string[] = [];

afterEach(async () =>
  Promise.all(
    cleanup.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  ),
);

describe("scanWorkspace traversal", () => {
  it("skips a file lost after discovery without caching a phantom entry", async () => {
    const root = await tempDirectory("tcalc-lost-");
    const cacheFile = path.join(root, "cache.json");
    await writeFile(path.join(root, "gone.ts"), "a");
    await writeFile(path.join(root, "keep.ts"), "b");
    const fs = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    await vi.mocked(stat).withImplementation(async (file) => {
      if (String(file).endsWith("gone.ts")) throw new Error("ENOENT");
      return fs.stat(file);
    }, async () => {
      const scan = await scanWorkspace({ rootPath: root, cacheFile });
      expect(scan.files.map(f => f.relativePath)).toEqual(["keep.ts"]);
      expect(scan.warnings.join(" ")).toContain("gone.ts");
      expect(Object.keys(JSON.parse(await readFile(cacheFile, "utf8")).files)).toEqual(["keep.ts"]);
    });
  });

  it("skips a file lost after stat without counting or caching it", async () => {
    const root = await tempDirectory("tcalc-read-lost-");
    const cacheFile = path.join(root, "cache.json");
    const gone = path.join(root, "gone.ts");
    await writeFile(gone, "export const missing = true;");
    const fs = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    await vi.mocked(readFile).withImplementation(async (file, options) => {
      if (file === gone) throw Object.assign(new Error("missing"), { code: "ENOENT" });
      return fs.readFile(file, options);
    }, async () => {
      const result = await scanWorkspace({ rootPath: root, cacheFile });
      expect(result.warnings.join(" ")).toContain("gone.ts");
      expect(result.files).toEqual([]);
      expect(result.totalFiles).toBe(0);
      expect(result.totalBytes).toBe(0);
      expect(result.totalEstimatedTokens).toBe(0);
      expect(JSON.parse(await readFile(cacheFile, "utf8")).files).toEqual({});
    });
  });

  it("reclassifies unchanged files after the Stripe pattern upgrade", async () => {
    const root = await tempDirectory("tcalc-stripe-");
    const cacheFile = path.join(root, "cache.json");
    const file = path.join(root, "config.js");
    await writeFile(file, "sk_live_" + "x".repeat(24));
    const { size, mtimeMs } = await stat(file);
    await writeFile(cacheFile, JSON.stringify({
      version: 3, tokenizerKey: "heuristic-v1", workspaceRoot: root,
      files: { "config.js": { bytes: size, mtimeMs, estimatedTokens: 8, riskFlags: [] } },
    }));
    const scan = await scanWorkspace({ rootPath: root, cacheFile });
    expect(scan.cacheHits).toBe(0);
    expect(scan.files[0].riskFlags).toContain("secret");
    expect(scan.files[0].included).toBe(false);
  });

  it("skips symlinks that escape the workspace", async () => {
    const root = await tempDirectory("tcalc-root-");
    const outside = await tempDirectory("tcalc-outside-");

    await writeFile(path.join(root, "inside.ts"), "export const inside = true;");
    await writeFile(path.join(outside, "outside.ts"), "export const outside = true;");

    await symlink(
      outside,
      path.join(root, "outside-link"),
      process.platform === "win32" ? "junction" : "dir",
    );

    const result = await scanWorkspace({ rootPath: root });

    expect(result.files.map((file) => file.relativePath)).toEqual(["inside.ts"]);
    expect(result.warnings).toContain(
      "Skipped symlink outside workspace: outside-link",
    );
  });

  it("stops when cancelled", async () => {
    const root = await tempDirectory("tcalc-cancel-");
    await mkdir(path.join(root, "src"));

    const controller = new AbortController();
    controller.abort();

    await expect(
      scanWorkspace({ rootPath: root, signal: controller.signal }),
    ).rejects.toThrow();
  });

  it("stops symlink cycles", async () => {
    const root = await tempDirectory("tcalc-cycle-");
    const source = path.join(root, "src");

    await mkdir(source);
    await writeFile(path.join(source, "index.ts"), "export const value = 1;");

    await symlink(
      root,
      path.join(source, "back"),
      process.platform === "win32" ? "junction" : "dir",
    );

    const result = await scanWorkspace({ rootPath: root });

    expect(result.files).toHaveLength(1);
    expect(
      result.warnings.some((warning) =>
        warning.includes("already visited directory"),
      ),
    ).toBe(true);
  });

  it("applies ignore rules to symlinked files inside the workspace", async () => {
    const root = await tempDirectory("tcalc-symlink-ignore-");
    const source = path.join(root, "source.txt");

    await writeFile(source, "sensitive workspace content");
    await writeFile(path.join(root, ".gitignore"), "ignored-link.txt\n");

    await symlink(source, path.join(root, "ignored-link.txt"), "file");
    await symlink(source, path.join(root, "included-link.txt"), "file");

    const result = await scanWorkspace({ rootPath: root });

    expect(result.files.map((file) => file.relativePath)).toContain(
      "included-link.txt",
    );
    expect(result.files.map((file) => file.relativePath)).not.toContain(
      "ignored-link.txt",
    );
  });

  it("reports filesystem failures as warnings", async () => {
    const root = await tempDirectory("tcalc-warning-");
    const target = await tempDirectory("tcalc-missing-");

    await symlink(
      target,
      path.join(root, "missing-link"),
      process.platform === "win32" ? "junction" : "dir",
    );

    await rm(target, { recursive: true, force: true });

    const result = await scanWorkspace({ rootPath: root });

    expect(
      result.warnings.some((warning) =>
        warning.includes("Failed to resolve symlink missing-link"),
      ),
    ).toBe(true);
  });

  it("reuses unchanged files from an opt-in persistent cache", async () => {
    const root = await tempDirectory("tcalc-cache-");
    const cacheFile = path.join(root, ".cache", "scan.json");
    const source = path.join(root, "index.ts");

    await writeFile(source, "export const value = 1;");

    const first = await scanWorkspace({ rootPath: root, cacheFile });
    const second = await scanWorkspace({ rootPath: root, cacheFile });

    await writeFile(source, "export const changedValue = 2;");

    const third = await scanWorkspace({ rootPath: root, cacheFile });

    expect(first.cacheHits).toBe(0);
    expect(second.cacheHits).toBe(1);
    expect(second.totalFiles).toBe(first.totalFiles);
    expect(second.files.some((file) => file.path === cacheFile)).toBe(false);
    expect(third.cacheMisses).toBeGreaterThan(0);
  });

  it("does not reuse a persistent cache across different canonical workspace roots", async () => {
    const parent = await tempDirectory("tcalc-shared-cache-");
    const rootA = path.join(parent, "root-a");
    const rootB = path.join(parent, "root-b");
    const cacheFile = path.join(parent, "scan.json");
    const contentA = "const value = 'AAAA';";
    const contentB = "const value = 'BBBB';";

    await mkdir(rootA);
    await mkdir(rootB);

    const fileA = path.join(rootA, "index.ts");
    const fileB = path.join(rootB, "index.ts");

    await writeFile(fileA, contentA);
    await writeFile(fileB, contentB);

    const fixedTime = new Date("2024-01-01T00:00:00.000Z");
    await utimes(fileA, fixedTime, fixedTime);
    await utimes(fileB, fixedTime, fixedTime);

    const tokenizer = {
      id: "workspace-cache-test",
      provider: "openai" as const,
      estimate: (text: string) => (text.includes("AAAA") ? 11 : 29),
    };

    const first = await scanWorkspace({
      rootPath: rootA,
      cacheFile,
      tokenizer,
    });
    const second = await scanWorkspace({
      rootPath: rootB,
      cacheFile,
      tokenizer,
    });

    expect(first.cacheHits).toBe(0);
    expect(first.files.find((file) => file.relativePath === "index.ts")?.estimatedTokens).toBe(11);
    expect(second.cacheHits).toBe(0);
    expect(second.files.find((file) => file.relativePath === "index.ts")?.estimatedTokens).toBe(29);

    const persistedCache = JSON.parse(await readFile(cacheFile, "utf8"));
    expect(persistedCache.version).toBe(SCAN_CACHE_VERSION);
    expect(persistedCache.workspaceRoot).toBeDefined();
  });

  it("reuses the cache when scanning the same canonical workspace through a symlink alias", async () => {
    const parent = await tempDirectory("tcalc-cache-alias-");
    const root = path.join(parent, "workspace");
    const alias = path.join(parent, "workspace-alias");
    const cacheFile = path.join(parent, "scan.json");

    await mkdir(root);
    await writeFile(path.join(root, "index.ts"), "export const value = 1;");
    await symlink(
      root,
      alias,
      process.platform === "win32" ? "junction" : "dir",
    );

    const first = await scanWorkspace({ rootPath: root, cacheFile });
    const second = await scanWorkspace({ rootPath: alias, cacheFile });

    expect(first.cacheHits).toBe(0);
    expect(second.cacheHits).toBe(1);
  });

  it("rebuilds version 2 caches so stale SQL dump flags do not survive upgrades", async () => {
    const root = await tempDirectory("tcalc-cache-sql-upgrade-");
    const cacheFile = path.join(root, ".cache", "scan.json");
    const source = path.join(root, "query.sql");

    await writeFile(source, "SELECT id FROM users;");

    const sourceStat = await stat(source);

    await mkdir(path.dirname(cacheFile), { recursive: true });

    await writeFile(
      cacheFile,
      JSON.stringify({
        version: 2,
        tokenizerKey: "heuristic-v1",
        files: {
          "query.sql": {
            bytes: sourceStat.size,
            mtimeMs: sourceStat.mtimeMs,
            estimatedTokens: 1,
            riskFlags: ["database-dump"],
          },
        },
      }),
    );

    const result = await scanWorkspace({ rootPath: root, cacheFile });
    const query = result.files.find(
      (file) => file.relativePath === "query.sql",
    );

    const rebuiltCache = JSON.parse(
      await readFile(cacheFile, "utf8"),
    ) as { version: number };

    expect(result.cacheHits).toBe(0);
    expect(query?.riskFlags).not.toContain("database-dump");
    expect(query?.included).toBe(true);
    expect(rebuiltCache.version).toBe(SCAN_CACHE_VERSION);
  });

  it("uses an optional provider tokenizer in the scan path", async () => {
    const root = await tempDirectory("tcalc-tokenizer-");

    await writeFile(path.join(root, "index.ts"), "export const value = 1;");

    const result = await scanWorkspace({
      rootPath: root,
      tokenizer: {
        id: "test",
        provider: "openai",
        estimate: () => 7,
      },
    });

    expect(result.files[0].estimatedTokens).toBe(7);
  });

  it("keeps token totals finite for extensions named like Object.prototype members", async () => {
    const root = await tempDirectory("tcalc-prototype-ext-");

    await writeFile(path.join(root, "index.ts"), "export const value = 1;");
    await writeFile(path.join(root, "notes.constructor"), "export const value = 2;");
    await writeFile(path.join(root, "notes.__proto__"), "export const value = 3;");

    const result = await scanWorkspace({ rootPath: root });

    expect(result.files).toHaveLength(3);
    for (const file of result.files) {
      expect(Number.isFinite(file.estimatedTokens)).toBe(true);
    }
    expect(Number.isFinite(result.totalEstimatedTokens)).toBe(true);
    expect(Number.isFinite(result.includedTokens)).toBe(true);

    const serialized = JSON.parse(JSON.stringify(result));
    expect(serialized.totalEstimatedTokens).toBe(result.totalEstimatedTokens);
    expect(serialized.includedTokens).toBe(result.includedTokens);
  });

  it("excludes generated assets outside build directories from the workspace total", async () => {
    const root = await tempDirectory("tcalc-generated-");
    const source = path.join(root, "src");

    await mkdir(source);
    await writeFile(
      path.join(source, "index.ts"),
      "export const value = 1;",
    );
    await writeFile(
      path.join(source, "vendor.min.js"),
      `${"a".repeat(2000)};`,
    );

    const result = await scanWorkspace({ rootPath: root });

    const vendor = result.files.find(
      (file) => file.relativePath === "src/vendor.min.js",
    );
    const index = result.files.find(
      (file) => file.relativePath === "src/index.ts",
    );

    expect(vendor?.riskFlags).toContain("generated");
    expect(vendor?.included).toBe(false);
    expect(vendor?.estimatedTokens).toBeGreaterThan(0);
    expect(result.includedTokens).toBe(index?.estimatedTokens);
  });

  it("discards legacy v1 caches so post-4KB secrets are rescanned and excluded", async () => {
    const root = await tempDirectory("tcalc-legacy-cache-");
    const fileName = "late-secret.ts";
    const filePath = path.join(root, fileName);
    const content = `${"a".repeat(5000)}\napi_key = "12345678901234567890"\n`;

    await writeFile(filePath, content);

    const fileStat = await stat(filePath);
    const cacheFile = path.join(root, ".cache", "scan.json");

    await mkdir(path.dirname(cacheFile), { recursive: true });

    const legacy = {
      version: 1,
      tokenizerKey: "heuristic-v1",
      files: {
        [fileName]: {
          bytes: Number(fileStat.size),
          mtimeMs: fileStat.mtimeMs,
          estimatedTokens: 10,
          riskFlags: [],
        },
      },
    };

    await writeFile(cacheFile, JSON.stringify(legacy), "utf8");

    const result = await scanWorkspace({ rootPath: root, cacheFile });

    const scanned = result.files.find(
      (file) => file.relativePath === fileName,
    );

    expect(scanned).toBeDefined();
    expect(scanned!.riskFlags).toContain("secret");
    expect(scanned!.included).toBe(false);
    expect(result.cacheHits ?? 0).toBe(0);

    const persisted = JSON.parse(await readFile(cacheFile, "utf8"));

    expect(persisted.version).toBe(SCAN_CACHE_VERSION);
  });
});

describe("language percentage consistency", () => {
  it("uses fractions consistently in scanner and tokenizer breakdowns", async () => {
    const root = await tempDirectory("tcalc-language-percentage-");

    await writeFile(
      path.join(root, "first.ts"),
      "a".repeat(100),
    );
    await writeFile(
      path.join(root, "second.py"),
      "b".repeat(100),
    );

    const scanResult = await scanWorkspace({
      rootPath: root,
      tokenizer: {
        id: "fixed-test-tokenizer",
        provider: "openai",
        estimate: () => 50,
      },
    });

    const tokenCountResult = countWorkspaceTokens(scanResult.files);

    for (const language of scanResult.languages) {
      expect(language.percentage).toBeGreaterThanOrEqual(0);
      expect(language.percentage).toBeLessThanOrEqual(1);
    }

    for (const language of tokenCountResult.perLanguage) {
      expect(language.percentage).toBeGreaterThanOrEqual(0);
      expect(language.percentage).toBeLessThanOrEqual(1);
    }

    expect(
      scanResult.languages.map((language) => [
        language.language,
        language.percentage,
      ]),
    ).toEqual(
      tokenCountResult.perLanguage.map((language) => [
        language.language,
        language.percentage,
      ]),
    );
  });
});

async function tempDirectory(prefix: string): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), prefix));
  cleanup.push(directory);
  return directory;
}