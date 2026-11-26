import { describe, expect, it } from "vitest";
import { rankSkills } from "../../src/search/rank.js";

const skills = [
  {
    id: "sveltekit",
    name: "sveltekit",
    description: "SvelteKit development conventions",
    tags: ["typescript", "frontend"],
  },
  {
    id: "testing",
    name: "testing",
    description: "Write vitest coverage",
    tags: ["tests"],
  },
];

describe("rankSkills", () => {
  it("ranks an exact id above a description token and breaks ties by id", () => {
    const hits = rankSkills(skills, "sveltekit");
    expect(hits[0]).toMatchObject({ id: "sveltekit", score: 1000 });
    const described = rankSkills(
      [
        { id: "zeta", name: "zeta", description: "uses vitest", tags: [] },
        { id: "alpha", name: "alpha", description: "uses vitest", tags: [] },
      ],
      "vitest",
    );
    expect(described.map((hit) => hit.id)).toEqual(["alpha", "zeta"]);
  });

  it("ranks a tag match above a description match", () => {
    const hits = rankSkills(skills, "frontend");
    expect(hits.map((hit) => hit.id)).toEqual(["sveltekit"]);
    expect(hits[0]?.score).toBe(50);
  });
});
