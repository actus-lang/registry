import { encodeUtf8 } from "../../bytes/index.js";
import { buildCatalog, formatCatalog } from "../../catalog/index.js";
import type { NamedStore } from "../../stores/index.js";
import { type ActionResult, markdownText, readCheckout } from "../runtime/index.js";

/** The key of the catalog in a store, beside `config.json` (ADR-0144 [S2]). */
export const CATALOG_KEY = "search.json";

export interface CatalogActionOptions {
  /** The directory of the index repository after the push (the merged commit). */
  readonly afterDirectory: string;
  readonly stores: readonly NamedStore[];
}

/**
 * The catalog action (ADR-0144 [S2], [S3]): builds `search.json` from `index/` and `provenance/`
 * of the merged index and writes it to every store, replacing the one there. It reads no archive
 * and runs no package code and no `actus`, so it keeps the trust boundary of the upload job. It
 * runs after the upload step, so a yank, which has no archive, changes the catalog too ([Y4]).
 */
export async function runCatalogAction(options: CatalogActionOptions): Promise<ActionResult> {
  const catalog = buildCatalog(await readCheckout(options.afterDirectory));
  const bytes = encodeUtf8(formatCatalog(catalog));
  for (const store of options.stores) await store.store.putFile(CATALOG_KEY, bytes);
  const rows = options.stores.map((store) => `| ${markdownText(store.name)} | ${CATALOG_KEY} | ${catalog.packages.length} |`);
  const summary = ["## Catalog", "", "| Store | Key | Packages |", "| --- | --- | --- |", ...rows, ""].join("\n");
  const lines = options.stores.map((store) => `written ${store.name} ${CATALOG_KEY} with ${catalog.packages.length} packages`);
  return { passed: true, summary, lines, outputs: { packages: String(catalog.packages.length) } };
}
