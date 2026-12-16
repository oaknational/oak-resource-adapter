import { z } from "zod";

import { lessonIdentitySchema } from "./requests.js";

export const oakMaterialRequestSchema = z.strictObject({
  lesson: lessonIdentitySchema,
});

export type OakMaterialRequest = z.input<typeof oakMaterialRequestSchema>;

const oakMaterialPartSchema = z
  .object({
    key: z.string(),
    label: z.string(),
    text: z.string().nullable(),
    warning: z.string().nullable(),
  })
  .readonly();

export type OakMaterialPart = z.infer<typeof oakMaterialPartSchema>;

export const oakMaterialResponseSchema = z
  .object({ parts: z.array(oakMaterialPartSchema).readonly() })
  .readonly();

export type OakMaterialResponse = z.infer<typeof oakMaterialResponseSchema>;

export const lessonDetailsResponseSchema = z
  .object({
    outcome: z.string().nullable(),
    keyLearningPoints: z.array(z.string()).readonly(),
    keywords: z
      .array(z.object({ keyword: z.string(), description: z.string() }).readonly())
      .readonly(),
    misconceptions: z
      .array(z.object({ misconception: z.string(), response: z.string() }).readonly())
      .readonly(),
  })
  .readonly();

export type LessonDetailsResponse = z.infer<typeof lessonDetailsResponseSchema>;
