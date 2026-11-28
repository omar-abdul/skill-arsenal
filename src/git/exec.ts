import { execFile } from "node:child_process";
import { isNodeError, network, notFound, rejected } from "../domain/errors.js";
import { directoryExceedsBytes } from "./size.js";

function redact(text: string): string {
  return text.replace(/([a-z][a-z0-9+.-]*:\/\/)[^/\s:@]+:[^@\s/]+@/gi, "$1***@");
}

export function runGit(
  args: readonly string[],
  options: { cwd?: string; timeoutMs: number; monitor?: { directory: string; maxBytes: number } },
): Promise<string> {
  return new Promise((resolve, reject) => {
    let limitError: Error | undefined;
    let finished = false;
    let checking = false;
    const child = execFile(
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
        finished = true;
        if (timer !== undefined) clearInterval(timer);
        if (limitError !== undefined) {
          reject(limitError);
          return;
        }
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
        if (options.monitor === undefined) {
          resolve(stdout);
          return;
        }
        void directoryExceedsBytes(options.monitor.directory, options.monitor.maxBytes).then(
          (exceeds) => {
            if (exceeds) reject(rejected("Git clone exceeds the disk size limit."));
            else resolve(stdout);
          },
          reject,
        );
      },
    );
    const monitor = options.monitor;
    const timer =
      monitor === undefined
        ? undefined
        : setInterval(() => {
            if (finished || checking) return;
            checking = true;
            void directoryExceedsBytes(monitor.directory, monitor.maxBytes).then(
              (exceeds) => {
                checking = false;
                if (exceeds && !finished) {
                  limitError = rejected("Git clone exceeds the disk size limit.");
                  child.kill();
                }
              },
              (error: unknown) => {
                checking = false;
                if (!finished) {
                  limitError =
                    error instanceof Error ? error : rejected("Cannot inspect Git clone size.");
                  child.kill();
                }
              },
            );
          }, 200);
    timer?.unref();
  });
}
