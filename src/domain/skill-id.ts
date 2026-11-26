import { rejected } from "./errors.js";

const skillIdPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function assertSkillId(value: string): string {
  if (value.length > 64 || !skillIdPattern.test(value)) {
    throw rejected(
      `Skill id "${value}" must be 1-64 characters of lowercase letters, digits, and single hyphens.`,
    );
  }
  return value;
}
