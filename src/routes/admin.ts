import type { User } from "@supabase/supabase-js";
import { Router, type Response } from "express";
import { z } from "zod";
import { requireAdmin, requireAuth } from "../middleware/auth";
import { adminImportRouter } from "./admin-import";
import {
  archiveAdminContentItem,
  createAdminContentItem,
  createAdminLesson,
  listAdminContent,
  listAdminLessons,
  listAuditLogs,
  publishAdminContentItem,
  publishAdminLesson,
  updateAdminContentItem,
  updateAdminLesson,
  type AdminActor,
} from "../repositories/admin-repository";
import {
  contentStatusSchema,
  contentTypeSchema,
  createContentItemSchema,
  createLessonSchema,
  updateContentItemSchema,
  updateLessonSchema,
} from "../schemas/content";

export const adminRouter = Router();

adminRouter.use(requireAuth, requireAdmin);
adminRouter.use("/imports", adminImportRouter);

function getActor(response: Response): AdminActor {
  const user = response.locals.authUser as User;
  return { id: user.id, email: user.email ?? null };
}

// ============================================================================
// Lessons
// ============================================================================

adminRouter.get("/lessons", async (_request, response, next) => {
  try {
    const lessons = await listAdminLessons();
    response.json({ lessons });
  } catch (error) {
    next(error);
  }
});

adminRouter.post("/lessons", async (request, response, next) => {
  try {
    const input = createLessonSchema.parse(request.body);
    const result = await createAdminLesson(getActor(response), input);

    if ("conflict" in result) {
      response.status(409).json({
        error: { code: "lesson_conflict", message: result.conflict },
      });
      return;
    }

    response.status(201).json(result);
  } catch (error) {
    next(error);
  }
});

adminRouter.patch("/lessons/:id", async (request, response, next) => {
  try {
    const patch = updateLessonSchema.parse(request.body);
    const updated = await updateAdminLesson(
      getActor(response),
      request.params.id,
      patch,
    );

    if (!updated) {
      response.status(404).json({
        error: { code: "lesson_not_found", message: "Không tìm thấy bài học." },
      });
      return;
    }

    response.json({ lesson: updated });
  } catch (error) {
    next(error);
  }
});

adminRouter.post("/lessons/:id/publish", async (request, response, next) => {
  try {
    const published = await publishAdminLesson(
      getActor(response),
      request.params.id,
    );

    if (!published) {
      response.status(404).json({
        error: { code: "lesson_not_found", message: "Không tìm thấy bài học." },
      });
      return;
    }

    response.json({ lesson: published });
  } catch (error) {
    next(error);
  }
});

// ============================================================================
// Content items
// ============================================================================

const listContentQuerySchema = z.object({
  lessonId: z.string().trim().optional(),
  type: contentTypeSchema.optional(),
  status: contentStatusSchema.optional(),
  q: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

adminRouter.get("/content", async (request, response, next) => {
  try {
    const query = listContentQuerySchema.parse(request.query);
    const result = await listAdminContent(query);
    response.json(result);
  } catch (error) {
    next(error);
  }
});

adminRouter.post("/content", async (request, response, next) => {
  try {
    const input = createContentItemSchema.parse(request.body);
    const result = await createAdminContentItem(getActor(response), input);

    if ("error" in result) {
      if (result.error === "lesson_not_found") {
        response.status(404).json({
          error: { code: "lesson_not_found", message: "Không tìm thấy bài học." },
        });
        return;
      }
      if (result.error === "invalid_data") {
        response.status(400).json({
          error: {
            code: "validation_error",
            message: "Dữ liệu nội dung không đúng schema.",
            details: result.details,
          },
        });
        return;
      }
      response.status(409).json({
        error: {
          code: "content_conflict",
          message: "publicId hoặc externalKey đã tồn tại.",
        },
      });
      return;
    }

    response.status(201).json(result);
  } catch (error) {
    next(error);
  }
});

adminRouter.patch("/content/:id", async (request, response, next) => {
  try {
    const patch = updateContentItemSchema.parse(request.body);
    const result = await updateAdminContentItem(
      getActor(response),
      request.params.id,
      patch,
    );

    if ("error" in result) {
      if (result.error === "not_found") {
        response.status(404).json({
          error: { code: "content_not_found", message: "Không tìm thấy nội dung." },
        });
        return;
      }
      response.status(400).json({
        error: {
          code: "validation_error",
          message: "Dữ liệu nội dung không đúng schema.",
          details: result.details,
        },
      });
      return;
    }

    response.json(result);
  } catch (error) {
    next(error);
  }
});

adminRouter.post("/content/:id/publish", async (request, response, next) => {
  try {
    const result = await publishAdminContentItem(
      getActor(response),
      request.params.id,
    );

    if ("error" in result) {
      if (result.error === "not_found") {
        response.status(404).json({
          error: { code: "content_not_found", message: "Không tìm thấy nội dung." },
        });
        return;
      }
      if (result.error === "rights_not_publishable") {
        response.status(400).json({
          error: {
            code: "rights_not_publishable",
            message:
              "Chỉ xuất bản được nội dung có rightsStatus là 'original' hoặc 'licensed'.",
          },
        });
        return;
      }
      response.status(400).json({
        error: {
          code: "validation_error",
          message: "Dữ liệu nội dung không hợp lệ để publish.",
          details: result.details,
        },
      });
      return;
    }

    response.json(result);
  } catch (error) {
    next(error);
  }
});

adminRouter.post("/content/:id/archive", async (request, response, next) => {
  try {
    const item = await archiveAdminContentItem(
      getActor(response),
      request.params.id,
    );

    if (!item) {
      response.status(404).json({
        error: { code: "content_not_found", message: "Không tìm thấy nội dung." },
      });
      return;
    }

    response.json({ item });
  } catch (error) {
    next(error);
  }
});

// ============================================================================
// Audit logs
// ============================================================================

const auditQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

adminRouter.get("/audit", async (request, response, next) => {
  try {
    const query = auditQuerySchema.parse(request.query);
    const result = await listAuditLogs(query.limit, query.offset);
    response.json(result);
  } catch (error) {
    next(error);
  }
});
