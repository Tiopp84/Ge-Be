import { parseCsvObjects, stringifyCsv } from "../lib/csv";
import { supabaseAdmin } from "../lib/supabase";
import {
  validateContentData,
  type ContentType,
  type RightsStatus,
} from "../schemas/content";
import {
  findLessonByIdOrPublicId,
  type AdminActor,
} from "./admin-repository";

function db() {
  if (!supabaseAdmin) {
    throw new Error("Supabase admin client chưa được cấu hình.");
  }
  return supabaseAdmin;
}

const posLabels: Record<string, string> = {
  noun: "Danh từ",
  verb: "Động từ",
  phrase: "Cụm từ",
  adjective: "Tính từ",
  adverb: "Trạng từ",
  pronoun: "Đại từ",
};

function slugifyId(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/gu, "")
    .replace(/ß/gu, "ss")
    .replace(/ä/giu, "ae")
    .replace(/ö/giu, "oe")
    .replace(/ü/giu, "ue")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 48);
}

function makeDefaultPublicId(
  type: ContentType,
  lessonPublicId: string,
  row: Record<string, unknown>,
  rowNumber: number,
) {
  const prefix =
    type === "vocabulary"
      ? "voc"
      : type === "grammar"
        ? "gram"
        : type === "exercise"
          ? "ex"
          : type;
  const lessonSlug = lessonPublicId.replace(/^lektion-/u, "l");
  const titleHint = String(
    row.lemma ?? row.title ?? row.text ?? `item-${rowNumber}`,
  );
  const slug = slugifyId(titleHint) || `item-${rowNumber}`;
  return `${prefix}-${lessonSlug}-${slug}`;
}

export function buildImportTemplate(type: ContentType, format: "csv" | "json") {
  if (format === "csv" && type === "vocabulary") {
    const headers = [
      "publicId",
      "lemma",
      "pos",
      "meaningVi",
      "phonetic",
      "article",
      "gender",
      "plural",
      "exampleDe",
      "exampleVi",
      "note",
    ];
    const sampleRows = [
      [
        "",
        "der Tisch",
        "noun",
        "cái bàn",
        "/tɪʃ/",
        "der",
        "m",
        "die Tische",
        "Der Tisch ist groß.",
        "Cái bàn thì to.",
        "Danh từ giống đực",
      ],
      [
        "",
        "lernen",
        "verb",
        "học",
        "/ˈlɛʁnən/",
        "",
        "",
        "",
        "Ich lerne Deutsch.",
        "Tôi học tiếng Đức.",
        "",
      ],
    ];
    return {
      filename: `template-${type}.csv`,
      mimeType: "text/csv; charset=utf-8",
      content: stringifyCsv(headers, sampleRows),
    };
  }

  const jsonSamples: Record<ContentType, unknown[]> = {
    vocabulary: [
      {
        publicId: "voc-l2-tisch",
        lemma: "der Tisch",
        pos: "noun",
        posLabel: "Danh từ",
        meaningVi: "cái bàn",
        phonetic: "/tɪʃ/",
        article: "der",
        gender: "m",
        plural: "die Tische",
        examples: [{ de: "Der Tisch ist groß.", vi: "Cái bàn thì to." }],
        topicIds: [],
      },
    ],
    grammar: [
      {
        publicId: "gram-l2-sein",
        title: "Động từ sein (thì/là/ở)",
        subtitle: "Chia động từ bất quy tắc ở hiện tại",
        rule: ["ich bin, du bist, er/sie/es ist, wir/sie/Sie sind, ihr seid"],
        examples: [{ de: "Ich bin Student.", vi: "Tôi là sinh viên." }],
        linkedExerciseIds: [],
        linkedVocabularyIds: [],
      },
    ],
    exercise: [
      {
        publicId: "ct-l2-1",
        category: "custom",
        title: "Ôn tập động từ sein",
        description: "Chọn dạng đúng của sein.",
        topicIds: [],
        sourceKind: "original",
        reference: "Tự biên soạn",
        estimatedMinutes: 5,
        questions: [
          {
            id: "q1",
            type: "mcq",
            instruction: "Chọn đáp án đúng",
            prompt: "Ich ___ Minh.",
            options: [
              { id: "a", label: "bin" },
              { id: "b", label: "bist" },
            ],
            answer: "a",
            explanation: "Ngôi ich đi với bin.",
          },
        ],
      },
    ],
    reading: [
      {
        publicId: "reading-l2-1",
        title: "Meine Familie",
        subtitle: "Bài đọc ngắn A1",
        paragraphs: [{ de: "Das ist meine Familie.", vi: "Đây là gia đình tôi." }],
        tip: "Chú ý đại từ sở hữu mein/meine.",
        questions: [],
      },
    ],
    listening: [
      {
        publicId: "listening-l2-1",
        title: "Hội thoại ở quán cà phê",
        subtitle: "Nghe và chép chính tả",
        transcript: "Ich hätte gern einen Kaffee.",
        translation: "Tôi muốn gọi một ly cà phê.",
        notes: [],
      },
    ],
    writing: [
      {
        publicId: "writing-l2-1",
        type: "sentence",
        title: "Giới thiệu nghề nghiệp",
        instruction: "Viết 3 câu về nghề nghiệp và ngôn ngữ.",
        requirements: ["Dùng động từ sein hoặc arbeiten"],
        targetVocabulary: [],
        targetGrammar: [],
        wordGuidance: "20–40 từ",
        sample: "Ich bin Lehrer. Ich arbeite in Hanoi.",
      },
    ],
    speaking: [
      {
        publicId: "sh-l2-1",
        kind: "shadowing",
        text: "Wie geht es Ihnen?",
        translation: "Ông/bà có khỏe không?",
        topic: "Chào hỏi",
      },
    ],
  };

  return {
    filename: `template-${type}.json`,
    mimeType: "application/json; charset=utf-8",
    content: JSON.stringify(jsonSamples[type], null, 2),
  };
}

function mapCsvVocabularyRow(values: Record<string, string>) {
  const pos = (values.pos || "noun").toLowerCase();
  const data: Record<string, unknown> = {
    lemma: values.lemma ?? "",
    pos,
    posLabel: values.posLabel || posLabels[pos] || "Từ vựng",
    meaningVi: values.meaningVi ?? "",
    phonetic: values.phonetic ?? "",
    examples:
      values.exampleDe || values.exampleVi
        ? [{ de: values.exampleDe ?? "", vi: values.exampleVi ?? "" }]
        : [],
    topicIds: [],
  };
  if (values.article) data.article = values.article;
  if (values.gender) data.gender = values.gender;
  if (values.plural) data.plural = values.plural;
  if (values.note) data.note = values.note;
  return { publicId: values.publicId ?? "", data };
}

export async function createImportBatch(
  actor: AdminActor,
  input: {
    lessonPublicId: string;
    type: ContentType;
    format: "csv" | "json";
    mode: "insert" | "upsert";
    rightsStatus: RightsStatus;
    contentText: string;
  },
) {
  const client = db();
  const lessonRow = await findLessonByIdOrPublicId(input.lessonPublicId);
  if (!lessonRow) return { error: "lesson_not_found" as const };

  let parsedRows: Array<{
    rowNumber: number;
    publicId: string;
    rawData: Record<string, unknown>;
    data: Record<string, unknown>;
    parseError?: string;
  }> = [];

  if (input.format === "csv") {
    if (input.type !== "vocabulary") {
      return {
        error: "unsupported_format" as const,
        message: "Định dạng CSV hiện hỗ trợ cho Từ vựng; các loại khác vui lòng dùng JSON.",
      };
    }
    const { records } = parseCsvObjects(input.contentText);
    if (records.length === 0) {
      return { error: "empty_file" as const, message: "File CSV không có dòng dữ liệu nào." };
    }
    parsedRows = records.map((rec) => {
      const mapped = mapCsvVocabularyRow(rec.values);
      return {
        rowNumber: rec.rowNumber,
        publicId: mapped.publicId.trim(),
        rawData: rec.values,
        data: mapped.data,
      };
    });
  } else {
    let json: unknown;
    try {
      json = JSON.parse(input.contentText);
    } catch {
      return { error: "invalid_json" as const, message: "File JSON không đúng cú pháp." };
    }
    if (!Array.isArray(json) || json.length === 0) {
      return {
        error: "empty_file" as const,
        message: "JSON phải là một mảng ([...]) có ít nhất 1 phần tử.",
      };
    }
    parsedRows = json.map((item, idx) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        return {
          rowNumber: idx + 1,
          publicId: "",
          rawData: { value: item },
          data: {},
          parseError: "Mỗi phần tử phải là một object.",
        };
      }
      const { publicId, id, lessonId: _l, ...rest } = item as Record<string, unknown>;
      return {
        rowNumber: idx + 1,
        publicId: String(publicId ?? id ?? "").trim(),
        rawData: item as Record<string, unknown>,
        data: rest,
      };
    });
  }

  // Chuẩn hóa publicId & kiểm tra trùng với DB
  const candidateIds = parsedRows.map((row) =>
    row.publicId || makeDefaultPublicId(input.type, lessonRow.public_id, row.data, row.rowNumber),
  );

  const { data: existingItems } = await client
    .from("content_items")
    .select("public_id, type")
    .in("public_id", candidateIds);

  const existingSet = new Set(
    ((existingItems ?? []) as Array<{ public_id: string }>).map((i) => i.public_id),
  );
  const seenInFile = new Set<string>();

  let validCount = 0;
  let errorCount = 0;

  const rowRecords = parsedRows.map((row, idx) => {
    const publicId = candidateIds[idx];
    const errors: string[] = [];

    if (row.parseError) errors.push(row.parseError);
    if (seenInFile.has(publicId)) {
      errors.push(`Trùng mã publicId "${publicId}" ngay trong file.`);
    }
    seenInFile.add(publicId);

    const validated = validateContentData(input.type, row.data);
    if (!validated.success) {
      const flat = validated.error.flatten();
      for (const [field, msgs] of Object.entries(flat.fieldErrors)) {
        if (msgs && msgs.length > 0) {
          errors.push(`Trường "${field}": ${msgs[0]}`);
        }
      }
      for (const formErr of flat.formErrors) {
        errors.push(formErr);
      }
    }

    const exists = existingSet.has(publicId);
    if (exists && input.mode === "insert") {
      errors.push(`Mã "${publicId}" đã tồn tại (chế độ insert không cho ghi đè).`);
    }

    const action =
      errors.length > 0 ? "error" : exists ? "update" : "insert";

    if (errors.length > 0) errorCount += 1;
    else validCount += 1;

    return {
      row_number: row.rowNumber,
      external_key: publicId,
      raw_data: row.rawData,
      normalized_data: validated.success ? validated.data : null,
      errors,
      action,
    };
  });

  const batchStatus = errorCount === 0 ? "validated" : "pending";
  const summary = {
    total: rowRecords.length,
    valid: validCount,
    errors: errorCount,
    lessonPublicId: lessonRow.public_id,
    rightsStatus: input.rightsStatus,
  };

  const { data: batch, error: batchError } = await client
    .from("import_batches")
    .insert({
      lesson_id: lessonRow.id,
      content_type: input.type,
      mode: input.mode,
      status: batchStatus,
      summary,
      created_by: actor.id,
    })
    .select("*")
    .single();

  if (batchError || !batch) {
    throw new Error(`Lỗi tạo import batch: ${batchError?.message}`);
  }

  const { error: rowsError } = await client.from("import_rows").insert(
    rowRecords.map((r) => ({ ...r, batch_id: batch.id })),
  );

  if (rowsError) {
    throw new Error(`Lỗi lưu import rows: ${rowsError.message}`);
  }

  return getImportBatch(batch.id as string);
}

export async function listImportBatches(limit = 20) {
  const client = db();
  const { data, error } = await client
    .from("import_batches")
    .select("*, lessons(public_id, title)")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) throw new Error(`Lỗi tải import batches: ${error.message}`);

  return (data ?? []).map((b) => ({
    id: b.id as string,
    contentType: b.content_type as ContentType,
    mode: b.mode as string,
    status: b.status as string,
    summary: b.summary as Record<string, unknown>,
    lessonPublicId: (b.lessons as { public_id?: string } | null)?.public_id ?? null,
    committedAt: (b.committed_at as string | null) ?? null,
    createdAt: b.created_at as string,
  }));
}

export async function getImportBatch(batchId: string) {
  const client = db();
  const { data: batch, error } = await client
    .from("import_batches")
    .select("*, lessons(public_id, title)")
    .eq("id", batchId)
    .maybeSingle();

  if (error) throw new Error(`Lỗi tải batch: ${error.message}`);
  if (!batch) return null;

  const { data: rows, error: rowsError } = await client
    .from("import_rows")
    .select("*")
    .eq("batch_id", batchId)
    .order("row_number", { ascending: true });

  if (rowsError) throw new Error(`Lỗi tải import rows: ${rowsError.message}`);

  return {
    batch: {
      id: batch.id as string,
      lessonId: batch.lesson_id as string,
      lessonPublicId:
        (batch.lessons as { public_id?: string } | null)?.public_id ?? null,
      contentType: batch.content_type as ContentType,
      mode: batch.mode as "insert" | "upsert",
      status: batch.status as string,
      summary: batch.summary as Record<string, unknown>,
      committedAt: (batch.committed_at as string | null) ?? null,
      createdAt: batch.created_at as string,
    },
    rows: (rows ?? []).map((r) => ({
      id: r.id as string,
      rowNumber: r.row_number as number,
      externalKey: r.external_key as string,
      rawData: r.raw_data as Record<string, unknown>,
      normalizedData: r.normalized_data as Record<string, unknown> | null,
      errors: (r.errors as string[]) ?? [],
      action: r.action as string,
    })),
  };
}

export async function commitImportBatch(actor: AdminActor, batchId: string) {
  const client = db();
  const detail = await getImportBatch(batchId);
  if (!detail) return { error: "not_found" as const };

  const { batch, rows } = detail;
  if (batch.status === "committed" || batch.status === "cancelled") {
    return { error: "already_finalized" as const, status: batch.status };
  }

  const hasErrors = rows.some((r) => r.errors.length > 0 || !r.normalizedData);
  if (hasErrors) {
    return { error: "has_errors" as const };
  }

  const rightsStatus =
    ((batch.summary?.rightsStatus as RightsStatus | undefined) ?? "original");

  const payload = rows.map((r, idx) => ({
    public_id: r.externalKey,
    type: batch.contentType,
    lesson_id: batch.lessonId,
    external_key: r.externalKey,
    sort_order: idx + 1,
    data: r.normalizedData!,
    status: "draft" as const,
    rights_status: rightsStatus,
    schema_version: 1,
    content_version: "v1",
    created_by: actor.id,
    updated_by: actor.id,
  }));

  const { error: upsertError } = await client
    .from("content_items")
    .upsert(payload, { onConflict: "public_id" });

  if (upsertError) {
    throw new Error(`Lỗi commit import: ${upsertError.message}`);
  }

  const now = new Date().toISOString();
  await client
    .from("import_batches")
    .update({ status: "committed", committed_at: now })
    .eq("id", batchId);

  await client.from("audit_logs").insert({
    actor_id: actor.id,
    actor_email: actor.email,
    action: "import.commit",
    entity_type: "import_batch",
    entity_id: batchId,
    details: {
      type: batch.contentType,
      count: payload.length,
      lessonPublicId: batch.lessonPublicId,
    },
  });

  return { committed: payload.length };
}

export async function cancelImportBatch(actor: AdminActor, batchId: string) {
  const client = db();
  const detail = await getImportBatch(batchId);
  if (!detail) return null;

  await client
    .from("import_batches")
    .update({ status: "cancelled" })
    .eq("id", batchId);

  await client.from("audit_logs").insert({
    actor_id: actor.id,
    actor_email: actor.email,
    action: "import.cancel",
    entity_type: "import_batch",
    entity_id: batchId,
  });

  return { ok: true };
}
