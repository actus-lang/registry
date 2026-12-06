import { encodeUtf8, sha256Checksum } from "../../src/bytes/index.js";
import { treeOf, type FileTree } from "../../src/publication/index.js";
import { FULL_NAME, OWNER, PACKAGE, REPOSITORY_FILES, accountAndSource, indexLineText, provenanceText } from "../fixtures.js";

export const ARCHIVE_BYTES = encodeUtf8("archive of 1.1.0");
export const ARCHIVE_KEY = "work/wire/1.1.0.tar";
export const CONFIG_JSON = encodeUtf8(REPOSITORY_FILES["config.json"] ?? "");

/** The index repository before and after work/wire 1.1.0 is appended to 1.0.0. */
export function appendedVersion(): { before: FileTree; after: FileTree } {
  const first = `${indexLineText("1.0.0")}\n`;
  const common = { ...REPOSITORY_FILES, ...accountAndSource(), [`owners/${OWNER}`]: `${PACKAGE}\n`, [`provenance/${FULL_NAME}/1.0.0.json`]: provenanceText("1.0.0") };
  const second = `${first}${indexLineText("1.1.0", { sha256: sha256Checksum(ARCHIVE_BYTES) })}\n`;
  return {
    before: treeOf({ ...common, [`index/${FULL_NAME}`]: first }),
    after: treeOf({ ...common, [`index/${FULL_NAME}`]: second, [`provenance/${FULL_NAME}/1.1.0.json`]: provenanceText("1.1.0") }),
  };
}
