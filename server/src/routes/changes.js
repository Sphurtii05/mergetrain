import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { ChangeService } from "../services/changeService.js";

export function createChangeRouter({ Change, MainVersion, QueueCounter, jwtSecret }) {
  const router = Router();
  const service = new ChangeService({ Change, MainVersion, QueueCounter });
  router.use(requireAuth(jwtSecret));

  router.post("/", async (req, res) => {
    res.status(201).json(await service.create(req.user.id, req.body));
  });
  router.get("/", async (_req, res) => {
    res.json(await service.list());
  });
  router.get("/:id", async (req, res) => {
    res.json(await service.get(req.params.id));
  });
  router.put("/:id", async (req, res) => {
    res.json(await service.update(req.user.id, req.params.id, req.body));
  });
  router.post("/:id/preview", async (req, res) => {
    res.json(await service.preview(req.params.id, req.body?.baseFiles));
  });
  router.post("/:id/submit", async (req, res) => {
    res.json(await service.submit(req.user.id, req.params.id));
  });

  return router;
}
