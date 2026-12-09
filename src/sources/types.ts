export type ResolvedSkillName = {
  via: "vercel-skills" | "local-skills" | "local-directory" | "project-agent-skills";
  warnings: string[];
  git?: { url: string; skillId: string };
  directory?: string;
};

export type SkillNameQuery = {
  name: string;
  cwd: string;
  env: NodeJS.ProcessEnv;
  fetch: typeof fetch;
};

export type SkillNameResolver = {
  id: string;
  resolve(query: SkillNameQuery): Promise<ResolvedSkillName | null>;
};
