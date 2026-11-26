import { homedir } from "node:os";
import path from "node:path";

export type LibraryLayout = {
  home: string;
  configPath: string;
  libraryRoot: string;
  skillsRoot: string;
  lockfilePath: string;
  indexPath: string;
  sourcesPath: string;
  gitignorePath: string;
  cacheRoot: string;
  locksRoot: string;
  tmpRoot: string;
  libraryLockPath: string;
};

export function resolveArsenalHome(env: NodeJS.ProcessEnv, cwd: string): string {
  const override = env["ARSENAL_HOME"];
  if (override !== undefined && override.trim() !== "") {
    return path.resolve(cwd, override);
  }
  return path.join(homedir(), ".arsenal");
}

export function libraryLayout(home: string): LibraryLayout {
  const libraryRoot = path.join(home, "library");
  const locksRoot = path.join(home, "locks");
  return {
    home,
    configPath: path.join(home, "config.json"),
    libraryRoot,
    skillsRoot: path.join(libraryRoot, "skills"),
    lockfilePath: path.join(libraryRoot, "library.lock.json"),
    indexPath: path.join(libraryRoot, "index.json"),
    sourcesPath: path.join(libraryRoot, "sources.json"),
    gitignorePath: path.join(libraryRoot, ".gitignore"),
    cacheRoot: path.join(home, "cache"),
    locksRoot,
    tmpRoot: path.join(home, "tmp"),
    libraryLockPath: path.join(locksRoot, "library.lock"),
  };
}
