import { Router } from "express";
import { requireAuth } from "../middleware/auth";
import {
  getPublishedCatalog,
  getPublishedExercise,
  getPublishedLessonBundle,
} from "../repositories/content-repository";

export const contentRouter = Router();

contentRouter.use(requireAuth);

contentRouter.get("/catalog", async (_request, response, next) => {
  try {
    const lessons = await getPublishedCatalog();
    response.json({ lessons });
  } catch (error) {
    next(error);
  }
});

contentRouter.get("/lessons/:lessonId", async (request, response, next) => {
  try {
    const bundle = await getPublishedLessonBundle(request.params.lessonId);

    if (!bundle) {
      response.status(404).json({
        error: { code: "lesson_not_found", message: "Không tìm thấy bài học." },
      });
      return;
    }

    response.json(bundle);
  } catch (error) {
    next(error);
  }
});

contentRouter.get("/exercises/:exerciseId", async (request, response, next) => {
  try {
    const data = await getPublishedExercise(request.params.exerciseId);

    if (!data) {
      response.status(404).json({
        error: { code: "exercise_not_found", message: "Không tìm thấy bài tập." },
      });
      return;
    }

    response.json(data);
  } catch (error) {
    next(error);
  }
});
