import { z } from "zod";
import { agentIds } from "../agents/adapters.js";

const agentIdSchema = z.enum(agentIds);

const skillIdSchema = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(64);

const contentHashSchema = z.string().regex(/^sha256:[a-f0-9]{64}$/);

export const skillFrontmatterSchema = z
  .object({
    name: skillIdSchema,
    description: z.string().min(1),
    license: z.string().min(1).optional(),
    tags: z.array(z.string().min(1)).optional(),
  })
  .catchall(z.unknown());

export const localSourceSchema = z
  .object({
    kind: z.literal("local"),
  })
  .strict();

export const gitSourceSchema = z
  .object({
    kind: z.literal("git"),
    url: z.string().min(1),
    path: z.string().min(1).optional(),
    ref: z.string().min(1).optional(),
    revision: z.string().min(1).optional(),
  })
  .strict();

export const bundledSourceSchema = z
  .object({
    kind: z.literal("bundled"),
    id: z.literal("skill-finder"),
  })
  .strict();

const librarySkillSchema = z
  .object({
    source: z.discriminatedUnion("kind", [localSourceSchema, gitSourceSchema]),
    contentHash: contentHashSchema,
    license: z.string().min(1).optional(),
  })
  .strict();

export const libraryLockSchema = z
  .object({
    schemaVersion: z.literal(1),
    skills: z.record(skillIdSchema, librarySkillSchema),
  })
  .strict();

export const libraryIndexSchema = z
  .object({
    schemaVersion: z.literal(1),
    skills: z.array(
      z
        .object({
          id: skillIdSchema,
          name: skillIdSchema,
          description: z.string().min(1),
          tags: z.array(z.string().min(1)),
          contentHash: contentHashSchema,
        })
        .strict(),
    ),
  })
  .strict();

const registryLocalSourceSchema = z
  .object({
    kind: z.literal("local"),
    path: z.string().min(1),
  })
  .strict();

const registryGitSourceSchema = z
  .object({
    kind: z.literal("git"),
    url: z.string().min(1),
    ref: z.string().min(1).optional(),
    path: z.string().min(1).optional(),
  })
  .strict();

export const registrySchema = z
  .object({
    schemaVersion: z.literal(1),
    name: z.string().min(1),
    description: z.string().min(1).optional(),
    skills: z.array(
      z
        .object({
          id: skillIdSchema,
          name: skillIdSchema,
          description: z.string().min(1),
          tags: z.array(z.string().min(1)),
          version: z.string().min(1).optional(),
          license: z.string().min(1).optional(),
          source: z.discriminatedUnion("kind", [
            registryLocalSourceSchema,
            registryGitSourceSchema,
          ]),
        })
        .strict(),
    ),
  })
  .strict();

export const configSchema = z
  .object({
    schemaVersion: z.literal(1),
    preferredAgents: z.array(agentIdSchema),
    defaultSource: z.string().min(1),
    syncRemote: z.string().min(1),
    installPolicy: z.literal("confirm"),
  })
  .strict();

export const sourcesFileSchema = z
  .object({
    schemaVersion: z.literal(1),
    sources: z.array(
      z
        .object({
          id: z.string().min(1),
          url: z.string().min(1),
          ref: z.string().min(1),
        })
        .strict(),
    ),
  })
  .strict();

const projectSkillSchema = z
  .object({
    source: z.discriminatedUnion("kind", [localSourceSchema, gitSourceSchema, bundledSourceSchema]),
    contentHash: contentHashSchema,
    targets: z.array(
      z
        .object({
          agent: agentIdSchema,
          path: z.string().min(1),
        })
        .strict(),
    ),
  })
  .strict();

export const projectLockSchema = z
  .object({
    schemaVersion: z.literal(1),
    skills: z.record(skillIdSchema, projectSkillSchema),
  })
  .strict();

export type LibraryLock = z.infer<typeof libraryLockSchema>;
export type LibraryIndex = z.infer<typeof libraryIndexSchema>;
export type Registry = z.infer<typeof registrySchema>;
export type ProjectLock = z.infer<typeof projectLockSchema>;
export type ArsenalConfig = z.infer<typeof configSchema>;
export type LibrarySkillRecord = LibraryLock["skills"][string];
export type ProjectSkillRecord = ProjectLock["skills"][string];
