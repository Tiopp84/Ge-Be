import { supabaseAdmin } from "../lib/supabase";
import {
  validateContentData,
  type ContentStatus,
  type ContentType,
  type RightsStatus,
} from "../schemas/content";
import type { ContentItemRow, LessonRow } from "./content-repository";

function db() {
  if (!supabaseAdmin) {
    throw new Error("Supabase admin client chưa được cấu hình.");
  }
  return supabaseAdmin;
}

export interface AdminActor {
  id: string;
  email: string | null;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

async function writeAuditLog(
  actor: AdminActor,
  action: string,
  entityType: string,
  entityId: string,
  details: Record<string, unknown> = {},
) {
  const client = db();
  await client.from("audit_logs").insert({
    actor_id: actor.id,
    actor_email: actor.email,
    action,
    entity_type: entityType,
    entity_id: entityId,
    details,
  });
}

function serializeLesson(row: LessonRow, itemCount = 0) {
  return {
    id: row.id,
    publicId: row.public_id,
    number: row.number,
    level: row.level,
    title: row.title,
    subtitle: row.subtitle,
    objectives: Array.isArray(row.objectives) ? row.objectives : [],
    bookReference: row.book_reference,
    available: row.available,
    status: row.status,
    sortOrder: row.sort_order,
    publishedAt: row.published_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    itemCount,
  };
}

function serializeContentItem(
  row: ContentItemRow & { lessons?: { public_id: string; title: string } | null },
) {
  return {
    id: row.id,
    publicId: row.public_id,
    type: row.type,
    lessonId: row.lesson_id,
    lessonPublicId: row.lessons?.public_id ?? null,
    lessonTitle: row.lessons?.title ?? null,
    externalKey: row.external_key,
    sortOrder: row.sort_order,
    data: row.data,
    status: row.status,
    rightsStatus: row.rights_status,
    publishable: row.publishable,
    schemaVersion: row.schema_version,
    contentVersion: row.content_version,
    publishedAt: row.published_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listAdminLessons() {
  const client = db();

  const { data: lessons, error } = await client
    .from("lessons")
    .select("*")
    .order("sort_order", { ascending: true })
    .order("number", { ascending: true });

  if (error) throw new Error(`Lỗi tải lessons: ${error.message}`);

  const { data: countsData } = await client
    .from("content_items")
    .select("lesson_id");

  const countMap = new Map<string, number>();
  for (const row of (countsData ?? []) as Array<{ lesson_id: string }>) {
    countMap.set(row.lesson_id, (countMap.get(row.lesson_id) ?? 0) + 1);
  }

  return ((lessons ?? []) as LessonRow[]).map((row) =>
    serializeLesson(row, countMap.get(row.id) ?? 0),
  );
}

export async function findLessonByIdOrPublicId(idOrPublicId: string) {
  const client = db();
  const column = UUID_REGEX.test(idOrPublicId) ? "id" : "public_id";
  const { data, error } = await client
    .from("lessons")
    .select("*")
    .eq(column, idOrPublicId)
    .maybeSingle();

  if (error) throw new Error(`Lỗi tìm lesson: ${error.message}`);
  return (data as LessonRow | null) ?? null;
}

export async function createAdminLesson(
  actor: AdminActor,
  input: {
    publicId: string;
    number: number;
    level: string;
    title: string;
    subtitle: string;
    objectives: string[];
    bookReference?: string | null;
    available: boolean;
    sortOrder: number;
  },
) {
  const client = db();

  const { data, error } = await client
    .from("lessons")
    .insert({
      public_id: input.publicId,
      number: input.number,
      level: input.level,
      title: input.title,
      subtitle: input.subtitle,
      objectives: input.objectives,
      book_reference: input.bookReference ?? null,
      available: input.available,
      status: "draft",
      sort_order: input.sortOrder,
    })
    .select("*")
    .single();

  if (error) {
    if (error.code === "23505") {
      return { conflict: "publicId hoặc (level, number) đã tồn tại." as const };
    }
    throw new Error(`Lỗi tạo lesson: ${error.message}`);
  }

  const created = data as LessonRow;
  await writeAuditLog(actor, "lesson.create", "lesson", created.public_id, {
    title: created.title,
  });

  return { lesson: serializeLesson(created, 0) };
}

export async function updateAdminLesson(
  actor: AdminActor,
  idOrPublicId: string,
  patch: Partial<{
    number: number;
    level: string;
    title: string;
    subtitle: string;
    objectives: string[];
    bookReference: string | null;
    available: boolean;
    sortOrder: number;
    status: ContentStatus;
  }>,
) {
  const client = db();
  const existing = await findLessonByIdOrPublicId(idOrPublicId);
  if (!existing) return null;

  const updates: Record<string, unknown> = {};
  if (patch.number !== undefined) updates.number = patch.number;
  if (patch.level !== undefined) updates.level = patch.level;
  if (patch.title !== undefined) updates.title = patch.title;
  if (patch.subtitle !== undefined) updates.subtitle = patch.subtitle;
  if (patch.objectives !== undefined) updates.objectives = patch.objectives;
  if (patch.bookReference !== undefined) updates.book_reference = patch.bookReference;
  if (patch.available !== undefined) updates.available = patch.available;
  if (patch.sortOrder !== undefined) updates.sort_order = patch.sortOrder;
  if (patch.status !== undefined) updates.status = patch.status;

  const { data, error } = await client
    .from("lessons")
    .update(updates)
    .eq("id", existing.id)
    .select("*")
    .single();

  if (error) throw new Error(`Lỗi cập nhật lesson: ${error.message}`);

  const updated = data as LessonRow;
  await writeAuditLog(actor, "lesson.update", "lesson", updated.public_id, {
    fields: Object.keys(updates),
  });

  return serializeLesson(updated);
}

export async function publishAdminLesson(actor: AdminActor, idOrPublicId: string) {
  const client = db();
  const existing = await findLessonByIdOrPublicId(idOrPublicId);
  if (!existing) return null;

  const { data, error } = await client
    .from("lessons")
    .update({
      status: "published",
      available: true,
      published_at: new Date().toISOString(),
    })
    .eq("id", existing.id)
    .select("*")
    .single();

  if (error) throw new Error(`Lỗi publish lesson: ${error.message}`);

  const updated = data as LessonRow;
  await writeAuditLog(actor, "lesson.publish", "lesson", updated.public_id, {
    title: updated.title,
  });

  return serializeLesson(updated);
}

export async function listAdminContent(filters: {
  lessonId?: string;
  type?: ContentType;
  status?: ContentStatus;
  q?: string;
  limit: number;
  offset: number;
}) {
  const client = db();

  let lessonUuid: string | null = null;
  if (filters.lessonId) {
    const lessonRow = await findLessonByIdOrPublicId(filters.lessonId);
    if (!lessonRow) return { items: [], total: 0 };
    lessonUuid = lessonRow.id;
  }

  let query = client
    .from("content_items")
    .select("*, lessons(public_id, title)", { count: "exact" })
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: false })
    .range(filters.offset, filters.offset + filters.limit - 1);

  if (lessonUuid) query = query.eq("lesson_id", lessonUuid);
  if (filters.type) query = query.eq("type", filters.type);
  if (filters.status) query = query.eq("status", filters.status);
  if (filters.q) {
    query = query.or(
      `public_id.ilike.%${filters.q}%,external_key.ilike.%${filters.q}%`,
    );
  }

  const { data, error, count } = await query;
  if (error) throw new Error(`Lỗi tải danh sách content: ${error.message}`);

  const rows = (data ?? []) as Array<
    ContentItemRow & { lessons?: { public_id: string; title: string } | null }
  >;

  return {
    items: rows.map(serializeContentItem),
    total: count ?? rows.length,
  };
}

export async function findContentItemByIdOrPublicId(idOrPublicId: string) {
  const client = db();
  const column = UUID_REGEX.test(idOrPublicId) ? "id" : "public_id";
  const { data, error } = await client
    .from("content_items")
    .select("*, lessons(public_id, title)")
    .eq(column, idOrPublicId)
    .maybeSingle();

  if (error) throw new Error(`Lỗi tìm content item: ${error.message}`);
  return (
    (data as
      | (ContentItemRow & { lessons?: { public_id: string; title: string } | null })
      | null) ?? null
  );
}

export async function createAdminContentItem(
  actor: AdminActor,
  input: {
    publicId: string;
    type: ContentType;
    lessonPublicId: string;
    externalKey?: string;
    sortOrder: number;
    rightsStatus: RightsStatus;
    contentVersion: string;
    data: Record<string, unknown>;
  },
) {
  const client = db();
  const lessonRow = await findLessonByIdOrPublicId(input.lessonPublicId);
  if (!lessonRow) {
    return { error: "lesson_not_found" as const };
  }

  const parsed = validateContentData(input.type, input.data);
  if (!parsed.success) {
    return { error: "invalid_data" as const, details: parsed.error.flatten() };
  }

  const { data, error } = await client
    .from("content_items")
    .insert({
      public_id: input.publicId,
      type: input.type,
      lesson_id: lessonRow.id,
      external_key: input.externalKey ?? input.publicId,
      sort_order: input.sortOrder,
      data: parsed.data as Record<string, unknown>,
      status: "draft",
      rights_status: input.rightsStatus,
      schema_version: 1,
      content_version: input.contentVersion,
      created_by: actor.id,
      updated_by: actor.id,
    })
    .select("*, lessons(public_id, title)")
    .single();

  if (error) {
    if (error.code === "23505") {
      return { error: "conflict" as const };
    }
    throw new Error(`Lỗi tạo content item: ${error.message}`);
  }

  const created = data as ContentItemRow & {
    lessons?: { public_id: string; title: string } | null;
  };

  await writeAuditLog(actor, "content.create", "content_item", created.public_id, {
    type: created.type,
    lessonPublicId: lessonRow.public_id,
  });

  return { item: serializeContentItem(created) };
}

export async function updateAdminContentItem(
  actor: AdminActor,
  idOrPublicId: string,
  patch: {
    sortOrder?: number;
    rightsStatus?: RightsStatus;
    status?: "draft" | "review";
    contentVersion?: string;
    data?: Record<string, unknown>;
  },
) {
  const client = db();
  const existing = await findContentItemByIdOrPublicId(idOrPublicId);
  if (!existing) return { error: "not_found" as const };

  const updates: Record<string, unknown> = {
    updated_by: actor.id,
  };

  if (patch.sortOrder !== undefined) updates.sort_order = patch.sortOrder;
  if (patch.rightsStatus !== undefined) updates.rights_status = patch.rightsStatus;
  if (patch.status !== undefined) updates.status = patch.status;
  if (patch.contentVersion !== undefined) {
    updates.content_version = patch.contentVersion;
  }

  if (patch.data !== undefined) {
    const parsed = validateContentData(existing.type, patch.data);
    if (!parsed.success) {
      return { error: "invalid_data" as const, details: parsed.error.flatten() };
    }
    updates.data = parsed.data as Record<string, unknown>;
  }

  const { data, error } = await client
    .from("content_items")
    .update(updates)
    .eq("id", existing.id)
    .select("*, lessons(public_id, title)")
    .single();

  if (error) throw new Error(`Lỗi cập nhật content item: ${error.message}`);

  const updated = data as ContentItemRow & {
    lessons?: { public_id: string; title: string } | null;
  };

  await writeAuditLog(actor, "content.update", "content_item", updated.public_id, {
    fields: Object.keys(updates),
  });

  return { item: serializeContentItem(updated) };
}

export async function publishAdminContentItem(
  actor: AdminActor,
  idOrPublicId: string,
) {
  const client = db();
  const existing = await findContentItemByIdOrPublicId(idOrPublicId);
  if (!existing) return { error: "not_found" as const };

  if (
    existing.rights_status !== "original" &&
    existing.rights_status !== "licensed"
  ) {
    return { error: "rights_not_publishable" as const };
  }

  const parsed = validateContentData(existing.type, existing.data);
  if (!parsed.success) {
    return { error: "invalid_data" as const, details: parsed.error.flatten() };
  }

  const now = new Date().toISOString();

  const { data, error } = await client
    .from("content_items")
    .update({
      status: "published",
      reviewed_by: actor.id,
      updated_by: actor.id,
      published_at: now,
    })
    .eq("id", existing.id)
    .select("*, lessons(public_id, title)")
    .single();

  if (error) throw new Error(`Lỗi publish content item: ${error.message}`);

  const updated = data as ContentItemRow & {
    lessons?: { public_id: string; title: string } | null;
  };

  await client.from("content_versions").insert({
    content_item_id: updated.id,
    content_version: updated.content_version,
    data: updated.data,
    status: updated.status,
    rights_status: updated.rights_status,
    published_by: actor.id,
  });

  await writeAuditLog(actor, "content.publish", "content_item", updated.public_id, {
    contentVersion: updated.content_version,
    rightsStatus: updated.rights_status,
  });

  return { item: serializeContentItem(updated) };
}

export async function archiveAdminContentItem(
  actor: AdminActor,
  idOrPublicId: string,
) {
  const client = db();
  const existing = await findContentItemByIdOrPublicId(idOrPublicId);
  if (!existing) return null;

  const { data, error } = await client
    .from("content_items")
    .update({
      status: "archived",
      updated_by: actor.id,
    })
    .eq("id", existing.id)
    .select("*, lessons(public_id, title)")
    .single();

  if (error) throw new Error(`Lỗi archive content item: ${error.message}`);

  const updated = data as ContentItemRow & {
    lessons?: { public_id: string; title: string } | null;
  };

  await writeAuditLog(actor, "content.archive", "content_item", updated.public_id);

  return serializeContentItem(updated);
}

export async function listAuditLogs(limit: number, offset: number) {
  const client = db();
  const { data, error, count } = await client
    .from("audit_logs")
    .select("*", { count: "exact" })
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);

  if (error) throw new Error(`Lỗi tải audit logs: ${error.message}`);

  return {
    logs: (data ?? []).map((row) => ({
      id: row.id as string,
      actorId: (row.actor_id as string | null) ?? null,
      actorEmail: (row.actor_email as string | null) ?? null,
      action: row.action as string,
      entityType: row.entity_type as string,
      entityId: row.entity_id as string,
      details: (row.details as Record<string, unknown>) ?? {},
      createdAt: row.created_at as string,
    })),
    total: count ?? 0,
  };
}
