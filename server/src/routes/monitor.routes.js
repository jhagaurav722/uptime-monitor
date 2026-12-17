import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import {
  createMonitorSchema,
  updateMonitorSchema,
} from "../schemas/monitor.schema.js";
import {
  listMonitors,
  createMonitor,
  getMonitor,
  updateMonitor,
  deleteMonitor,
} from "../controllers/monitor.controller.js";

const router = Router();

router.use(requireAuth); // every monitor route needs a valid access token

router.get("/", listMonitors);
router.post("/", validate(createMonitorSchema), createMonitor);
router.get("/:id", getMonitor);
router.patch("/:id", validate(updateMonitorSchema), updateMonitor);
router.delete("/:id", deleteMonitor);

export default router;