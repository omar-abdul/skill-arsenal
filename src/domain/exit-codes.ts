/** Stable process exit codes from the CLI contract in project.md. */
export const ExitCode = {
  success: 0,
  unexpected: 1,
  invalid: 2,
  notFound: 3,
  conflict: 4,
  network: 5,
  rejected: 6,
  cancelled: 130,
} as const;

export type ExitCode = (typeof ExitCode)[keyof typeof ExitCode];
