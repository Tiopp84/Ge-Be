import type { User } from "@supabase/supabase-js";
import { Router, type Response } from "express";
import { z } from "zod";
import {
  buildImportTemplate,
  cancelImportBatch,
  commitImportBatch,
  createImportBatch,
  getImportBatch,
  listImportBatches,
} from "../repositories/import-repository";
import { contentTypeSchema, rightsStatusSchema } from "../schemas/content";

export const adminImportRouter = Router();

function getActor(response: Response) {
  const user = response.locals.authUser as User;
  return { id: user.id, email: user.email ?? null };
}

adminImportRouter.get("/template", (request, response, next) => {
  try {
    const query = z
      .object({
        type: contentTypeSchema.default("vocabulary"),
        format: z.enum(["csv", "json"]).default("csv"),
      })
      .parse(request.query);

    const tpl = buildImportTemplate(query.type, query.format);
    response.setHeader("Content-Type", tpl.mimeType);
    response.setHeader(
      "Content-Disposition",
      `attachment; filename="${tpl.filename}"`,
    );
    response.send(tpl.content);
  } catch (error) {
    next(error);
  }
});

adminImportRouter.get("/", async (_request, response, next) => {
  try {
    const batches = await listImportBatches();
    response.json({ batches });
  } catch (error) {
    next(error);
  }
});

adminImportRouter.get("/:id", async (request, response, next) => {
  try {
    const result = await getImportBatch(request.params.id);
    if (!result) {
      response.status(404).json({
        error: { code: "batch_not_found", message: "Không tìm thấy đợt import." },
      });
      return;
    }
    response.json(result);
  } catch (error) {
    next(error);
  }
});

const createImportSchema = z.object({
  lessonPublicId: z.string().trim().min(1),
  type: contentTypeSchema,
  format: z.enum(["csv", "json"]),
  mode: z.enum(["insert", "upsert"]).default("upsert"),
  rightsStatus: rightsStatusSchema.default("original"),
  contentText: z.string().min(1).max(800_000),
});

adminImportRouter.post("/", async (request, response, next) => {
  try {
    const input = createImportSchema.parse(request.body);
    const result = await createImportBatch(getActor(response), input);

    if (result && "error" in result) {
      if (result.error === "lesson_not_found") {
        response.status(404).json({
          error: { code: "lesson_not_found", message: "Không tìm thấy bài học." },
        });
        return;
      }
      response.status(400).json({
        error: { code: result.error, message: result.message },
      });
      return;
    }

    response.status(201).json(result);
  } catch (error) {
    next(error);
  }
});

adminImportRouter.post("/:id/commit", async (request, response, next) => {
  try {
    const result = await commitImportBatch(getActor(response), request.params.id);

    if ("error" in result) {
      if (result.error === "not_found") {
        response.status(404).json({
          error: { code: "batch_not_found", message: "Không tìm thấy đợt import." },
        });
        return;
      }
      if (result.error === "has_errors") {
        response.status(400).json({
          error: {
            code: "batch_has_errors",
            message: "File còn dòng lỗi, không thể commit. Hãy sửa file và tải lên lại.",
          },
        });
        return;
      }
      response.status(409).json({
        error: {
          code: "batch_finalized",
          message: `Đợt import đã ở trạng thái ${result.status}.`,
        },
      });
      return;
    }

    response.json(result);
  } catch (error) {
    next(error);
  }
});

adminImportRouter.post("/:id/cancel", async (request, response, next) => {
  try {
    const result = await cancelImportBatch(getActor(response), request.params.id);
    if (!result) {
      response.status(404).json({
        error: { code: "batch_not_found", message: "Không tìm thấy đợt import." },
      });
      return;
    }
    response.json(result);
  } catch (error) {
    next(error);
  }
});
