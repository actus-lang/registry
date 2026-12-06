import { copyArchives } from "../../copy/index.js";
import type { NamedStore } from "../../stores/index.js";
import { type ActionResult, markdownText, readCheckout } from "../runtime/index.js";

export interface CopyActionOptions {
  /** The directory of the index repository. */
  readonly indexDirectory: string;
  readonly source: NamedStore;
  readonly target: NamedStore;
  /** The registry's base URL, when the `dl` template is below it; see `archiveKey`. */
  readonly baseUrl?: string;
}

/**
 * The copy action (ADR-0142 [O14]): fills the target store with every archive the index names and
 * the target lacks, checking each archive's `sha256` against its index line. The result fails when
 * any archive could not be copied.
 */
export async function runCopyAction(options: CopyActionOptions): Promise<ActionResult> {
  const indexTree = await readCheckout(options.indexDirectory);
  const config = indexTree.get("config.json");
  if (config === undefined) throw new Error("the index has no config.json");
  const report = await copyArchives({
    indexTree,
    source: options.source.store,
    target: options.target.store,
    config,
    ...(options.baseUrl === undefined ? {} : { baseUrl: options.baseUrl }),
  });
  const failed = report.failed.map((failure) => `| ${markdownText(failure.key)} | ${markdownText(failure.reason)} |`);
  const summary = [
    `## Copy from ${markdownText(options.source.name)} to ${markdownText(options.target.name)}`,
    "",
    `Copied ${report.copied.length}, already present ${report.alreadyPresent.length}, failed ${report.failed.length}.`,
    "",
    ...(failed.length === 0 ? [] : ["| Archive | Reason |", "| --- | --- |", ...failed, ""]),
  ].join("\n");
  const lines = [
    `copied ${report.copied.length}, already present ${report.alreadyPresent.length}, failed ${report.failed.length}`,
    ...report.failed.map((failure) => `failed ${failure.key}: ${failure.reason}`),
  ];
  return { passed: report.failed.length === 0, summary, lines, outputs: { copied: String(report.copied.length) } };
}
