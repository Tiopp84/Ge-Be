import { Router } from "express";
import { runLocalWritingReview } from "../lib/writing-review";
import { requireAuth } from "../middleware/auth";
import { getPublishedWritingPrompt } from "../repositories/content-repository";

export const writingRouter = Router();

writingRouter.use(requireAuth);

writingRouter.get("/config", (_request, response) => {
  response.json({
    configured: false,
    provider: "local",
    label: "Local demo",
    model: "local-demo-v1",
  });
});

writingRouter.post("/review", async (request, response, next) => {
  try {
    const body = request.body as { promptId?: unknown; text?: unknown } | null;

    if (!body || typeof body.promptId !== "string" || typeof body.text !== "string") {
      response.status(400).json({
        error: {
          code: "invalid_body",
          message: "Thiếu đề bài hoặc nội dung bài viết.",
        },
      });
      return;
    }

    const prompt = await getPublishedWritingPrompt(body.promptId);
    if (!prompt) {
      response.status(404).json({
        error: { code: "unknown_prompt", message: "Không tìm thấy đề bài." },
      });
      return;
    }

    const text = body.text.trim();
    if (text.length < 10) {
      response.status(400).json({
        error: {
          code: "text_too_short",
          message: "Bài viết quá ngắn để chấm. Hãy viết thêm vài câu.",
        },
      });
      return;
    }

    const review = runLocalWritingReview(prompt, text);

    response.json({
      review,
      provider: "local",
      fallback: true,
      reason: "not_configured",
      notice:
        "API AI chưa được cấu hình; bài được chấm bằng bộ quy tắc cục bộ. Bài viết của bạn vẫn được giữ.",
    });
  } catch (error) {
    next(error);
  }
});
