import type { Command } from "commander";
import { lstat } from "node:fs/promises";
import path from "node:path";
import { dedupeAgents, requireAgent, type AgentId } from "../agents/adapters.js";
import { executeCommand } from "../output/present.js";
import { resolveAgentIds, resolveProjectAgentIds } from "../application/agents.js";
import { getSkills } from "../application/get-skills.js";
import { initProject } from "../application/init-project.js";
import { listRemotes } from "../application/list-remotes.js";
import { removeProjectSkill } from "../application/remove-project.js";
import { projectStatusForAgents } from "../application/status.js";
import { pushLibrary } from "../application/push-library.js";
import { pullLibrary } from "../application/pull-library.js";
import { setupLibrary } from "../application/setup-library.js";
import { uninstallGlobalSkill } from "../application/uninstall-global.js";
import { updateProjectSkills } from "../application/update-project.js";
import { installGitSkill } from "../application/install-git.js";
import { installLocalSkill } from "../application/install-local.js";
import { installProjectSkills } from "../application/install-project-skills.js";
import { gitCloneUrl } from "../git/source.js";
import {
  listGlobalSkills,
  listInstalledProjectSkills,
  type ProjectSkillRow,
} from "../application/list-skills.js";
import { searchGlobalSkills } from "../application/search-skills.js";
import { invalidArguments, notFound } from "../domain/errors.js";
import { resolveProjectDir } from "../project/root.js";
import type { Runtime } from "../runtime.js";
import { resolveArsenalHome } from "../storage/home.js";
import { isBareSkillName, resolveBareSkillName } from "../sources/resolve-name.js";

type GlobalOptions = {
  json?: boolean;
  projectDir?: string;
  agent?: string[];
};

function textBlock(lines: string[]): string {
  if (lines.length === 0) {
    return "";
  }
  return `${lines.join("\n")}\n`;
}

export function registerCommands(program: Command, runtime: Runtime): void {
  const globals = (): { json: boolean; projectDir: string | undefined; agents: string[] } => {
    const options = program.opts<GlobalOptions>();
    return {
      json: options.json === true,
      projectDir: options.projectDir,
      agents: [...(options.agent ?? [])],
    };
  };

  program
    .command("setup")
    .description("Create the personal Arsenal home and optionally configure a Git remote")
    .option("--repo <url>", "Personal library Git remote URL")
    .option("-n, --name <remote>", "Remote name (default: origin; requires --repo)")
    .option("--replace-remote", "Change an existing remote URL (requires --repo)")
    .action(async (options: { repo?: string; name?: string; replaceRemote?: boolean }) => {
      const { json, agents } = globals();
      await executeCommand(runtime, json, async () => {
        const preferredAgents: AgentId[] = [];
        for (const agentId of dedupeAgents(agents)) {
          preferredAgents.push(requireAgent(agentId).id);
        }
        const home = resolveArsenalHome(runtime.env, runtime.cwd);
        const result = await setupLibrary({
          home,
          preferredAgents,
          ...(options.repo === undefined ? {} : { repo: options.repo }),
          ...(options.name === undefined ? {} : { remoteName: options.name }),
          replaceRemote: options.replaceRemote === true,
        });
        const message = result.created
          ? `Created Arsenal home at ${result.home}\n`
          : `Arsenal home already exists at ${result.home}\n`;
        return {
          human: message,
          warnings: [],
          data: {
            home: result.home,
            created: result.created,
            preferredAgents,
            remote: result.remote,
            remoteConfigured: result.remoteConfigured,
            remoteReplaced: result.remoteReplaced,
          },
        };
      });
    });

  program
    .command("remote")
    .description("Show the Git remotes configured for the personal library")
    .action(async () => {
      const { json } = globals();
      await executeCommand(runtime, json, async () => {
        const remotes = await listRemotes({
          home: resolveArsenalHome(runtime.env, runtime.cwd),
        });
        const lines = remotes.flatMap(({ name, urls, pushUrls }) => [
          ...urls.map((url) => `${name}\t${url}`),
          ...pushUrls.map((url) => `${name}\t${url}\t(push)`),
        ]);
        return {
          human:
            lines.length === 0
              ? "No remote is configured. Run arsenal setup --repo <url> to add one.\n"
              : textBlock(lines),
          warnings: [],
          data: { remotes },
        };
      });
    });

  program
    .command("push")
    .description("Preview or publish the personal library to a Git remote")
    .argument("[remote]", "Configured remote (default: origin)")
    .option(
      "--approve-redistribution",
      "Commit and push after reviewing the library diff and sharing rights",
    )
    .option("--diff", "Show the full patch instead of a per-file summary")
    .action(
      async (
        remote: string | undefined,
        options: { approveRedistribution?: boolean; diff?: boolean },
      ) => {
        const { json } = globals();
        await executeCommand(runtime, json, async () => {
          const result = await pushLibrary({
            home: resolveArsenalHome(runtime.env, runtime.cwd),
            ...(remote === undefined ? {} : { remote }),
            approve: options.approveRedistribution === true,
            fullDiff: options.diff === true,
          });
          return {
            human:
              result.status === "preview"
                ? `${result.diff}${result.catalogCurrent ? "" : "registry.json is out of date and will be regenerated when you publish.\n"}Preview only. Run with --diff to see the full patch. Review content and redistribution rights, then pass --approve-redistribution to publish.\n`
                : `${result.diff}Pushed ${result.revision} to ${result.remote}.\n`,
            warnings: [],
            data: result,
          };
        });
      },
    );

  program
    .command("pull")
    .description(
      "Restore, fast-forward, or merge the personal library from a Git remote, keeping local skills",
    )
    .argument("[remote]", "Configured remote (default: origin)")
    .option(
      "--prefer <side>",
      "Settle skills both sides changed differently: local (keep this machine's) or remote",
    )
    .action(async (remote: string | undefined, options: { prefer?: string }) => {
      const { json } = globals();
      await executeCommand(runtime, json, async () => {
        const prefer = options.prefer;
        if (prefer !== undefined && prefer !== "local" && prefer !== "remote") {
          throw invalidArguments("--prefer must be local or remote.");
        }
        const result = await pullLibrary({
          home: resolveArsenalHome(runtime.env, runtime.cwd),
          ...(remote === undefined ? {} : { remote }),
          ...(prefer === undefined ? {} : { prefer }),
        });
        let human = `${result.status} library from ${result.remote} (${result.revision}).\n`;
        if (result.conflicts.length > 0) {
          human += `Kept the ${prefer ?? "local"} version of: ${result.conflicts.join(", ")}.\n`;
        }
        const kept = result.keptLocal.filter((id) => !result.conflicts.includes(id));
        if (kept.length > 0) {
          human += `Kept this machine's changes to: ${kept.join(", ")}.\n`;
        }
        if (result.unpublished) {
          human += `Run arsenal push ${result.remote === "origin" ? "" : `${result.remote} `}to review and publish local changes.\n`;
        }
        return { human, warnings: [], data: result };
      });
    });

  program
    .command("install")
    .description("Copy a local skill or clone a Git skill into the global library")
    .argument("[source]", "Local directory, Git URL, or host/owner/repo shorthand")
    .option("--all", "Import all skills from the current project's agent skill directories")
    .option("--skill <id>", "Skill id when the source contains more than one skill")
    .option("--ref <ref>", "Git branch or tag to clone")
    .option("--replace", "Overwrite a different global copy of the same skill")
    .action(
      async (
        source: string | undefined,
        options: { all?: boolean; skill?: string; ref?: string; replace?: boolean },
      ) => {
        const { json, projectDir } = globals();
        await executeCommand(runtime, json, async () => {
          const home = resolveArsenalHome(runtime.env, runtime.cwd);
          const skillId = options.skill;
          const replace = options.replace === true;
          if (options.all === true) {
            if (source !== undefined || skillId !== undefined || options.ref !== undefined) {
              throw invalidArguments("Use install --all without a source, --skill, or --ref.");
            }
            const project = await resolveProjectDir(runtime.cwd, projectDir);
            const installed = await installProjectSkills({ home, projectDir: project, replace });
            return {
              human: textBlock(
                installed.results.map(
                  (result) => `${result.status} ${result.id} ${result.contentHash}`,
                ),
              ),
              warnings: installed.warnings,
              data: {
                results: installed.results.map(({ id, status, contentHash, source }) => ({
                  id,
                  status,
                  contentHash,
                  source,
                })),
              },
            };
          }
          if (source === undefined) {
            throw invalidArguments("Pass a source, or use install --all to import project skills.");
          }
          const localPath = path.resolve(runtime.cwd, source);
          const named = isBareSkillName(source)
            ? await resolveBareSkillName(source, {
                cwd: runtime.cwd,
                env: runtime.env,
                fetch: globalThis.fetch,
              })
            : null;
          if (named !== null && named.git === undefined && named.directory === undefined) {
            throw notFound(`No skill named ${source} was found.`);
          }
          const installed =
            named?.git !== undefined
              ? await installGitSkill({
                  home,
                  url: named.git.url,
                  skillId: skillId ?? named.git.skillId,
                  replace,
                  ...(options.ref !== undefined ? { ref: options.ref } : {}),
                })
              : named?.directory !== undefined
                ? await installLocalSkill({
                    home,
                    source: named.directory,
                    replace,
                    ...(skillId !== undefined ? { skillId } : {}),
                  })
                : (await isLocalDirectory(localPath, source))
                  ? await installLocalSkill({
                      home,
                      source: localPath,
                      replace,
                      ...(skillId !== undefined ? { skillId } : {}),
                    })
                  : await installGitSkill({
                      home,
                      url: requireGitUrl(source),
                      replace,
                      ...(skillId !== undefined ? { skillId } : {}),
                      ...(options.ref !== undefined ? { ref: options.ref } : {}),
                    });
          return {
            human: `${installed.status} ${installed.id} ${installed.contentHash}\n`,
            warnings: [...(named?.warnings ?? []), ...installed.warnings],
            data: {
              id: installed.id,
              status: installed.status,
              contentHash: installed.contentHash,
              source: installed.source,
              ...(named !== null ? { via: named.via } : {}),
            },
          };
        });
      },
    );

  program
    .command("list")
    .description("List global skills, or project skills with --project")
    .option("--project", "List skills in the project")
    .action(async (options: { project?: boolean }) => {
      const { json, projectDir, agents } = globals();
      await executeCommand(runtime, json, async () => {
        const resolvedProject = await resolveProjectDir(runtime.cwd, projectDir);
        if (options.project === true) {
          const home = resolveArsenalHome(runtime.env, runtime.cwd);
          const { agentIds } = await resolveProjectAgentIds({
            home,
            explicit: agents,
            env: runtime.env,
            projectDir: resolvedProject,
            includeDetected: true,
          });
          const skills: (ProjectSkillRow & { agent: AgentId })[] = [];
          const warnings: string[] = [];
          for (const agentId of agentIds) {
            const listed = await listInstalledProjectSkills({
              projectDir: resolvedProject,
              agentId,
            });
            skills.push(...listed.skills.map((skill) => ({ ...skill, agent: agentId })));
            warnings.push(...listed.warnings);
          }
          const lines = skills.map(
            (skill) => `${skill.status}\t${skill.id}\t${skill.agent}\t${skill.description}`,
          );
          return {
            human: lines.length === 0 ? "No project skills.\n" : textBlock(lines),
            warnings,
            data: { skills },
          };
        }
        const listed = await listGlobalSkills({
          home: resolveArsenalHome(runtime.env, runtime.cwd),
          projectDir: resolvedProject,
        });
        const lines = listed.skills.map((skill) => `${skill.id}\t${skill.description}`);
        return {
          human: lines.length === 0 ? "No skills in the global library.\n" : textBlock(lines),
          warnings: listed.warnings,
          data: { skills: listed.skills },
        };
      });
    });

  program
    .command("search")
    .description("Search the global library")
    .argument("<query>", "Search text matched against id, tags, and description")
    .action(async (query: string) => {
      const { json, projectDir } = globals();
      await executeCommand(runtime, json, async () => {
        const found = await searchGlobalSkills({
          home: resolveArsenalHome(runtime.env, runtime.cwd),
          projectDir: await resolveProjectDir(runtime.cwd, projectDir),
          query,
        });
        const lines = found.skills.map(
          (skill) => `${skill.id}\t${skill.score}\t${skill.description}`,
        );
        return {
          human: lines.length === 0 ? "No matching skills.\n" : textBlock(lines),
          warnings: found.warnings,
          data: { skills: found.skills },
        };
      });
    });

  program
    .command("get")
    .description("Copy global skills into the project")
    .argument("[names...]", "Skill ids to copy")
    .option("--replace", "Overwrite a different project copy")
    .action(async (names: string[], options: { replace?: boolean }) => {
      const { json, projectDir, agents } = globals();
      await executeCommand(runtime, json, async () => {
        const home = resolveArsenalHome(runtime.env, runtime.cwd);
        const resolvedProject = await resolveProjectDir(runtime.cwd, projectDir);
        const agentIds = await resolveAgentIds({
          home,
          explicit: agents,
          env: runtime.env,
          projectDir: resolvedProject,
        });
        const results = await getSkills({
          home,
          projectDir: resolvedProject,
          agentIds,
          skillIds: names,
          replace: options.replace === true,
        });
        return {
          human: textBlock(
            results.map((result) => `${result.status}\t${result.id}\t${result.path}`),
          ),
          warnings: [],
          data: { results },
        };
      });
    });

  program
    .command("status")
    .description("Show whether project skills match the lock and the global library")
    .action(async () => {
      const { json, projectDir, agents } = globals();
      await executeCommand(runtime, json, async () => {
        const home = resolveArsenalHome(runtime.env, runtime.cwd);
        const resolvedProject = await resolveProjectDir(runtime.cwd, projectDir);
        const { agentIds } = await resolveProjectAgentIds({
          home,
          explicit: agents,
          env: runtime.env,
          projectDir: resolvedProject,
          includeDetected: true,
        });
        const reported = await projectStatusForAgents({
          home,
          projectDir: resolvedProject,
          agentIds,
        });
        const lines = [
          ...reported.project.map((row) => `project\t${row.status}\t${row.id}\t${row.path}`),
          ...reported.library.map((row) => `library\t${row.projectStatus}\t${row.id}`),
        ];
        return {
          human: lines.length === 0 ? "No skills.\n" : textBlock(lines),
          warnings: reported.warnings,
          // `agent` is kept for existing consumers; `agents` lists every agent reported.
          data: {
            agent: agentIds[0],
            agents: agentIds,
            project: reported.project,
            library: reported.library,
          },
        };
      });
    });

  program
    .command("update")
    .description("Copy newer global skills into the project without touching local edits")
    .argument("[names...]", "Skill ids to update")
    .option("--replace", "Overwrite a project copy that has local edits")
    .action(async (names: string[], options: { replace?: boolean }) => {
      const { json, projectDir, agents } = globals();
      await executeCommand(runtime, json, async () => {
        const home = resolveArsenalHome(runtime.env, runtime.cwd);
        const resolvedProject = await resolveProjectDir(runtime.cwd, projectDir);
        const { agentIds, fromLock } = await resolveProjectAgentIds({
          home,
          explicit: agents,
          env: runtime.env,
          projectDir: resolvedProject,
        });
        const updated = await updateProjectSkills({
          home,
          projectDir: resolvedProject,
          agentIds,
          recordedOnly: fromLock,
          skillIds: names,
          replace: options.replace === true,
        });
        const lines = updated.results.map(
          (result) => `${result.status}\t${result.id}\t${result.path}`,
        );
        return {
          human: lines.length === 0 ? "No project skills to update.\n" : textBlock(lines),
          warnings: updated.warnings,
          data: { results: updated.results },
        };
      });
    });

  program
    .command("remove")
    .description("Remove a managed project skill")
    .argument("<name>", "Skill id to remove from the project")
    .option("--replace", "Remove a project copy that has local edits")
    .action(async (name: string, options: { replace?: boolean }) => {
      const { json, projectDir, agents } = globals();
      await executeCommand(runtime, json, async () => {
        const home = resolveArsenalHome(runtime.env, runtime.cwd);
        const resolvedProject = await resolveProjectDir(runtime.cwd, projectDir);
        // Without --agent, remove every recorded copy so none is left behind silently.
        const explicitAgents =
          agents.length === 0
            ? undefined
            : await resolveAgentIds({
                home,
                explicit: agents,
                env: runtime.env,
                projectDir: resolvedProject,
              });
        const removed = await removeProjectSkill({
          projectDir: resolvedProject,
          ...(explicitAgents === undefined ? {} : { agentIds: explicitAgents }),
          skillId: name,
          replace: options.replace === true,
        });
        return {
          human: textBlock(removed.map((result) => `removed\t${result.id}\t${result.path}`)),
          warnings: [],
          data: { results: removed },
        };
      });
    });

  program
    .command("uninstall")
    .description("Remove a skill from the global library")
    .argument("<name>", "Skill id to remove from the global library")
    .action(async (name: string) => {
      const { json } = globals();
      await executeCommand(runtime, json, async () => {
        const home = resolveArsenalHome(runtime.env, runtime.cwd);
        const removed = await uninstallGlobalSkill({ home, skillId: name });
        return {
          human: `removed\t${removed.id}\n`,
          warnings: [],
          data: removed,
        };
      });
    });

  program
    .command("init")
    .description("Install Skill Finder into the project")
    .option("--replace", "Overwrite a different Skill Finder copy")
    .option("--runner <mode>", "Finder CLI runner: npx (default) or local")
    .action(async (options: { replace?: boolean; runner?: string }) => {
      const { json, projectDir, agents } = globals();
      await executeCommand(runtime, json, async () => {
        const home = resolveArsenalHome(runtime.env, runtime.cwd);
        const resolvedProject = await resolveProjectDir(runtime.cwd, projectDir);
        const agentIds = await resolveAgentIds({
          home,
          explicit: agents,
          env: runtime.env,
          projectDir: resolvedProject,
        });
        const runner = options.runner ?? "npx";
        if (runner !== "npx" && runner !== "local") {
          throw invalidArguments("--runner must be npx or local.");
        }
        const { results, agentsMd } = await initProject({
          projectDir: resolvedProject,
          agentIds,
          replace: options.replace === true,
          runner,
        });
        return {
          human: textBlock([
            ...results.map((result) => `${result.status}\t${result.id}\t${result.path}`),
            `${agentsMd}\tAGENTS.md\tarsenal-block`,
          ]),
          warnings: [],
          data: { results, agentsMd },
        };
      });
    });
}

async function isLocalDirectory(localPath: string, source: string): Promise<boolean> {
  if (source.includes("://") || source.startsWith("git@")) {
    return false;
  }
  try {
    const info = await lstat(localPath);
    if (info.isSymbolicLink()) {
      const { stat } = await import("node:fs/promises");
      const target = await stat(localPath);
      return target.isDirectory();
    }
    return info.isDirectory();
  } catch {
    return false;
  }
}

function requireGitUrl(source: string): string {
  const url = gitCloneUrl(source);
  if (url === null) {
    throw invalidArguments(`Source directory does not exist: ${source}`);
  }
  return url;
}
