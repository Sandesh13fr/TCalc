import { loadModelCatalog, validateModelCatalog } from "@wma/model-catalog";
import type { ModelCatalog } from "@wma/core";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { findCatalogInWorkspace } from "./paths.js";
import { CliError } from "./errors.js";

export const bundledCatalog = fileURLToPath(new URL("../../../../catalogs/models.json", import.meta.url));

export function resolveCatalog(catalogPath?: string, rootPath?: string): ModelCatalog {
  if (catalogPath) {
    if (!existsSync(catalogPath)) throw new CliError(`Catalog path does not exist: ${catalogPath}`);
    return validateLoadedCatalog(loadModelCatalog(catalogPath), catalogPath);
  }
  if (rootPath) {
    const candidates = findCatalogInWorkspace(rootPath);
    for (const cp of candidates) {
      const cat = loadModelCatalog(cp, { warnIfMissing: false });
      if (cat.models.length > 0) return validateLoadedCatalog(cat, cp);
    }
  }
  let catalog: ModelCatalog;
  try {
    catalog = loadModelCatalog(bundledCatalog, { strict: true });
  } catch (error) {
    throw new CliError(`Cannot load bundled catalog at ${bundledCatalog}: ${(error as Error).message}`);
  }
  if (!catalog.models.length) throw new CliError(`Empty bundled model catalog at ${bundledCatalog}`);
  return validateLoadedCatalog(catalog, bundledCatalog);
}

function validateLoadedCatalog(catalog: ModelCatalog, source: string): ModelCatalog {
  const errors = validateModelCatalog(catalog.models);
  if (errors.length > 0) throw new CliError(`Invalid model catalog at ${source}: ${errors[0]}`);
  return catalog;
}
