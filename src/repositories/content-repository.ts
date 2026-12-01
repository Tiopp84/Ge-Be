import type {
  Exercise,
  GrammarTopic,
  ListeningItem,
  ReadingPassage,
  ShadowingItem,
  SpeakingExamPrompt,
  VocabularyItem,
  WritingPrompt,
} from "../dev/legacy-content";
import { supabaseAdmin } from "../lib/supabase";
import type { ContentType } from "../schemas/content";

export interface LessonRow {
  id: string;
  public_id: string;
  number: number;
  level: string;
  title: string;
  subtitle: string;
  objectives: string[];
  book_reference: string | null;
  available: boolean;
  status: string;
  sort_order: number;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ContentItemRow {
  id: string;
  public_id: string;
  type: ContentType;
  lesson_id: string;
  external_key: string;
  sort_order: number;
  data: Record<string, unknown>;
  status: string;
  rights_status: string;
  publishable: boolean;
  schema_version: number;
  content_version: string;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface LessonCounts {
  vocabulary: number;
  grammar: number;
  exercises: number;
  workbook: number;
  custom: number;
  writingPrompts: number;
  shadowing: number;
  exams: number;
}

export interface LessonSummary {
  id: string;
  number: number;
  level: string;
  title: string;
  subtitle: string;
  available: boolean;
  bookReference: string | null;
  counts: LessonCounts;
}

function db() {
  if (!supabaseAdmin) {
    throw new Error("Supabase admin client chưa được cấu hình.");
  }
  return supabaseAdmin;
}

function emptyCounts(): LessonCounts {
  return {
    vocabulary: 0,
    grammar: 0,
    exercises: 0,
    workbook: 0,
    custom: 0,
    writingPrompts: 0,
    shadowing: 0,
    exams: 0,
  };
}

function toLessonSummary(row: LessonRow, counts: LessonCounts): LessonSummary {
  return {
    id: row.public_id,
    number: row.number,
    level: row.level,
    title: row.title,
    subtitle: row.subtitle,
    available: row.available,
    bookReference: row.book_reference,
    counts,
  };
}

function accumulateCounts(counts: LessonCounts, item: Pick<ContentItemRow, "type" | "data">) {
  switch (item.type) {
    case "vocabulary":
      counts.vocabulary += 1;
      break;
    case "grammar":
      counts.grammar += 1;
      break;
    case "exercise": {
      counts.exercises += 1;
      const category = item.data.category;
      if (category === "workbook") counts.workbook += 1;
      else if (category === "custom") counts.custom += 1;
      break;
    }
    case "writing":
      counts.writingPrompts += 1;
      break;
    case "speaking": {
      const kind = item.data.kind;
      if (kind === "shadowing") counts.shadowing += 1;
      else if (kind === "exam") counts.exams += 1;
      break;
    }
    default:
      break;
  }
}

export async function getPublishedCatalog(): Promise<LessonSummary[]> {
  const client = db();

  const { data: lessons, error: lessonsError } = await client
    .from("lessons")
    .select("*")
    .eq("status", "published")
    .order("sort_order", { ascending: true })
    .order("number", { ascending: true });

  if (lessonsError) {
    throw new Error(`Lỗi truy vấn lessons: ${lessonsError.message}`);
  }

  const lessonRows = (lessons ?? []) as LessonRow[];
  if (lessonRows.length === 0) return [];

  const lessonIds = lessonRows.map((l) => l.id);

  const { data: items, error: itemsError } = await client
    .from("content_items")
    .select("lesson_id, type, data")
    .in("lesson_id", lessonIds)
    .eq("status", "published")
    .eq("publishable", true);

  if (itemsError) {
    throw new Error(`Lỗi truy vấn content_items: ${itemsError.message}`);
  }

  const countsByLessonUuid = new Map<string, LessonCounts>();
  for (const row of lessonRows) {
    countsByLessonUuid.set(row.id, emptyCounts());
  }

  for (const item of (items ?? []) as Array<
    Pick<ContentItemRow, "lesson_id" | "type" | "data">
  >) {
    const counts = countsByLessonUuid.get(item.lesson_id);
    if (counts) accumulateCounts(counts, item);
  }

  return lessonRows.map((row) =>
    toLessonSummary(row, countsByLessonUuid.get(row.id) ?? emptyCounts()),
  );
}

function mapBundleItems(lessonPublicId: string, rows: ContentItemRow[]) {
  const vocabulary: VocabularyItem[] = [];
  const grammarTopics: GrammarTopic[] = [];
  const exercises: Exercise[] = [];
  let reading: ReadingPassage | null = null;
  let listening: ListeningItem | null = null;
  const writingPrompts: WritingPrompt[] = [];
  const shadowing: ShadowingItem[] = [];
  const examPrompts: SpeakingExamPrompt[] = [];
  let selfCheck: string[] = [];

  for (const row of rows) {
    const data = row.data;
    switch (row.type) {
      case "vocabulary":
        vocabulary.push({
          ...(data as Omit<VocabularyItem, "id" | "lessonId">),
          id: row.public_id,
          lessonId: lessonPublicId,
        });
        break;
      case "grammar":
        grammarTopics.push({
          ...(data as Omit<GrammarTopic, "id" | "lessonId">),
          id: row.public_id,
          lessonId: lessonPublicId,
        });
        break;
      case "exercise":
        exercises.push({
          ...(data as Omit<Exercise, "id" | "lessonId">),
          id: row.public_id,
          lessonId: lessonPublicId,
        });
        break;
      case "reading":
        if (!reading) {
          reading = {
            ...(data as Omit<ReadingPassage, "id" | "lessonId">),
            id: row.public_id,
            lessonId: lessonPublicId,
          };
        }
        break;
      case "listening":
        if (!listening) {
          listening = {
            ...(data as Omit<ListeningItem, "id" | "lessonId">),
            id: row.public_id,
            lessonId: lessonPublicId,
          };
        }
        break;
      case "writing":
        writingPrompts.push({
          ...(data as Omit<WritingPrompt, "id" | "lessonId">),
          id: row.public_id,
          lessonId: lessonPublicId,
        });
        break;
      case "speaking": {
        const kind = data.kind;
        if (kind === "shadowing") {
          shadowing.push({
            id: row.public_id,
            text: String(data.text ?? ""),
            translation: String(data.translation ?? ""),
            topic: String(data.topic ?? ""),
          });
        } else if (kind === "exam") {
          examPrompts.push({
            id: row.public_id,
            title: String(data.title ?? ""),
            topic: String(data.topic ?? ""),
            instructions: Array.isArray(data.instructions)
              ? (data.instructions as string[])
              : [],
            keywords: Array.isArray(data.keywords) ? (data.keywords as string[]) : [],
            template: Array.isArray(data.template)
              ? (data.template as { de: string; vi: string }[])
              : [],
          });
        } else if (kind === "self_check" && Array.isArray(data.items)) {
          selfCheck = data.items as string[];
        }
        break;
      }
    }
  }

  return {
    vocabulary,
    grammarTopics,
    exercises,
    reading,
    listening,
    writingPrompts,
    speaking: {
      shadowing,
      examPrompts,
      selfCheck,
    },
  };
}

export async function getPublishedLessonBundle(lessonKey: string) {
  const client = db();

  const { data: lessons, error: lessonsError } = await client
    .from("lessons")
    .select("*")
    .eq("status", "published")
    .eq("available", true);

  if (lessonsError) {
    throw new Error(`Lỗi truy vấn lesson: ${lessonsError.message}`);
  }

  const lessonRow = ((lessons ?? []) as LessonRow[]).find(
    (item) => item.public_id === lessonKey || String(item.number) === lessonKey,
  );

  if (!lessonRow) return null;

  const { data: items, error: itemsError } = await client
    .from("content_items")
    .select("*")
    .eq("lesson_id", lessonRow.id)
    .eq("status", "published")
    .eq("publishable", true)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });

  if (itemsError) {
    throw new Error(`Lỗi truy vấn nội dung bài học: ${itemsError.message}`);
  }

  const rows = (items ?? []) as ContentItemRow[];
  const counts = emptyCounts();
  for (const row of rows) accumulateCounts(counts, row);

  const mapped = mapBundleItems(lessonRow.public_id, rows);

  return {
    lesson: toLessonSummary(lessonRow, counts),
    objectives: Array.isArray(lessonRow.objectives) ? lessonRow.objectives : [],
    ...mapped,
  };
}

export async function getPublishedExercise(exercisePublicId: string) {
  const client = db();

  const { data: item, error: itemError } = await client
    .from("content_items")
    .select("*")
    .eq("public_id", exercisePublicId)
    .eq("type", "exercise")
    .eq("status", "published")
    .eq("publishable", true)
    .maybeSingle();

  if (itemError) {
    throw new Error(`Lỗi truy vấn bài tập: ${itemError.message}`);
  }

  if (!item) return null;
  const exerciseRow = item as ContentItemRow;

  const { data: lessonRow, error: lessonError } = await client
    .from("lessons")
    .select("*")
    .eq("id", exerciseRow.lesson_id)
    .eq("status", "published")
    .maybeSingle();

  if (lessonError) {
    throw new Error(`Lỗi truy vấn bài học của bài tập: ${lessonError.message}`);
  }

  if (!lessonRow) return null;
  const typedLesson = lessonRow as LessonRow;

  const { data: relatedRows, error: relatedError } = await client
    .from("content_items")
    .select("*")
    .eq("lesson_id", typedLesson.id)
    .eq("status", "published")
    .eq("publishable", true)
    .in("type", ["vocabulary", "grammar", "exercise", "writing", "speaking"])
    .order("sort_order", { ascending: true });

  if (relatedError) {
    throw new Error(`Lỗi truy vấn dữ liệu liên quan: ${relatedError.message}`);
  }

  const allRelated = (relatedRows ?? []) as ContentItemRow[];
  const counts = emptyCounts();
  for (const row of allRelated) accumulateCounts(counts, row);

  const mapped = mapBundleItems(typedLesson.public_id, allRelated);

  return {
    exercise: {
      ...(exerciseRow.data as Omit<Exercise, "id" | "lessonId">),
      id: exerciseRow.public_id,
      lessonId: typedLesson.public_id,
    } satisfies Exercise,
    lesson: toLessonSummary(typedLesson, counts),
    grammarTopics: mapped.grammarTopics,
    vocabulary: mapped.vocabulary,
  };
}

export async function getPublishedWritingPrompt(promptPublicId: string): Promise<WritingPrompt | null> {
  const client = db();

  const { data: item, error } = await client
    .from("content_items")
    .select("*, lessons!inner(public_id, status)")
    .eq("public_id", promptPublicId)
    .eq("type", "writing")
    .eq("status", "published")
    .eq("publishable", true)
    .eq("lessons.status", "published")
    .maybeSingle();

  if (error) {
    throw new Error(`Lỗi truy vấn đề viết: ${error.message}`);
  }

  if (!item) return null;
  const typed = item as ContentItemRow & { lessons: { public_id: string } };

  return {
    ...(typed.data as Omit<WritingPrompt, "id" | "lessonId">),
    id: typed.public_id,
    lessonId: typed.lessons.public_id,
  };
}
