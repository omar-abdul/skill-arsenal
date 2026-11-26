import path from "node:path";
import { parse } from "yaml";
import { rejected } from "../domain/errors.js";
import { skillFrontmatterSchema } from "../domain/schemas.js";
import { assertSkillId } from "../domain/skill-id.js";

export type SkillDocument = {
  id: string;
  description: string;
  tags: string[];
  license?: string;
};

export function parseSkillDocument(source: string): SkillDocument {
  const text = source.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  if (!text.startsWith("---\n")) {
    throw rejected("SKILL.md must start with YAML frontmatter.");
  }
  const close = text.indexOf("\n---", 3);
  if (close === -1) {
    throw rejected("SKILL.md frontmatter is missing a closing --- line.");
  }
  const after = text.slice(close + 4);
  if (after.length > 0 && !after.startsWith("\n")) {
    throw rejected("SKILL.md frontmatter is missing a closing --- line.");
  }
  let raw: unknown;
  try {
    raw = parse(text.slice(4, close));
  } catch {
    throw rejected("SKILL.md frontmatter is not valid YAML.");
  }
  const parsed = skillFrontmatterSchema.safeParse(raw);
  if (!parsed.success) {
    throw rejected("SKILL.md frontmatter must include a valid name and description.");
  }
  const id = assertSkillId(parsed.data.name);
  const document: SkillDocument = {
    id,
    description: parsed.data.description,
    tags: parsed.data.tags ?? [],
  };
  if (parsed.data.license !== undefined) {
    document.license = parsed.data.license;
  }
  return document;
}

export function skillDocumentPath(skillRoot: string): string {
  return path.join(skillRoot, "SKILL.md");
}
