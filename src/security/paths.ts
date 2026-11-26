import path from "node:path";
import { rejected } from "../domain/errors.js";

function hasControlCharacter(segment: string): boolean {
  for (const character of segment) {
    if (character.charCodeAt(0) <= 31) {
      return true;
    }
  }
  return false;
}

const reservedWindowsName = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

export function assertPortableSegment(segment: string): void {
  if (
    segment.length === 0 ||
    segment === "." ||
    segment === ".." ||
    segment.endsWith(" ") ||
    segment.endsWith(".") ||
    hasControlCharacter(segment) ||
    /[<>:"|?*]/.test(segment) ||
    reservedWindowsName.test(segment)
  ) {
    throw rejected(`Skill path segment "${segment}" is not portable.`);
  }
}

/** Relative portable path using `/`, with no absolute drives or parent segments. */
export function assertPortableRelative(value: string): string {
  if (value.length === 0 || path.win32.isAbsolute(value) || path.posix.isAbsolute(value)) {
    throw rejected("Path must be a relative portable path.");
  }
  const segments = value.split(/[\\/]+/);
  if (segments.some((segment) => segment.length === 0)) {
    throw rejected("Path must be a relative portable path.");
  }
  for (const segment of segments) {
    assertPortableSegment(segment);
  }
  return segments.join("/");
}

export function assertInsideRoot(root: string, target: string): string {
  const resolvedRoot = path.resolve(root);
  const resolvedTarget = path.resolve(target);
  const relative = path.relative(resolvedRoot, resolvedTarget);
  if (relative === "") {
    return resolvedTarget;
  }
  const segments = relative.split(path.sep);
  if (path.isAbsolute(relative) || segments.includes("..")) {
    throw rejected("Path escapes the allowed root.");
  }
  return resolvedTarget;
}

export function portableRelative(root: string, target: string): string {
  const inside = assertInsideRoot(root, target);
  const relative = path.relative(path.resolve(root), inside);
  return relative.split(path.sep).join("/");
}
