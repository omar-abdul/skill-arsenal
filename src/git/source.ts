import { rejected } from "../domain/errors.js";

const scpPattern = /^git@([A-Za-z0-9.-]+):([A-Za-z0-9._~/-]+)$/;

function assertNoCredential(url: URL): void {
  if (url.password !== "") {
    throw rejected("Git URLs must not contain credentials. Use your existing Git credentials.");
  }
  if (url.protocol === "ssh:" && url.username !== "" && url.username !== "git") {
    throw rejected("Git URLs must not contain credentials. Use your existing Git credentials.");
  }
  if (url.protocol !== "ssh:" && url.username !== "") {
    throw rejected("Git URLs must not contain credentials. Use your existing Git credentials.");
  }
}

function assertPlainUrl(url: URL): void {
  if (url.search !== "" || url.hash !== "") {
    throw rejected("Git URLs must not include a query or fragment.");
  }
}

/** Clone URL when `source` is a Git remote. Returns null for a local directory. */
export function gitCloneUrl(source: string): string | null {
  if (source.startsWith("git@")) {
    const match = scpPattern.exec(source);
    const host = match?.[1];
    const repoPath = match?.[2];
    if (match === null || host === undefined || repoPath === undefined || repoPath.includes("..")) {
      throw rejected("Git SSH source must look like git@host:owner/repo.");
    }
    return source;
  }

  if (source.includes("://")) {
    let url: URL;
    try {
      url = new URL(source);
    } catch {
      throw rejected("Git source is not a valid URL.");
    }
    assertNoCredential(url);
    assertPlainUrl(url);
    if (url.protocol === "http:" || url.protocol === "git:") {
      throw rejected("Only https, ssh, and file Git URLs are allowed.");
    }
    if (url.protocol === "file:") {
      if (url.hostname !== "" && url.hostname !== "localhost") {
        throw rejected("file Git URLs must point at this machine.");
      }
      return url.href;
    }
    if (url.protocol === "https:" || url.protocol === "ssh:") {
      return url.href;
    }
    throw rejected("Only https, ssh, and file Git URLs are allowed.");
  }

  const parts = source.split("/");
  const host = parts[0];
  if (
    host !== undefined &&
    host.includes(".") &&
    !host.startsWith(".") &&
    parts.length >= 3 &&
    parts.every((part) => part.length > 0 && part !== "." && part !== "..")
  ) {
    return `https://${parts.join("/")}`;
  }
  if (parts.length === 2 && parts.every((part) => /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(part))) {
    return `https://github.com/${parts[0]}/${parts[1]}`;
  }
  return null;
}

export function assertGitRef(ref: string): string {
  if (
    ref.length === 0 ||
    ref.length > 256 ||
    ref.startsWith("-") ||
    ref.startsWith("/") ||
    ref.endsWith("/") ||
    ref.endsWith(".lock") ||
    ref.includes("..") ||
    /[\s:\\?*[\]~^@]/.test(ref)
  ) {
    throw rejected(`Git ref "${ref}" is not allowed.`);
  }
  return ref;
}

/**
 * A configured remote made safe to print. Remotes added outside Arsenal may carry tokens in the
 * user, password, query or a remote-helper address, so anything that could be a secret is masked.
 */
export function redactRemoteUrl(value: string): string {
  const helper = /^([A-Za-z0-9+.-]+)::/.exec(value)?.[1];
  if (helper !== undefined) {
    return `${helper}::***`;
  }
  if (value.includes("://")) {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return "***";
    }
    const sshUser = url.protocol === "ssh:" && url.username === "git";
    if (url.password === "" && (url.username === "" || sshUser) && !url.search && !url.hash) {
      return value;
    }
    if (!sshUser && url.username !== "") {
      url.username = "***";
    }
    url.password = "";
    url.search = "";
    url.hash = "";
    return url.href;
  }
  // scp-like `user@host:path`; a separator before the last @ means it is a local path instead.
  return value.replace(/^([^/\\]+)@(?=[^@]*:)/, (match, user: string) =>
    user === "git" ? match : "***@",
  );
}
