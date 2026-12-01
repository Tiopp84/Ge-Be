import { z } from "zod";

export const contentTypeSchema = z.enum([
  "vocabulary",
  "grammar",
  "exercise",
  "reading",
  "listening",
  "writing",
  "speaking",
]);

export type ContentType = z.infer<typeof contentTypeSchema>;

export const contentStatusSchema = z.enum([
  "draft",
  "review",
  "published",
  "archived",
]);

export type ContentStatus = z.infer<typeof contentStatusSchema>;

export const rightsStatusSchema = z.enum([
  "original",
  "licensed",
  "reference_only",
  "unknown",
]);

export type RightsStatus = z.infer<typeof rightsStatusSchema>;

export const partOfSpeechSchema = z.enum([
  "noun",
  "verb",
  "phrase",
  "adjective",
  "adverb",
  "pronoun",
]);

export const verbFormsSchema = z.object({
  infinitiv: z.string().min(1),
  present: z.record(z.string(), z.string()),
  note: z.string().optional(),
});

export const vocabularyDataSchema = z.object({
  lemma: z.string().min(1),
  pos: partOfSpeechSchema,
  posLabel: z.string().min(1),
  meaningVi: z.string().min(1),
  phonetic: z.string().default(""),
  article: z.enum(["der", "die", "das"]).optional(),
  gender: z.enum(["m", "f", "n"]).optional(),
  plural: z.string().optional(),
  verbForms: verbFormsSchema.optional(),
  note: z.string().optional(),
  examples: z
    .array(
      z.object({
        de: z.string().min(1),
        vi: z.string().min(1),
      }),
    )
    .default([]),
  topicIds: z.array(z.string()).default([]),
});

export const grammarDataSchema = z.object({
  title: z.string().min(1),
  subtitle: z.string().default(""),
  rule: z.array(z.string().min(1)).min(1),
  formula: z.string().optional(),
  table: z
    .object({
      headers: z.array(z.string()),
      rows: z.array(z.array(z.string())),
    })
    .optional(),
  examples: z
    .array(
      z.object({
        de: z.string().min(1),
        vi: z.string().min(1),
        note: z.string().optional(),
      }),
    )
    .default([]),
  exception: z.string().optional(),
  linkedExerciseIds: z.array(z.string()).default([]),
  linkedVocabularyIds: z.array(z.string()).default([]),
});

export const exerciseQuestionSchema = z.object({
  id: z.string().min(1),
  type: z.enum(["mcq", "truefalse", "fill", "order"]),
  instruction: z.string().min(1),
  prompt: z.string().min(1),
  options: z
    .array(
      z.object({
        id: z.string().min(1),
        label: z.string().min(1),
      }),
    )
    .optional(),
  answer: z.union([z.string(), z.array(z.string())]),
  acceptable: z.array(z.string()).optional(),
  words: z.array(z.string()).optional(),
  explanation: z.string().default(""),
  translation: z.string().optional(),
});

export const exerciseDataSchema = z.object({
  category: z.enum(["workbook", "custom"]),
  title: z.string().min(1),
  description: z.string().default(""),
  topicIds: z.array(z.string()).default([]),
  sourceKind: z.enum(["workbook_reference", "original"]),
  reference: z.string().default(""),
  estimatedMinutes: z.number().int().positive().default(5),
  questions: z.array(exerciseQuestionSchema).min(1),
});

export const readingQuestionSchema = z.object({
  id: z.string().min(1),
  type: z.enum(["mcq", "truefalse"]),
  prompt: z.string().min(1),
  options: z
    .array(
      z.object({
        id: z.string().min(1),
        label: z.string().min(1),
      }),
    )
    .min(2),
  answer: z.string().min(1),
  explanation: z.string().default(""),
});

export const readingDataSchema = z.object({
  title: z.string().min(1),
  subtitle: z.string().default(""),
  paragraphs: z
    .array(
      z.object({
        de: z.string().min(1),
        vi: z.string().optional(),
      }),
    )
    .min(1),
  tip: z.string().default(""),
  questions: z.array(readingQuestionSchema).default([]),
});

export const listeningDataSchema = z.object({
  title: z.string().min(1),
  subtitle: z.string().default(""),
  transcript: z.string().min(1),
  translation: z.string().default(""),
  notes: z.array(z.string()).default([]),
  mediaId: z.string().optional(),
});

export const writingDataSchema = z.object({
  type: z.enum(["sentence", "paragraph"]),
  title: z.string().min(1),
  instruction: z.string().min(1),
  requirements: z.array(z.string()).default([]),
  targetVocabulary: z.array(z.string()).default([]),
  targetGrammar: z.array(z.string()).default([]),
  wordGuidance: z.string().default(""),
  sample: z.string().default(""),
});

export const speakingDataSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("shadowing"),
    text: z.string().min(1),
    translation: z.string().default(""),
    topic: z.string().default(""),
    mediaId: z.string().optional(),
  }),
  z.object({
    kind: z.literal("exam"),
    title: z.string().min(1),
    topic: z.string().default(""),
    instructions: z.array(z.string()).default([]),
    keywords: z.array(z.string()).default([]),
    template: z
      .array(
        z.object({
          de: z.string().min(1),
          vi: z.string().min(1),
        }),
      )
      .default([]),
  }),
  z.object({
    kind: z.literal("self_check"),
    items: z.array(z.string().min(1)),
  }),
]);

export const contentDataSchemas = {
  vocabulary: vocabularyDataSchema,
  grammar: grammarDataSchema,
  exercise: exerciseDataSchema,
  reading: readingDataSchema,
  listening: listeningDataSchema,
  writing: writingDataSchema,
  speaking: speakingDataSchema,
} as const;

export function validateContentData(type: ContentType, data: unknown) {
  return contentDataSchemas[type].safeParse(data);
}

// ============================================================================
// Admin API request schemas
// ============================================================================

export const publicIdSchema = z
  .string()
  .trim()
  .min(2)
  .max(100)
  .regex(/^[a-z0-9][a-z0-9._-]*$/iu, "publicId chỉ gồm chữ, số, '.', '_', '-'");

export const createLessonSchema = z.object({
  publicId: publicIdSchema,
  number: z.number().int().positive(),
  level: z.string().trim().min(1).max(20).default("A1"),
  title: z.string().trim().min(1).max(200),
  subtitle: z.string().trim().max(500).default(""),
  objectives: z.array(z.string().trim().min(1)).default([]),
  bookReference: z.string().trim().max(200).nullable().optional(),
  available: z.boolean().default(false),
  sortOrder: z.number().int().default(0),
});

export const updateLessonSchema = createLessonSchema
  .omit({ publicId: true })
  .partial()
  .extend({
    status: contentStatusSchema.optional(),
  });

export const createContentItemSchema = z.object({
  publicId: publicIdSchema,
  type: contentTypeSchema,
  lessonPublicId: z.string().trim().min(1),
  externalKey: z.string().trim().min(1).max(200).optional(),
  sortOrder: z.number().int().default(0),
  rightsStatus: rightsStatusSchema.default("original"),
  contentVersion: z.string().trim().min(1).max(50).default("v1"),
  data: z.record(z.string(), z.unknown()),
});

export const updateContentItemSchema = z.object({
  sortOrder: z.number().int().optional(),
  rightsStatus: rightsStatusSchema.optional(),
  status: z.enum(["draft", "review"]).optional(),
  contentVersion: z.string().trim().min(1).max(50).optional(),
  data: z.record(z.string(), z.unknown()).optional(),
});
