import { afterEach, describe, it, expect } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { executeRecommend } from "../src/commands/recommend.js";

const cleanup: string[] = [];
afterEach(() => cleanup.splice(0).forEach((directory) => rmSync(directory, { recursive: true, force: true })));

// Two models identical in every scored dimension, so only the tiebreak can separate them. The
// preferred id sorts after the other, so localeCompare actively picks the wrong one when the
// preference fails to reach the recommender.
function tiedModel(id: string) {
  return {
    id,
    displayName: `Tied ${id}`,
    provider: "test",
    contextWindow: 128000,
    maxOutputTokens: 4096,
    inputPricePerMillion: 0.02,
    cachedInputPricePerMillion: 0.01,
    outputPricePerMillion: 0.04,
    supportsTools: false,
    supportsImages: false,
    supportsLocal: true,
    // local-first is the default privacy mode, so cloud models would be filtered out entirely.
    privacyMode: "local",
    codingScore: 90,
    reasoningScore: 90,
    latencyScore: 10,
    updatedAt: "2026-07-01",
  };
}

function makeWorkspace(): string {
  const root = mkdtempSync(path.join(tmpdir(), "tcalc-cli-team-"));
  cleanup.push(root);
  mkdirSync(path.join(root, ".tcalc"));
  mkdirSync(path.join(root, "src"));
  writeFileSync(path.join(root, "src", "index.ts"), "export const value = 1;");
  writeFileSync(path.join(root, "src", "helper.ts"), "export const helper = () => value;");
  // resolveCatalog probes <root>/catalogs/models.json then <root>/.tcalc/models.json.
  writeFileSync(
    path.join(root, ".tcalc", "models.json"),
    JSON.stringify({ version: "1.0", updatedAt: "2026-07-01", models: [tiedModel("alpha/tied"), tiedModel("zeta/tied")] }),
  );
  return root;
}

function writeTeamPolicy(root: string, preferredModelIds: string[]): void {
  writeFileSync(
    path.join(root, ".tcalc", "team.json"),
    JSON.stringify({
      schemaVersion: "1.0",
      modelProfiles: [{ id: "team", preferredModelIds }],
      activeProfile: "team",
    }),
  );
}

describe("recommend command", () => {
  it("recommends models from catalog", async () => {
    const output = await executeRecommend({
      target: "fixtures/small-node-app",
      format: "json",
    });
    const parsed = JSON.parse(output);
    expect(parsed.goal).toBeDefined();
    expect(parsed.cheapestSufficient).toBeDefined();
    expect(parsed.balanced).toBeDefined();
    expect(parsed.highConfidence).toBeDefined();
  });

  it("respects local-first privacy mode", async () => {
    const output = await executeRecommend({
      target: "fixtures/small-node-app",
      privacy: "local-first",
      format: "json",
    });
    const parsed = JSON.parse(output);
    expect(parsed.goal).toBeDefined();
  });

  it("threads preferredModelIds from .tcalc/team.json through to the recommendation", async () => {
    const root = makeWorkspace();

    // Control: with no team policy on disk, the alphabetical tiebreak decides.
    const baseline = JSON.parse(await executeRecommend({ target: root, format: "json" }));
    expect(baseline.cheapestSufficient.modelId).toBe("alpha/tied");

    // The only thing that changes is the file. This covers the whole chain: team.json is read by
    // loadTeamPolicy, parsed into a profile, looked up by getActiveModelProfile, applied by
    // applyModelProfile, and passed into recommendModels by the command itself. A break in any one
    // of those layers, including the call-site wiring, leaves this assertion at "alpha/tied".
    writeTeamPolicy(root, ["zeta/tied"]);

    const preferred = JSON.parse(await executeRecommend({ target: root, format: "json" }));
    expect(preferred.cheapestSufficient.modelId).toBe("zeta/tied");
  });

  it("leaves the recommendation alone when the policy prefers an unknown model", async () => {
    const root = makeWorkspace();
    writeTeamPolicy(root, ["not-in-catalog/model"]);

    const result = JSON.parse(await executeRecommend({ target: root, format: "json" }));
    expect(result.cheapestSufficient.modelId).toBe("alpha/tied");
  });

  it("returns table format output", async () => {
    const output = await executeRecommend({
      target: "fixtures/small-node-app",
      format: "table",
    });
    expect(output).toContain("Recommendations for goal:");
    expect(output).toContain("Workspace tokens:");
    expect(output).toContain("Cheapest Sufficient");
    expect(output).toContain("Balanced");
    expect(output).toContain("High Confidence");
  });
});
async function picks(models: any[], prefs: string[]) {
  const root = makeWorkspace();
  writeTeamPolicy(root, prefs);
  writeFileSync(path.join(root, ".tcalc", "models.json"), JSON.stringify({models}));
  const r = JSON.parse(await executeRecommend({target:root, format:"json"}));
  return [r.cheapestSufficient, r.balanced, r.highConfidence].map(t => t.modelId);
}
const tied = ["a","b","c","d"].map(tiedModel);
for (const [index,tier] of ["cheapest","balanced","confidence"].entries()) {
  it("uses ordered preferences in " + tier, async () => {
    expect((await picks(tied, ["d","c","b"]))[index]).toBe(["d","c","b"][index]);
  });
}
it("breaks remaining ties alphabetically", async () => {
  expect(await picks([...tied].reverse(), ["missing","c"])).toEqual(["c","a","b"]);
});
it("keeps private projects local", async () => {
  expect(await picks([...tied,{...tiedModel("x"),privacyMode:"cloud",supportsLocal:false}],["x"])).toEqual(["a","b","c"]);
});
it("preserves cost and score priority", async () => {
  const worse = {...tiedModel("x"),inputPricePerMillion:100,outputPricePerMillion:100,codingScore:2,reasoningScore:2};
  expect(await picks([...tied,worse],["x"])).toEqual(["a","b","c"]);
});
