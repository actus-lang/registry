import { lstat } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { archiveKey, parseRegistryConfig } from "../../index/index.js";
import type { NamedStore } from "../../stores/index.js";
import { planUpload, runUpload, type UploadPlan } from "../../upload/index.js";
import { type ActionResult, markdownText, readCheckout } from "../runtime/index.js";

export interface UploadActionOptions {
  /** The directory of the index repository before the push. */
  readonly beforeDirectory: string;
  /** The directory of the index repository after the push (the merged commit). */
  readonly afterDirectory: string;
  /** The directory of the downloaded artifact of the `rebuild` job: archives at their archive keys. */
  readonly archivesDirectory: string;
  readonly stores: readonly NamedStore[];
  /** The registry's base URL, when the `dl` template is below it; see `archiveKey`. */
  readonly baseUrl?: string;
}

/** The archive files that exist for the plan, by archive key; a key with no regular file is left out and `runUpload` reports it. */
async function archivesOf(plan: UploadPlan, dl: string, options: UploadActionOptions): Promise<Map<string, string>> {
  const archives = new Map<string, string>();
  const root = resolve(options.archivesDirectory);
  for (const publication of plan.publications) {
    const key = archiveKey(dl, { owner: publication.owner, name: publication.name, version: publication.version }, options.baseUrl);
    const path = resolve(root, ...key.split("/"));
    if (!path.startsWith(root + sep)) throw new Error(`the archive key ${key} leaves the archives directory`);
    const entry = await lstat(path).catch(() => undefined);
    if (entry?.isSymbolicLink() === true) throw new Error(`${key} in the archives directory is a symbolic link`);
    if (entry?.isFile() === true) archives.set(key, path);
  }
  return archives;
}

/**
 * The upload action (ADR-0142 [O13], [O14]). It runs with the store keys, so it runs nothing from
 * a package and no `actus`: it reads the two index checkouts, plans the new versions and hands the
 * archives of the `rebuild` job to `runUpload`, which checks each archive's `sha256` against the
 * merged index line before it writes to any store.
 */
export async function runUploadAction(options: UploadActionOptions): Promise<ActionResult> {
  const before = await readCheckout(options.beforeDirectory);
  const after = await readCheckout(options.afterDirectory);
  const plan = planUpload(before, after);
  const configJson = after.get("config.json");
  if (configJson === undefined) throw new Error("the merged tree has no config.json");
  const config = parseRegistryConfig(configJson);
  if (!config.ok) throw new Error(config.message);
  const archives = await archivesOf(plan, config.value.dl, options);
  const report = await runUpload({ plan, archives, stores: options.stores, afterTree: after, configJson, ...(options.baseUrl === undefined ? {} : { baseUrl: options.baseUrl }) });
  const rows = report.writes.map((write) => `| ${markdownText(write.store)} | ${markdownText(write.key)} | ${write.outcome} |`);
  const summary = ["## Upload", "", "| Store | Key | Outcome |", "| --- | --- | --- |", ...rows, ""].join("\n");
  const lines = report.writes.map((write) => `${write.outcome} ${write.store} ${write.key}`);
  return { passed: true, summary, lines, outputs: { written: String(report.writes.filter((write) => write.outcome === "written").length) } };
}
