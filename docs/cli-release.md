# Release the standalone TCalc CLI

The public package is `tcalc-cli`. It installs the `tcalc` executable. The private workspace package keeps its existing `wma` entry point. Use a clean checkout of the reviewed commit with Node 22 or 24 and pnpm 11.5.2. The release version comes from `apps/cli/package.json` and follows the repository version.

```sh
pnpm --filter @wma/cli... install --frozen-lockfile
pnpm package:cli
node scripts/smoke-cli-package.mjs
```

The packaging script stages compiled workspace modules, rewrites internal imports to Node package imports and collects external runtime dependencies for npm. It includes the two catalogs, license and npm README. The smoke test installs the tarball in a temporary directory and checks file contents, command output, catalog precedence and MCP startup. CI runs on Windows and Linux.

Use the tarball path printed by the build in place of FILE below. Inspect the file list, confirm the publishing identity and publish the exact tested archive once CI passes.

```sh
npm publish FILE --access public --dry-run
npm whoami
npm publish FILE --access public
```

Compare the registry integrity with the tested tarball, then use a fresh npm prefix to install the published version. Run `tcalc --version`, `tcalc repo-map .` and `tcalc recommend .` from an unrelated project. Update the main README once the public install works.
