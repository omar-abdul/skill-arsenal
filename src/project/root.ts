import { execFile } from "node:child_process";
import path from "node:path";

export function findGitRoot(cwd: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      "git",
      ["-C", cwd, "rev-parse", "--show-toplevel"],
      { windowsHide: true },
      (error, stdout) => {
        if (error) {
          resolve(null);
          return;
        }
        const root = stdout.trim();
        resolve(root.length > 0 ? root : null);
      },
    );
  });
}

export async function resolveProjectDir(
  cwd: string,
  explicit: string | undefined,
): Promise<string> {
  if (explicit !== undefined && explicit.trim() !== "") {
    return path.resolve(cwd, explicit);
  }
  const gitRoot = await findGitRoot(cwd);
  return gitRoot ?? path.resolve(cwd);
}
