import type { Command } from "commander";
import path from "node:path";
import { dedupeAgents, requireAgent } from "../agents/adapters.js";
import { executeCommand } from "../output/present.js";
import { resolveAgentIds } from "../application/agents.js";
import { getSkills } from "../application/get-skills.js";
import { initProject } from "../application/init-project.js";
import { installLocalSkill } from "../application/install-local.js";
import { listGlobalSkills, listInstalledProjectSkills } from "../application/list-skills.js";
import { searchGlobalSkills } from "../application/search-skills.js";
import { invalidArguments } from "../domain/errors.js";
import { createLibrary } from "../library/store.js";
import { resolveProjectDir } from "../project/root.js";
import type { Runtime } from "../runtime.js";
import { resolveArsenalHome } from "../storage/home.js";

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
    .description("Create the personal Arsenal home")
    .option("--repo <url>", "Personal library Git remote")
    .action(async (options: { repo?: string }) => {
      const { json, agents } = globals();
      await executeCommand(runtime, json, async () => {
        if (options.repo !== undefined) {
          throw invalidArguments("Git remotes are not implemented yet. Run setup without --repo.");
        }
        const preferredAgents: "pi"[] = [];
        for (const agentId of dedupeAgents(agents)) {
          preferredAgents.push(requireAgent(agentId).id);
        }
        const home = resolveArsenalHome(runtime.env, runtime.cwd);
        const createdLibrary = await createLibrary(home, preferredAgents);
        const message = createdLibrary.created
          ? `Created Arsenal home at ${createdLibrary.layout.home}\n`
          : `Arsenal home already exists at ${createdLibrary.layout.home}\n`;
        return {
          human: message,
          warnings: [],
          data: {
            home: createdLibrary.layout.home,
            created: createdLibrary.created,
            preferredAgents,
          },
        };
      });
    });

  program
    .command("install")
    .description("Copy a local skill into the global library")
    .argument("<source>", "Local skill directory, or a directory that contains skills")
    .option("--skill <id>", "Skill id when the source contains more than one skill")
    .option("--replace", "Overwrite a different global copy of the same skill")
    .action(async (source: string, options: { skill?: string; replace?: boolean }) => {
      const { json } = globals();
      await executeCommand(runtime, json, async () => {
        const installed = await installLocalSkill({
          home: resolveArsenalHome(runtime.env, runtime.cwd),
          source: path.resolve(runtime.cwd, source),
          replace: options.replace === true,
          ...(options.skill !== undefined ? { skillId: options.skill } : {}),
        });
        return {
          human: `${installed.status} ${installed.id} ${installed.contentHash}\n`,
          warnings: installed.warnings,
          data: {
            id: installed.id,
            status: installed.status,
            contentHash: installed.contentHash,
          },
        };
      });
    });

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
          const [agentId] = await resolveAgentIds(home, agents);
          if (agentId === undefined) {
            throw invalidArguments("Pass --agent pi.");
          }
          const listed = await listInstalledProjectSkills({
            projectDir: resolvedProject,
            agentId,
          });
          const lines = listed.skills.map(
            (skill) => `${skill.status}\t${skill.id}\t${skill.description}`,
          );
          return {
            human: lines.length === 0 ? "No project skills.\n" : textBlock(lines),
            warnings: listed.warnings,
            data: { skills: listed.skills },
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
        const agentIds = await resolveAgentIds(home, agents);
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
    .command("init")
    .description("Install Skill Finder into the project")
    .option("--replace", "Overwrite a different Skill Finder copy")
    .action(async (options: { replace?: boolean }) => {
      const { json, projectDir, agents } = globals();
      await executeCommand(runtime, json, async () => {
        const home = resolveArsenalHome(runtime.env, runtime.cwd);
        const agentIds = await resolveAgentIds(home, agents);
        const results = await initProject({
          projectDir: await resolveProjectDir(runtime.cwd, projectDir),
          agentIds,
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
}
