import { mkdir, mkdtemp, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { resolveBareSkillName } from "../../src/sources/resolve-name.js";

const catalog = {
  skills: [
    {
      source: "other/skills",
      skillId: "find-skills",
      name: "find-skills",
      installs: 10,
    },
    {
      source: "vercel-labs/skills",
      skillId: "find-skills",
      name: "find-skills",
      installs: 100,
    },
    {
      source: "skills.example",
      skillId: "find-skills",
      name: "find-skills",
      installs: 1000,
    },
  ],
};

function fetchCatalog(body: unknown): typeof fetch {
  return async () =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
}

describe("resolveBareSkillName", () => {
  it("adopts a copy in a project agent folder before calling the catalog", async () => {
    const cwd = await mkdtemp(path.join(tmpdir(), "arsenal-name-"));
    const shared = path.join(cwd, ".agents", "skills", "find-skills");
    await mkdir(shared, { recursive: true });
    await writeFile(
      path.join(shared, "SKILL.md"),
      "---\nname: find-skills\ndescription: project copy\n---\n",
      "utf8",
    );
    // npx skills links agent folders to the shared copy; a link counts once.
    await mkdir(path.join(cwd, ".claude", "skills"), { recursive: true });
    await symlink(shared, path.join(cwd, ".claude", "skills", "find-skills"), "junction");

    const resolved = await resolveBareSkillName("find-skills", {
      cwd,
      env: {},
      fetch: async () => {
        throw new Error("catalog should not be called");
      },
    });

    expect(resolved.via).toBe("project-agent-skills");
    expect(resolved.directory).toBe(shared);
  });

  it("refuses to guess between differing copies in two agent folders", async () => {
    const cwd = await mkdtemp(path.join(tmpdir(), "arsenal-name-"));
    for (const [folder, description] of [
      [".agents", "first"],
      [".claude", "second"],
    ] as const) {
      const directory = path.join(cwd, folder, "skills", "find-skills");
      await mkdir(directory, { recursive: true });
      await writeFile(
        path.join(directory, "SKILL.md"),
        `---\nname: find-skills\ndescription: ${description}\n---\n`,
        "utf8",
      );
    }

    await expect(
      resolveBareSkillName("find-skills", {
        cwd,
        env: {},
        fetch: async () => {
          throw new Error("catalog should not be called");
        },
      }),
    ).rejects.toMatchObject({ code: "conflict" });
  });

  it("uses a skill already on disk and does not call the catalog", async () => {
    const cwd = await mkdtemp(path.join(tmpdir(), "arsenal-name-"));
    const skill = path.join(cwd, "skills", "find-skills");
    await mkdir(skill, { recursive: true });
    await writeFile(
      path.join(skill, "SKILL.md"),
      "---\nname: find-skills\ndescription: local\n---\n",
      "utf8",
    );

    const resolved = await resolveBareSkillName("find-skills", {
      cwd,
      env: {},
      fetch: async () => {
        throw new Error("catalog should not be called");
      },
    });

    expect(resolved.via).toBe("local-skills");
    expect(resolved.directory).toBe(skill);
  });

  it("refuses to choose between different catalog skills that share a name", async () => {
    const cwd = await mkdtemp(path.join(tmpdir(), "arsenal-name-"));
    const attempt = resolveBareSkillName("find-skills", {
      cwd,
      env: {},
      fetch: fetchCatalog(catalog),
    });

    await expect(attempt).rejects.toMatchObject({ code: "conflict" });
    const message = await attempt.catch((error: unknown) => (error as Error).message);
    expect(message).toContain("3 different skills named find-skills");
    expect(message).toContain(
      "arsenal install https://github.com/vercel-labs/skills --skill find-skills",
    );
    expect(message).toContain(
      "arsenal install https://github.com/other/skills --skill find-skills",
    );
  });

  it("installs the only catalog skill with a name, even when it is listed twice", async () => {
    const cwd = await mkdtemp(path.join(tmpdir(), "arsenal-name-"));
    const only = catalog.skills[1]!;
    const resolved = await resolveBareSkillName("find-skills", {
      cwd,
      env: {},
      fetch: fetchCatalog({ skills: [only, { ...only, installs: 5 }] }),
    });

    expect(resolved.via).toBe("vercel-skills");
    expect(resolved.git).toEqual({
      url: "https://github.com/vercel-labs/skills",
      skillId: "find-skills",
    });
    expect(resolved.warnings).toEqual([]);
  });

  it("falls back to ./skills/<name> when the catalog has no exact match", async () => {
    const cwd = await mkdtemp(path.join(tmpdir(), "arsenal-name-"));
    const skill = path.join(cwd, "skills", "local-only");
    await mkdir(skill, { recursive: true });
    await writeFile(
      path.join(skill, "SKILL.md"),
      "---\nname: local-only\ndescription: local\n---\n",
    );

    const resolved = await resolveBareSkillName("local-only", {
      cwd,
      env: {},
      fetch: fetchCatalog({ skills: [] }),
    });

    expect(resolved.via).toBe("local-skills");
    expect(resolved.directory).toBe(skill);
  });

  it("fails when neither the catalog nor a local skill folder has the name", async () => {
    const cwd = await mkdtemp(path.join(tmpdir(), "arsenal-name-"));
    await expect(
      resolveBareSkillName("missing", {
        cwd,
        env: {},
        fetch: fetchCatalog({ skills: [] }),
      }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("reports an unreachable catalog as a network failure, not a missing skill", async () => {
    const cwd = await mkdtemp(path.join(tmpdir(), "arsenal-name-"));
    await expect(
      resolveBareSkillName("missing", {
        cwd,
        env: {},
        fetch: async () => {
          throw new Error("offline");
        },
      }),
    ).rejects.toMatchObject({ code: "network" });
    await expect(
      resolveBareSkillName("missing", {
        cwd,
        env: {},
        fetch: async () => new Response("busy", { status: 503 }),
      }),
    ).rejects.toMatchObject({ code: "network" });
  });
});
