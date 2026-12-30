import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { MainService } from "../services/mainService.js";

export function createMainRouter({ MainVersion, jwtSecret }) {
  const router = Router();
  const service = new MainService({ MainVersion });
  router.use(requireAuth(jwtSecret));
  router.get("/", async (_req, res) => {
    res.json(await service.getCurrent());
  });
  return router;
}
