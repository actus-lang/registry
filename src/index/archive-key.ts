export interface ArchiveCoordinates {
  readonly owner: string;
  readonly name: string;
  readonly version: string;
}

/**
 * The path of an archive in the registry's storage, by the same rule as the compiler's
 * `actus publish --package` (REQ-PKG-0051): expand the `dl` template, then take the path of the
 * URL below `baseUrl` when the URL is below it, otherwise the path of the URL itself.
 * Empty and `..` segments are dropped. With no `baseUrl` the key is the path of the URL, which is
 * right for a registry served from the root of its host.
 */
export function archiveKey(dl: string, archive: ArchiveCoordinates, baseUrl?: string): string {
  const url = dl
    .replaceAll("{owner}", archive.owner)
    .replaceAll("{name}", archive.name)
    .replaceAll("{version}", archive.version);
  const base = baseUrl?.replace(/\/+$/, "");
  const below = base === undefined || !url.startsWith(`${base}/`) ? undefined : url.slice(base.length + 1);
  const relative = below ?? pathOfUrl(url);
  return relative.split("/").filter((part) => part !== "" && part !== "..").join("/");
}

function pathOfUrl(url: string): string {
  const afterScheme = url.split("://")[1] ?? "";
  const slash = afterScheme.indexOf("/");
  return slash < 0 ? "" : afterScheme.slice(slash + 1);
}
