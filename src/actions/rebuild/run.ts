import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { sha256Checksum } from "../../bytes/index.js";
import { archiveKey, parseRegistryConfig } from "../../index/index.js";
import { parseProvenance } from "../../source/index.js";
import { planUpload, type PlannedPublication } from "../../upload/index.js";
import type { FileTree } from "../../publication/index.js";
import type { Rebuilder } from "../../verify/index.js";
import { type ActionResult, markdownText, readCheckout } from "../runtime/index.js";

export interface RebuildActionOptions {
  /** The directory of the index repository before the push. */
  readonly beforeDirectory: string;
  /** The directory of the index repository after the push (the merged commit). */
  readonly afterDirectory: string;
  /** The directory to fill with the archives, each at its archive key. */
  readonly outDirectory: string;
  readonly rebuilder: Rebuilder;
  /** The registry's base URL, when the `dl` template is below it; see `archiveKey`. */
  readonly baseUrl?: string;
}

/** Listed in the out directory, so the artifact of a push that published nothing is not empty. */
const LIST_FILE = "rebuilt.txt";

interface Outcome {
  readonly label: string;
  /** The archive key written to the out directory; absent when the publication failed. */
  readonly key?: string;
  readonly problem?: string;
}

function readableConfig(after: FileTree): string {
  const bytes = after.get("config.json");
  if (bytes === undefined) throw new Error("the merged tree has no config.json");
  const config = parseRegistryConfig(bytes);
  if (!config.ok) throw new Error(config.message);
  return config.value.dl;
}

async function rebuildOne(publication: PlannedPublication, after: FileTree, options: RebuildActionOptions, dl: string): Promise<string> {
  const provenance = parseProvenance(after.get(publication.provenancePath) ?? new Uint8Array());
  if (!provenance.ok) throw new Error(`${publication.provenancePath}: ${provenance.message}`);
  const rebuilt = await options.rebuilder.rebuild({
    repository: provenance.value.repository,
    commit: provenance.value.commit,
    directory: provenance.value.directory,
    package: `${publication.owner}/${publication.name}`,
    version: publication.version,
  });
  if (rebuilt.indexLine !== publication.line.raw) throw new Error(`the rebuilt index line differs from the merged line; the build wrote ${rebuilt.indexLine}`);
  const bytes = new Uint8Array(await readFile(rebuilt.archivePath));
  const actual = sha256Checksum(bytes);
  if (actual !== publication.sha256) throw new Error(`the rebuilt archive has ${actual}, the merged index line says ${publication.sha256}`);
  const key = archiveKey(dl, { owner: publication.owner, name: publication.name, version: publication.version }, options.baseUrl);
  const target = resolve(options.outDirectory, ...key.split("/"));
  if (!target.startsWith(resolve(options.outDirectory) + sep)) throw new Error(`the archive key ${key} leaves the out directory`);
  await mkdir(dirname(target), { recursive: true });
  await copyFile(rebuilt.archivePath, target);
  return key;
}

async function outcomeOf(publication: PlannedPublication, after: FileTree, options: RebuildActionOptions, dl: string): Promise<Outcome> {
  const label = `${publication.owner}/${publication.name} ${publication.version}`;
  try {
    return { label, key: await rebuildOne(publication, after, options, dl) };
  } catch (error) {
    return { label, problem: error instanceof Error ? error.message : String(error) };
  }
}

function summarize(outcomes: readonly Outcome[]): string {
  if (outcomes.length === 0) return "## Rebuild\n\nThe push published no version.\n";
  const rows = outcomes.map((outcome) => `| ${markdownText(outcome.label)} | ${markdownText(outcome.key ?? "failed")} | ${markdownText(outcome.problem ?? "rebuilt, sha256 equal to the merged line")} |`);
  return ["## Rebuild", "", "| Version | Archive | Result |", "| --- | --- | --- |", ...rows, ""].join("\n");
}

/**
 * The rebuild action (ADR-0142 [O11], [O13]): finds the versions a push added (`planUpload`),
 * builds each again from its provenance commit and checks that the build equals the merged index
 * line byte for byte and that the archive has the `sha256` of that line. An archive that passes
 * is copied to `<out>/<archive key>`; the upload job takes it from there. `<out>/rebuilt.txt`
 * lists the versions tried, and exists also when there are none. Every version is tried,
 * so one run shows every problem; the result fails when any version did.
 */
export async function runRebuildAction(options: RebuildActionOptions): Promise<ActionResult> {
  const before = await readCheckout(options.beforeDirectory);
  const after = await readCheckout(options.afterDirectory);
  const plan = planUpload(before, after);
  const dl = plan.publications.length === 0 ? "" : readableConfig(after);
  const outcomes: Outcome[] = [];
  for (const publication of plan.publications) outcomes.push(await outcomeOf(publication, after, options, dl));
  const lines = outcomes.map((outcome) => (outcome.problem === undefined ? `rebuilt ${outcome.label} as ${outcome.key ?? ""}` : `failed ${outcome.label}: ${outcome.problem}`));
  const versions = outcomes.map((outcome) => outcome.label).join("\n");
  await mkdir(options.outDirectory, { recursive: true });
  await writeFile(join(options.outDirectory, LIST_FILE), versions === "" ? "" : `${versions}\n`);
  return { passed: outcomes.every((outcome) => outcome.problem === undefined), summary: summarize(outcomes), lines, outputs: { versions } };
}
