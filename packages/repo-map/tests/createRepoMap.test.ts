import { formatRepoMapMarkdown } from "../src/formatRepoMapMarkdown.js";
import { describe, it, expect } from "vitest";
import type { WorkspaceScanResult, WorkspaceFileInfo, FolderStats, LanguageBreakdown } from "@wma/core";
import { createRepoMap } from "../src/createRepoMap.js";

function makeFile(overrides: Partial<WorkspaceFileInfo> & { relativePath: string }): WorkspaceFileInfo {
  return {
    path: `/workspace/${overrides.relativePath}`,
    extension: overrides.extension ?? ".ts",
    language: overrides.language ?? "TypeScript",
    bytes: overrides.bytes ?? 1000,
    estimatedTokens: overrides.estimatedTokens ?? 100,
    included: overrides.included ?? true,
    riskFlags: overrides.riskFlags ?? [],
    ...overrides,
  };
}

function makeFixtureScanResult(): WorkspaceScanResult {
  const files: WorkspaceFileInfo[] = [
    makeFile({ relativePath: "package.json", extension: ".json", language: "JSON" }),
    makeFile({ relativePath: "README.md", extension: ".md", language: "Markdown" }),
    makeFile({ relativePath: "instructions.md", extension: ".md", language: "Markdown" }),
    makeFile({ relativePath: "tsconfig.json", extension: ".json", language: "JSON" }),
    makeFile({ relativePath: "src/index.ts", extension: ".ts", estimatedTokens: 200 }),
    makeFile({ relativePath: "src/main.ts", extension: ".ts", estimatedTokens: 150 }),
    makeFile({ relativePath: "src/lib/utils.ts", extension: ".ts", estimatedTokens: 80 }),
    makeFile({ relativePath: "src/lib/helper.ts", extension: ".ts", estimatedTokens: 60 }),
    makeFile({ relativePath: "test/index.test.ts", extension: ".ts", estimatedTokens: 120 }),
    makeFile({ relativePath: "test/utils.spec.ts", extension: ".ts", estimatedTokens: 90 }),
    makeFile({ relativePath: "dist/bundle.min.js", extension: ".js", estimatedTokens: 8000, riskFlags: ["generated"] }),
    makeFile({ relativePath: "data/big-file.json", extension: ".json", estimatedTokens: 100000 }),
    makeFile({ relativePath: ".env", extension: "", estimatedTokens: 10, riskFlags: ["secret"] }),
  ];

  const folders: FolderStats[] = [
    { folderPath: ".", totalFiles: 13, totalBytes: 0, totalTokens: 0, includedFiles: 13, excludedFiles: 0 },
    { folderPath: "src", totalFiles: 4, totalBytes: 0, totalTokens: 490, includedFiles: 4, excludedFiles: 0 },
    { folderPath: "src/lib", totalFiles: 2, totalBytes: 0, totalTokens: 140, includedFiles: 2, excludedFiles: 0 },
    { folderPath: "test", totalFiles: 2, totalBytes: 0, totalTokens: 210, includedFiles: 2, excludedFiles: 0 },
    { folderPath: "dist", totalFiles: 1, totalBytes: 0, totalTokens: 8000, includedFiles: 1, excludedFiles: 0 },
    { folderPath: "data", totalFiles: 1, totalBytes: 0, totalTokens: 100000, includedFiles: 1, excludedFiles: 0 },
  ];

  const languages: LanguageBreakdown[] = [
    { language: "TypeScript", fileCount: 6, totalBytes: 0, totalTokens: 620, percentage: 0.57 },
    { language: "JSON", fileCount: 2, totalBytes: 0, totalTokens: 200, percentage: 0.18 },
    { language: "Markdown", fileCount: 2, totalBytes: 0, totalTokens: 200, percentage: 0.18 },
  ];

  return {
    rootPath: "/workspace",
    scannedAt: new Date().toISOString(),
    totalFiles: files.length,
    includedFiles: files.filter((f) => f.included).length,
    excludedFiles: files.filter((f) => !f.included).length,
    totalBytes: files.reduce((s, f) => s + f.bytes, 0),
    includedBytes: files.filter((f) => f.included).reduce((s, f) => s + f.bytes, 0),
    totalEstimatedTokens: files.reduce((s, f) => s + f.estimatedTokens, 0),
    includedTokens: files.filter((f) => f.included).reduce((s, f) => s + f.estimatedTokens, 0),
    files,
    folders,
    languages,
    warnings: [],
    riskFiles: files.filter((f) => f.riskFlags.length > 0),
  };
}

describe("createRepoMap", () => {
  it("creates summary from fixture scan result", () => {
    const scan = makeFixtureScanResult();
    const result = createRepoMap(scan, { tokenBudget: 8000 });

    expect(result.rootPath).toBe("/workspace");
    expect(result.generatedAt).toBeDefined();
    expect(result.tokenBudget).toBe(8000);
    expect(result.workspaceTotalTokens).toBeGreaterThan(0);
    expect(result.summary).toContain("Files:");
    expect(result.summary).toContain("Entry points:");
    expect(result.summary).toContain("Tests:");
  });

  it("includes important files", () => {
    const scan = makeFixtureScanResult();
    const result = createRepoMap(scan, { tokenBudget: 8000 });

    expect(result.importantFiles.length).toBeGreaterThan(0);
    expect(result.entryPoints.length).toBeGreaterThan(0);
    expect(result.configFiles.length).toBeGreaterThan(0);
    expect(result.documentationFiles.length).toBeGreaterThan(0);
    expect(result.testFiles.length).toBeGreaterThan(0);
  });

  it("includes recommended agent context", () => {
    const scan = makeFixtureScanResult();
    const result = createRepoMap(scan, { tokenBudget: 8000 });

    expect(result.recommendedInclude.length).toBeGreaterThan(0);
    expect(result.agentInstructions.length).toBeGreaterThan(0);
    expect(result.agentInstructions.some((i) => i.includes("repo map"))).toBe(true);
  });

  it("includes overflow notes when budget is small", () => {
    const scan = makeFixtureScanResult();
    const result = createRepoMap(scan, { tokenBudget: 2000 });

    if (result.overflowNotes.length > 0) {
      expect(result.overflowNotes[0]).toContain("Budget");
    }
  });

  it("includes top level folders", () => {
    const scan = makeFixtureScanResult();
    const result = createRepoMap(scan, { tokenBudget: 8000 });

    expect(result.topLevelFolders.length).toBeGreaterThan(0);
    const srcFolder = result.topLevelFolders.find((f) => f.relativePath === "src");
    expect(srcFolder).toBeDefined();
    expect(srcFolder!.fileCount).toBeGreaterThan(0);
  });

  it("includes language breakdown", () => {
    const scan = makeFixtureScanResult();
    const result = createRepoMap(scan, { tokenBudget: 8000 });

    expect(result.languageBreakdown.length).toBeGreaterThan(0);
    const ts = result.languageBreakdown.find((l) => l.language === "TypeScript");
    expect(ts).toBeDefined();
  });

  it("warns about generated files that the scanner excluded", () => {
    const files: WorkspaceFileInfo[] = [
      makeFile({ relativePath: "src/index.ts", extension: ".ts", estimatedTokens: 200 }),
      makeFile({ relativePath: "src/vendor.min.js", extension: ".js", estimatedTokens: 5000, included: false, excludedReason: "generated", riskFlags: ["generated"] }),
    ];
    const scan: WorkspaceScanResult = {
      rootPath: "/workspace",
      scannedAt: new Date().toISOString(),
      totalFiles: files.length,
      includedFiles: files.filter((f) => f.included).length,
      excludedFiles: files.filter((f) => !f.included).length,
      totalBytes: files.reduce((s, f) => s + f.bytes, 0),
      includedBytes: files.filter((f) => f.included).reduce((s, f) => s + f.bytes, 0),
      totalEstimatedTokens: files.reduce((s, f) => s + f.estimatedTokens, 0),
      includedTokens: files.filter((f) => f.included).reduce((s, f) => s + f.estimatedTokens, 0),
      files,
      folders: [],
      languages: [],
      warnings: [],
      riskFiles: files.filter((f) => f.riskFlags.length > 0),
    };
    const result = createRepoMap(scan, { tokenBudget: 8000 });

    expect(result.generatedFiles.map((f) => f.relativePath)).toContain("src/vendor.min.js");
    expect(result.agentInstructions.some((line) => line.includes("generated file(s)"))).toBe(true);

    // The excluded file keeps its tokens out of the map's important set.
    expect(result.importantFiles.map((f) => f.relativePath)).not.toContain("src/vendor.min.js");
    expect(result.recommendedExclude.filter((f) => f.relativePath === "src/vendor.min.js")).toHaveLength(1);
  });

  it("warns about secret files that the scanner excluded", () => {
    const files: WorkspaceFileInfo[] = [
      makeFile({ relativePath: "src/index.ts", extension: ".ts", estimatedTokens: 200 }),
      makeFile({ relativePath: ".env.production", extension: "", estimatedTokens: 4321, included: false, excludedReason: "potential secret file", riskFlags: ["secret", "generated"] }),
    ];
    const scan: WorkspaceScanResult = {
      rootPath: "/workspace",
      scannedAt: new Date().toISOString(),
      totalFiles: files.length,
      includedFiles: files.filter((f) => f.included).length,
      excludedFiles: files.filter((f) => !f.included).length,
      totalBytes: files.reduce((s, f) => s + f.bytes, 0),
      includedBytes: files.filter((f) => f.included).reduce((s, f) => s + f.bytes, 0),
      totalEstimatedTokens: files.reduce((s, f) => s + f.estimatedTokens, 0),
      includedTokens: files.filter((f) => f.included).reduce((s, f) => s + f.estimatedTokens, 0),
      files,
      folders: [],
      languages: [],
      warnings: [],
      riskFiles: files.filter((f) => f.riskFlags.length > 0),
    };
    const result = createRepoMap(scan, { tokenBudget: 8000 });

    expect(result.riskyFiles.map((f) => f.relativePath)).toEqual([".env.production"]);
    expect(result.summary).toContain("Risky files: 1");
    expect(result.excludedFiles[0].estimatedTokens).toBe(0);
    expect(result.generatedFiles[0].estimatedTokens).toBe(0);
    expect(result.recommendedExclude).toEqual([]);
    const lines = formatRepoMapMarkdown(result).split("\n").filter(line => line.includes(".env.production"));
    expect(lines.some(line => line.includes("excluded from scan"))).toBe(true);
    expect(lines.join(" ")).not.toContain("tokens");
    const trimmed = createRepoMap(scan, { tokenBudget: 1 });
    expect(trimmed.riskyFiles).toEqual(result.riskyFiles);
    expect(formatRepoMapMarkdown(trimmed)).toContain(".env.production");
    expect(formatRepoMapMarkdown(trimmed)).not.toContain("No risk-flagged files detected.");
    expect(result.agentInstructions.some((line) => line.includes("1 potentially sensitive file(s)"))).toBe(true);
    expect(result.importantFiles.map((f) => f.relativePath)).not.toContain(".env.production");
  });

  it("handles empty scan result gracefully", () => {
    const scan: WorkspaceScanResult = {
      rootPath: "/empty",
      scannedAt: new Date().toISOString(),
      totalFiles: 0,
      includedFiles: 0,
      excludedFiles: 0,
      totalBytes: 0,
      includedBytes: 0,
      totalEstimatedTokens: 0,
      includedTokens: 0,
      files: [],
      folders: [],
      languages: [],
      warnings: [],
      riskFiles: [],
    };
    const result = createRepoMap(scan, { tokenBudget: 8000 });

    expect(result.rootPath).toBe("/empty");
    expect(result.importantFiles).toHaveLength(0);
    expect(result.summary).toContain("Files:");
  });
});
