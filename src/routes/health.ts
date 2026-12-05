import { Router } from "express";

export const healthRouter = Router();

healthRouter.get("/", (_request, response) => {
  response.json({
    ok: true,
    service: "language-be",
    revision: process.env.GE_REVISION ?? "development",
    timestamp: new Date().toISOString(),
  });
});
