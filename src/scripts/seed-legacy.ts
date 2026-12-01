import {
  exercises,
  grammarTopics,
  lesson,
  lessonList,
  listeningItem,
  readingPassage,
  shadowingItems,
  speakingExamPrompts,
  speakingSelfCheck,
  vocabulary,
  writingPrompts,
} from "../dev/legacy-content";
import { supabaseAdmin } from "../lib/supabase";
import { validateContentData, type ContentType } from "../schemas/content";

interface SeedItem {
  public_id: string;
  type: ContentType;
  lesson_id: string;
  external_key: string;
  sort_order: number;
  data: Record<string, unknown>;
  status: "published";
  rights_status: "original";
  schema_version: number;
  content_version: string;
  published_at: string;
}

async function main() {
  if (!supabaseAdmin) {
    console.error(
      "Thiếu SUPABASE_URL hoặc SUPABASE_SERVICE_ROLE_KEY trong be/.env.",
    );
    process.exit(1);
  }

  const now = new Date().toISOString();

  // 1. Upsert volume A1.1
  const { data: volume, error: volumeError } = await supabaseAdmin
    .from("volumes")
    .upsert(
      {
        public_id: "a1-1",
        title: "Menschen A1.1",
        level: "A1",
        sort_order: 1,
        status: "published",
      },
      { onConflict: "public_id" },
    )
    .select("id, public_id")
    .single();

  if (volumeError || !volume) {
    console.error("Không upsert được volume:", volumeError?.message);
    process.exit(1);
  }

  // 2. Upsert lessons (lektion-1..4)
  const lessonRows = lessonList.map((item, index) => {
    const isCurrent = item.id === lesson.id;
    const available = "available" in item ? item.available !== false : true;
    const bookRef =
      "bookReference" in item && typeof item.bookReference === "string"
        ? item.bookReference
        : null;

    return {
      public_id: item.id,
      volume_id: volume.id,
      number: item.number,
      level: item.level,
      title: item.title,
      subtitle: item.subtitle,
      objectives: isCurrent ? lesson.objectives : [],
      book_reference: bookRef,
      available,
      status: "published" as const,
      sort_order: index + 1,
      published_at: now,
    };
  });

  const { data: lessonsData, error: lessonsError } = await supabaseAdmin
    .from("lessons")
    .upsert(lessonRows, { onConflict: "public_id" })
    .select("id, public_id");

  if (lessonsError || !lessonsData) {
    console.error("Không upsert được lessons:", lessonsError?.message);
    process.exit(1);
  }

  const lessonUuidByPublicId = new Map<string, string>(
    lessonsData.map((row) => [row.public_id, row.id]),
  );

  const l1Uuid = lessonUuidByPublicId.get(lesson.id);
  if (!l1Uuid) {
    console.error(`Không tìm thấy UUID cho ${lesson.id}`);
    process.exit(1);
  }

  // 3. Chuẩn bị toàn bộ content_items từ legacy-content.ts
  const items: SeedItem[] = [];

  const pushItem = (
    publicId: string,
    type: ContentType,
    sortOrder: number,
    rawData: Record<string, unknown>,
  ) => {
    const check = validateContentData(type, rawData);
    if (!check.success) {
      console.error(
        `Dữ liệu seed không hợp lệ [${type}:${publicId}]:`,
        check.error.flatten(),
      );
      process.exit(1);
    }
    items.push({
      public_id: publicId,
      type,
      lesson_id: l1Uuid,
      external_key: publicId,
      sort_order: sortOrder,
      data: check.data as Record<string, unknown>,
      status: "published",
      rights_status: "original",
      schema_version: 1,
      content_version: "migrated-1",
      published_at: now,
    });
  };

  vocabulary.forEach((v, idx) => {
    const { id: _id, lessonId: _lessonId, ...rest } = v;
    pushItem(v.id, "vocabulary", idx + 1, rest);
  });

  grammarTopics.forEach((g, idx) => {
    const { id: _id, lessonId: _lessonId, ...rest } = g;
    pushItem(g.id, "grammar", idx + 1, rest);
  });

  exercises.forEach((ex, idx) => {
    const { id: _id, lessonId: _lessonId, ...rest } = ex;
    pushItem(ex.id, "exercise", idx + 1, rest);
  });

  {
    const { id: _id, lessonId: _lessonId, ...rest } = readingPassage;
    pushItem(readingPassage.id, "reading", 1, rest);
  }

  {
    const { id: _id, lessonId: _lessonId, ...rest } = listeningItem;
    pushItem(listeningItem.id, "listening", 1, rest);
  }

  writingPrompts.forEach((w, idx) => {
    const { id: _id, lessonId: _lessonId, ...rest } = w;
    pushItem(w.id, "writing", idx + 1, rest);
  });

  shadowingItems.forEach((s, idx) => {
    const { id: _id, ...rest } = s;
    pushItem(s.id, "speaking", idx + 1, { kind: "shadowing", ...rest });
  });

  speakingExamPrompts.forEach((sp, idx) => {
    const { id: _id, ...rest } = sp;
    pushItem(sp.id, "speaking", 100 + idx + 1, { kind: "exam", ...rest });
  });

  pushItem("speaking-self-check-1", "speaking", 200, {
    kind: "self_check",
    items: speakingSelfCheck,
  });

  const { data: upsertedItems, error: itemsError } = await supabaseAdmin
    .from("content_items")
    .upsert(items, { onConflict: "public_id" })
    .select("id, public_id, type");

  if (itemsError || !upsertedItems) {
    console.error("Không upsert được content_items:", itemsError?.message);
    process.exit(1);
  }

  // 4. Ghi audit log
  await supabaseAdmin.from("audit_logs").insert({
    actor_email: "seed-script",
    action: "seed_legacy",
    entity_type: "lesson",
    entity_id: lesson.id,
    details: {
      lessons: lessonRows.length,
      contentItems: upsertedItems.length,
    },
  });

  const countsByType = upsertedItems.reduce<Record<string, number>>((acc, row) => {
    acc[row.type] = (acc[row.type] ?? 0) + 1;
    return acc;
  }, {});

  console.log("Seed thành công:");
  console.log(" - Volumes: 1");
  console.log(" - Lessons:", lessonsData.length);
  console.log(" - Content items:", upsertedItems.length, countsByType);
}

main().catch((err) => {
  console.error("Seed thất bại:", err);
  process.exit(1);
});
