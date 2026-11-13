import path from "node:path";
import type { RiskFlag } from "@wma/core";

interface ClassificationResult {
  language: string;
  riskFlags: RiskFlag[];
  isBinary: boolean;
  isGenerated: boolean;
}

const EXTENSION_LANGUAGE_MAP: Record<string, string> = {
  ".ts": "TypeScript",
  ".mts": "TypeScript",
  ".cts": "TypeScript",
  ".tsx": "TypeScript React",
  ".js": "JavaScript",
  ".jsx": "JavaScript React",
  ".mjs": "JavaScript",
  ".cjs": "JavaScript",
  ".json": "JSON",
  ".yaml": "YAML",
  ".yml": "YAML",
  ".md": "Markdown",
  ".mdx": "MDX",
  ".css": "CSS",
  ".scss": "SCSS",
  ".less": "Less",
  ".html": "HTML",
  ".py": "Python",
  ".rb": "Ruby",
  ".java": "Java",
  ".scala": "Scala",
  ".lua": "Lua",
  ".r": "R",
  ".ex": "Elixir",
  ".exs": "Elixir",
  ".zig": "Zig",
  ".tf": "Terraform",
  ".go": "Go",
  ".rs": "Rust",
  ".swift": "Swift",
  ".kt": "Kotlin",
  ".dart": "Dart",
  ".php": "PHP",
  ".c": "C",
  ".cpp": "C++",
  ".cc": "C++",
  ".cxx": "C++",
  ".h": "C/C++ Header",
  ".hpp": "C/C++ Header",
  ".m": "Objective-C",
  ".cs": "C#",
  ".vue": "Vue",
  ".svelte": "Svelte",
  ".astro": "Astro",
  ".sql": "SQL",
  ".sh": "Shell",
  ".bash": "Bash",
  ".zsh": "Zsh",
  ".fish": "Fish",
  ".ps1": "PowerShell",
  ".bat": "Batch",
  ".cmd": "Batch",
  ".toml": "TOML",
  ".xml": "XML",
  ".svg": "SVG",
  ".graphql": "GraphQL",
  ".gql": "GraphQL",
  ".proto": "Protocol Buffers",
  ".lock": "Lockfile",
};

const GENERATED_SUFFIXES = [".min.js", ".min.css", ".bundle.js", ".chunk.js"];
const BINARY_EXTENSIONS = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".ico", ".webp",
  ".mp4", ".mp3", ".woff", ".woff2", ".ttf", ".eot",
  ".pdf", ".zip", ".tar", ".gz", ".bz2", ".7z", ".rar",
]);

const LARGE_TEXT_EXTENSIONS = new Set([".svg"]);

const LOCKFILE_NAMES = new Set([
  "package-lock.json", "pnpm-lock.yaml", "yarn.lock",
  "Gemfile.lock", "Cargo.lock", "poetry.lock", "composer.lock",
  "bun.lockb",
]);

const SECRET_FILE_PATTERNS = [
  "*.pem", "*.key", "*.p12", "*.pfx", "*.jks", "*.keystore",
  "id_rsa", "id_ed25519",
  "service-account.json", "credentials.json",
  ".netrc", ".npmrc", ".git-credentials", ".pypirc",
];

const ENV_TEMPLATE_NAMES = new Set([
  ".env.example",
  ".env.sample",
  ".env.template",
]);

const SECRET_RELATIVE_PATH_SUFFIXES = [
  "/.aws/credentials",
];

const SECRET_CONTENT_PATTERNS: RegExp[] = [
  /(?:api[_-]?key|apikey)\s*[:=]\s*['"][A-Za-z0-9_\-/+=]{16,}['"]/i,
  /(?:access[_-]?token|accesstoken)\s*[:=]\s*['"][A-Za-z0-9_\-]{16,}['"]/i,
  /gh[ps]_[A-Za-z0-9]{36,}/,
  /(?:sk|rk)[_-](?:live|test|prod|dev)_[A-Za-z0-9]{20,}/,
  /AIza[0-9A-Za-z\-_]{35}/,
  /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/,
  /(?:password|passwd|pwd)\s*[:=]\s*['"][^'"]{8,}['"]/i,
  /(?:secret)\s*[:=]\s*['"][A-Za-z0-9_\-]{16,}['"]/i,
];

function matchesGlob(fileName: string, pattern: string): boolean {
  // A secret is no less leaked for being named `ID_RSA` rather than `id_rsa`, and
  // the file systems these scans run on are case-insensitive anyway.
  const name = fileName.toLowerCase();
  const glob = pattern.toLowerCase();
  if (glob.startsWith("*.") && name.endsWith(glob.slice(1))) return true;
  return glob === name;
}

function isSecretFile(relativePath: string): boolean {
  const normalized = relativePath.replace(/\\/g, "/");
  const name = path.basename(normalized);
  if ((name === ".env" || name.startsWith(".env.")) && !ENV_TEMPLATE_NAMES.has(name)) {
    return true;
  }
  for (const suffix of SECRET_RELATIVE_PATH_SUFFIXES) {
    if (normalized === suffix.slice(1) || normalized.endsWith(suffix)) {
      return true;
    }
  }
  for (const p of SECRET_FILE_PATTERNS) {
    if (matchesGlob(name, p)) return true;
  }
  return false;
}

function isGeneratedFile(relativePath: string): boolean {
  // path.extname() only returns the final extension (".js" for "app.min.js"),
  // so these compound suffixes have to be matched against the whole basename.
  const name = path.basename(relativePath).toLowerCase();
  return GENERATED_SUFFIXES.some(suffix => name.endsWith(suffix));
}

function isLockfile(relativePath: string): boolean {
  return LOCKFILE_NAMES.has(path.basename(relativePath));
}

function isBuildOutput(relativePath: string): boolean {
  const parts = relativePath.replace(/\\/g, "/").split("/");
  const buildDirs = new Set(["dist", "build", "out", ".next", ".nuxt", "coverage"]);
  return parts.some(p => buildDirs.has(p) || p.endsWith("-lockfile"));
}

function isDatabaseDump(relativePath: string): boolean {
  const ext = path.extname(relativePath).toLowerCase();
  if ([".dump", ".sqlite", ".db"].includes(ext)) return true;
  if (ext !== ".sql") return false;

  // Treat SQL as source unless its basename contains a delimited dump marker.
  // We intentionally avoid content sniffing: valid migrations and seed scripts can contain
  // the same DDL/INSERT statements as exports, so content is not a reliable dump signal.
  const name = path.basename(relativePath).toLowerCase();
  return /(?:^|[-_.])(backup|dump|export|snapshot|database)(?:[-_.]|$)/.test(name);
}

function isLogFile(relativePath: string): boolean {
  return path.extname(relativePath) === ".log";
}

export function classifyFile(relativePath: string, sizeBytes: number): ClassificationResult {
  const ext = path.extname(relativePath).toLowerCase();
  const name = path.basename(relativePath);

  const language = EXTENSION_LANGUAGE_MAP[ext] || guessLanguage(name) || "Unknown";
  const isBinary = BINARY_EXTENSIONS.has(ext) && !LARGE_TEXT_EXTENSIONS.has(ext);
  const isGenerated = isGeneratedFile(relativePath);

  const riskFlags: RiskFlag[] = [];
  if (isSecretFile(relativePath)) riskFlags.push("secret");
  if (isGenerated) riskFlags.push("generated");
  if (isLockfile(relativePath)) riskFlags.push("lockfile");
  if (isBuildOutput(relativePath)) riskFlags.push("build-output");
  if (isBinary) riskFlags.push("binary");
  if (isDatabaseDump(relativePath)) riskFlags.push("database-dump");
  if (isLogFile(relativePath)) riskFlags.push("log-file");
  if (sizeBytes > 500_000) riskFlags.push("large-file");

  return { language, riskFlags, isBinary, isGenerated };
}

export function detectSecretRisk(filePath: string, contentPreview: string): RiskFlag[] {
  const ext = path.extname(filePath).toLowerCase();
  if (BINARY_EXTENSIONS.has(ext)) return [];

  for (const pattern of SECRET_CONTENT_PATTERNS) {
    if (pattern.test(contentPreview)) {
      return ["secret"];
    }
  }
  return [];
}

function guessLanguage(fileName: string): string | undefined {
  if (fileName === "Gemfile" || fileName === "Rakefile") return "Ruby";
  if (fileName === "Jenkinsfile") return "Groovy";
  if (fileName === "CMakeLists.txt") return "CMake";
  if (fileName === "Dockerfile") return "Dockerfile";
  if (fileName === "Makefile") return "Makefile";
  if (fileName.endsWith("Dockerfile")) return "Dockerfile";
  if (fileName === ".gitignore" || fileName === ".dockerignore") return "Ignore";
  return undefined;
}
