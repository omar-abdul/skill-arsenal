import { execFile } from "node:child_process";
import { isNodeError, network, notFound, rejected } from "../domain/errors.js";

function redact(text: string): string {
  return text.replace(/([a-z][a-z0-9+.-]*:\/\/)[^/\s:@]+:[^@\s/]+@/gi, "$1***@");
}

export function runGit(
  args: readonly string[],
  options: { cwd?: string; timeoutMs: number },
): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      "git",
      args,
      {
        cwd: options.cwd,
        timeout: options.timeoutMs,
        windowsHide: true,
        maxBuffer: 1024 * 1024,
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: "0",
          GCM_INTERACTIVE: "Never",
        },
      },
      (error, stdout, stderr) => {
        if (error) {
          if (isNodeError(error, "ENOENT")) {
            reject(rejected("Git is not available on PATH."));
            return;
          }
          if (isNodeError(error, "ETIMEDOUT") || ("killed" in error && error.killed)) {
            reject(network("Git timed out."));
            return;
          }
          const detail =
            redact(`${stderr}`.trim() || error.message).split("\n")[0] ?? "Git failed.";
          if (
            /authentication|permission denied|could not read from remote|unable to access/i.test(
              detail,
            )
          ) {
            reject(network(detail));
            return;
          }
          if (/not found/i.test(detail)) {
            reject(notFound(detail));
            return;
          }
          reject(network(detail));
          return;
        }
        resolve(stdout);
      },
    );
  });
}
