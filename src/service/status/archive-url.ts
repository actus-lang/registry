import { parseRegistryConfig } from "../../index/index.js";
import type { IndexRepositoryReader } from "../github-app/client.js";

const TITLE = /^feat: publish ([a-z0-9-]+)\/([a-z][a-z0-9_]*) (\S+)$/;

/** The package and version in the title of a publication pull request, which the service wrote. */
export function readTitle(title: string): { owner: string; name: string; version: string } | undefined {
  const match = TITLE.exec(title);
  const [, owner, name, version] = match ?? [];
  return owner === undefined || name === undefined || version === undefined ? undefined : { owner, name, version };
}

/** The download URL of the version, from the `dl` template of `config.json` on `main`. */
export async function archiveUrl(reader: IndexRepositoryReader, title: string): Promise<string | undefined> {
  const coordinates = readTitle(title);
  const bytes = await reader.readFile("config.json");
  if (coordinates === undefined || bytes === undefined) return undefined;
  const config = parseRegistryConfig(bytes);
  if (!config.ok) return undefined;
  return config.value.dl
    .replaceAll("{owner}", coordinates.owner)
    .replaceAll("{name}", coordinates.name)
    .replaceAll("{version}", coordinates.version);
}
