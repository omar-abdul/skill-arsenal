import type { LibrarySkillRecord, ProjectSkillRecord } from "../domain/schemas.js";

/** Project lock source copied from a global record, without machine-local paths. */
export function sourceForProject(
  record: LibrarySkillRecord | undefined,
): ProjectSkillRecord["source"] {
  // Libraries recorded before file:// installs became local copies may still hold such a URL.
  if (
    record === undefined ||
    record.source.kind === "local" ||
    record.source.url.toLowerCase().startsWith("file:")
  ) {
    return { kind: "local" };
  }
  const source: {
    kind: "git";
    url: string;
    path?: string;
    ref?: string;
    revision?: string;
  } = { kind: "git", url: record.source.url };
  if (record.source.path !== undefined) {
    source.path = record.source.path;
  }
  if (record.source.ref !== undefined) {
    source.ref = record.source.ref;
  }
  if (record.source.revision !== undefined) {
    source.revision = record.source.revision;
  }
  return source;
}
