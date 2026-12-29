import { describe, it, expect } from "vitest";
import { classifyFile, detectSecretRisk } from "../src/classifyFile.js";

describe("classifyFile", () => {
  it("should return TypeScript for .ts files", () => {
    const result = classifyFile("src/index.ts", 100);
    expect(result.language).toBe("TypeScript");
    expect(result.isBinary).toBe(false);
  });

  it.each([
    ["src/index.mts", "TypeScript"],
    ["src/index.cts", "TypeScript"],
    ["src/widget.hpp", "C/C++ Header"],
    ["src/widget.cc", "C++"],
    ["src/widget.cxx", "C++"],
    ["src/Main.scala", "Scala"],
    ["scripts/tool.lua", "Lua"],
    ["analysis/report.r", "R"],
    ["lib/app.ex", "Elixir"],
    ["lib/app.exs", "Elixir"],
    ["src/main.zig", "Zig"],
    ["infra/main.tf", "Terraform"],
    ["src/main.m", "Objective-C"],
    ["Gemfile", "Ruby"],
    ["Rakefile", "Ruby"],
    ["Jenkinsfile", "Groovy"],
    ["CMakeLists.txt", "CMake"],
  ])("should classify %s as %s", (fileName, expectedLanguage) => {
    expect(classifyFile(fileName, 100).language).toBe(expectedLanguage);
  });

  it("should flag .env files with secret risk", () => {
    const result = classifyFile(".env", 50);
    expect(result.riskFlags).toContain("secret");
  });

  it("should flag .env.local with secret risk", () => {
    const result = classifyFile(".env.local", 50);
    expect(result.riskFlags).toContain("secret");
  });

  it("should flag .env variants with secret risk", () => {
    for (const file of [
      ".env.development",
      ".env.staging",
      ".env.test",
      ".env.production",
      ".env.production.local",
      "apps/web/.env.staging",
    ]) {
      expect(classifyFile(file, 50).riskFlags, file).toContain("secret");
    }
  });

  it("should not flag .env template files with secret risk", () => {
    for (const file of [
      ".env.example",
      ".env.sample",
      ".env.template",
      "apps/web/.env.example",
      "apps/web/.env.sample",
      "apps/web/.env.template",
      ".envrc",
    ]) {
      expect(classifyFile(file, 50).riskFlags, file).not.toContain("secret");
    }
  });

  it("should flag common credential files with secret risk", () => {
    for (const file of [
      ".git-credentials",
      ".pypirc",
      "release.jks",
      "android/app/debug.keystore",
      ".aws/credentials",
      "home/user/.aws/credentials",
      ".aws\\credentials",
    ]) {
      expect(classifyFile(file, 100).riskFlags, file).toContain("secret");
    }
  });

  it("should not flag unrelated credential-like paths", () => {
    for (const file of [
      "docs/credentials.md",
      "aws/credentials",
      "src/keystore.ts",
    ]) {
      expect(classifyFile(file, 100).riskFlags, file).not.toContain("secret");
    }
  });

  it("should mark binary extensions as isBinary", () => {
    const result = classifyFile("image.png", 1000);
    expect(result.isBinary).toBe(true);
  });

  it("should add binary risk flag for binary files", () => {
    const result = classifyFile("photo.jpg", 5000);
    expect(result.riskFlags).toContain("binary");
  });

  it("should flag large files with large-file risk", () => {
    const result = classifyFile("data.json", 600_000);
    expect(result.riskFlags).toContain("large-file");
  });

  it("should not flag small files with large-file risk", () => {
    const result = classifyFile("data.json", 100);
    expect(result.riskFlags).not.toContain("large-file");
  });

  it("should return Unknown for unrecognized extensions", () => {
    const result = classifyFile("foo.xyz", 100);
    expect(result.language).toBe("Unknown");
  });

  it("should detect lockfile risk for package-lock.json", () => {
    const result = classifyFile("package-lock.json", 1000);
    expect(result.riskFlags).toContain("lockfile");
  });

  it("should detect lockfile risk for yarn.lock", () => {
    const result = classifyFile("yarn.lock", 500);
    expect(result.riskFlags).toContain("lockfile");
  });

  it("should detect build-output risk", () => {
    const result = classifyFile("dist/bundle.js", 1000);
    expect(result.riskFlags).toContain("build-output");
  });

  it("should detect build-output risk for coverage directory", () => {
    const result = classifyFile("coverage/lcov.info", 100);
    expect(result.riskFlags).toContain("build-output");
  });

  it("should classify generated extensions", () => {
    const result = classifyFile("script.min.js", 1000);
    expect(result.isGenerated).toBe(true);
    expect(result.riskFlags).toContain("generated");
  });

  it("should flag minified and bundled assets outside build directories", () => {
    for (const file of ["public/vendor.min.js", "assets/app.bundle.js", "static/js/main.chunk.js", "web/styles.min.css"]) {
      const result = classifyFile(file, 1000);
      expect(result.isGenerated, file).toBe(true);
      expect(result.riskFlags, file).toContain("generated");
    }
  });

  it("should not treat ordinary sources as generated", () => {
    expect(classifyFile("src/bundler.js", 1000).isGenerated).toBe(false);
    expect(classifyFile("src/minimap.css", 1000).isGenerated).toBe(false);
  });

  it("should detect database-dump risk for dump-like SQL files", () => {
    const result = classifyFile("backup.sql", 1000);
    expect(result.riskFlags).toContain("database-dump");
  });

  it("should detect delimited dump markers case-insensitively", () => {
    expect(classifyFile("archives/customer-export_2026.SQL", 1000).riskFlags).toContain("database-dump");
    expect(classifyFile("archives/nightly_snapshot.sql", 1000).riskFlags).toContain("database-dump");
  });

  it("should not infer dumps from SQL content-like source filenames", () => {
    expect(classifyFile("db/schema.sql", 1000).riskFlags).not.toContain("database-dump");
    expect(classifyFile("db/seed-data.sql", 1000).riskFlags).not.toContain("database-dump");
  });

  it("should include SQL migration files as source by default", () => {
    const result = classifyFile("migrations/001_init.sql", 1000);
    expect(result.language).toBe("SQL");
    expect(result.riskFlags).not.toContain("database-dump");
  });

  it("should include normal SQL query files as source by default", () => {
    const result = classifyFile("src/queries/get-users.sql", 1000);
    expect(result.language).toBe("SQL");
    expect(result.riskFlags).not.toContain("database-dump");
  });

  it("should keep binary database files marked as database dumps", () => {
    const result = classifyFile("data/app.sqlite", 1000);
    expect(result.riskFlags).toContain("database-dump");
  });

  it("should detect log-file risk", () => {
    const result = classifyFile("app.log", 500);
    expect(result.riskFlags).toContain("log-file");
  });

  it("should classify Dockerfile correctly", () => {
    const result = classifyFile("Dockerfile", 100);
    expect(result.language).toBe("Dockerfile");
  });

  it("should classify Makefile correctly", () => {
    const result = classifyFile("Makefile", 100);
    expect(result.language).toBe("Makefile");
  });

  it("should classify .gitignore as Ignore language", () => {
    const result = classifyFile(".gitignore", 100);
    expect(result.language).toBe("Ignore");
  });

  it("should handle PEM files as secret risk", () => {
    const result = classifyFile("key.pem", 100);
    expect(result.riskFlags).toContain("secret");
  });

  it("should handle service-account.json as secret risk", () => {
    const result = classifyFile("service-account.json", 100);
    expect(result.riskFlags).toContain("secret");
  });

  it("keeps mixed-case environment templates available", () => {
    for (const name of [".ENV.Example", ".Env.SAMPLE", ".ENV.TEMPLATE"]) {
      expect(classifyFile(name, 100).riskFlags).not.toContain("secret");
    }
  });

  it("should flag secret file names regardless of case", () => {
    for (const name of ["ID_RSA", "id_Rsa", ".ENV", ".Env.Local", "CERT.PEM", "Credentials.JSON", ".NETRC"]) {
      expect(classifyFile(name, 100).riskFlags, name).toContain("secret");
    }
  });

  it("should classify .svg as non-binary text/XML-like file", () => {
    const result = classifyFile("icon.svg", 1000);
    expect(result.isBinary).toBe(false);
    expect(result.language).toBe("SVG");
    expect(result.riskFlags).not.toContain("binary");
  });

  it("should still flag large .svg files as large-file", () => {
    const result = classifyFile("large-icon.svg", 600_000);
    expect(result.isBinary).toBe(false);
    expect(result.language).toBe("SVG");
    expect(result.riskFlags).toContain("large-file");
  });
});

describe("detectSecretRisk", () => {
  it("should detect Stripe secret and restricted keys in content", () => {
    for (const prefix of ["sk_live", "sk_test", "rk_live", "rk_test"]) {
      const content = `const key = "${prefix}_AbCdEfGhIjKlMnOpQrStUvWxYz123456";`;
      expect(detectSecretRisk("config.js", content), prefix).toContain("secret");
    }
  });

  it("should keep flagging the dashed Stripe form", () => {
    const content = 'const key = "sk-live_AbCdEfGhIjKlMnOpQrStUvWxYz123456";';
    expect(detectSecretRisk("config.js", content)).toContain("secret");
  });

  it("should not flag Stripe publishable keys", () => {
    const content = 'const key = "pk_live_AbCdEfGhIjKlMnOpQrStUvWxYz123456";';
    expect(detectSecretRisk("config.js", content)).toEqual([]);
  });

  it("should detect API key in content", () => {
    const content = 'const api_key = "sk-live_AbCdEfGhIjKlMnOpQrStUvWxYz123456";';
    const result = detectSecretRisk("config.js", content);
    expect(result).toContain("secret");
  });

  it("should detect GitHub token in content", () => {
    const content = "ghp_abcdefghijklmnopqrstuvwxyz1234567890abcd";
    const result = detectSecretRisk("config.js", content);
    expect(result).toContain("secret");
  });

  it("should detect private key in content", () => {
    const content = "-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAAKCAQEA";
    const result = detectSecretRisk("config.js", content);
    expect(result).toContain("secret");
  });

  it("should detect password in content", () => {
    const content = 'password = "mySuperSecretPassword123"';
    const result = detectSecretRisk("config.js", content);
    expect(result).toContain("secret");
  });

  it("should return empty for safe content", () => {
    const content = "const name = 'hello'; const age = 42;";
    const result = detectSecretRisk("config.js", content);
    expect(result).toEqual([]);
  });

  it("should skip binary extensions", () => {
    const result = detectSecretRisk("image.png", "some binary data here");
    expect(result).toEqual([]);
  });

  it("should detect Google API key", () => {
    const content = "AIzaSyD-abcdefghijklmnopqrstuvwxyz1234567";
    const result = detectSecretRisk("config.js", content);
    expect(result).toContain("secret");
  });

  it("should detect access token", () => {
    const content = 'access_token = "abcdefghijklmnopqrstuvwxyz123456"';
    const result = detectSecretRisk("config.js", content);
    expect(result).toContain("secret");
  });
});
