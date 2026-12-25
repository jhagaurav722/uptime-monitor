import { prisma } from "../db.js";
import { asyncHandler } from "../utils/asyncHandler.js";

const MAX_MONITORS_PER_USER = 50;

export const listMonitors = asyncHandler(async (req, res) => {
  const monitors = await prisma.monitor.findMany({
    where: { userId: req.user.id },
    orderBy: { name: "asc" },
  });
  res.json({ monitors });
});

export const createMonitor = asyncHandler(async (req, res) => {
  const count = await prisma.monitor.count({ where: { userId: req.user.id } });
  if (count >= MAX_MONITORS_PER_USER) {
    return res
      .status(403)
      .json({ error: `Monitor limit reached (${MAX_MONITORS_PER_USER})` });
  }

  const monitor = await prisma.monitor.create({
    // req.body was cleaned by Zod; userId comes from the token, never the client
    data: { ...req.body, userId: req.user.id },
  });
  res.status(201).json({ monitor });
});

export const getMonitor = asyncHandler(async (req, res) => {
  const monitor = await prisma.monitor.findFirst({
    where: { id: req.params.id, userId: req.user.id },
  });
  if (!monitor) return res.status(404).json({ error: "Monitor not found" });
  res.json({ monitor });
});

export const updateMonitor = asyncHandler(async (req, res) => {
  const existing = await prisma.monitor.findFirst({
    where: { id: req.params.id, userId: req.user.id },
  });
  if (!existing) return res.status(404).json({ error: "Monitor not found" });

    const data = { ...req.body };
  const urlChanged = data.url !== undefined && data.url !== existing.url;

  // A different URL is effectively a different service: forget old state
  if (urlChanged) {
    data.currentStatus = "UNKNOWN";
    data.consecutiveFails = 0;
  }
  // Resuming a paused monitor: make it due for a check right away
  if (existing.isPaused && data.isPaused === false) {
    data.nextCheckAt = new Date();
  }

  const [monitor] = await prisma.$transaction([
    prisma.monitor.update({ where: { id: existing.id }, data }),
    // ...and close any open incident, since it belonged to the old URL
    ...(urlChanged
      ? [
          prisma.incident.updateMany({
            where: { monitorId: existing.id, resolvedAt: null },
            data: { resolvedAt: new Date() },
          }),
        ]
      : []),
  ]);
  res.json({ monitor });
});

export const deleteMonitor = asyncHandler(async (req, res) => {
  // deleteMany lets us put userId in the filter and check how many rows matched
  const result = await prisma.monitor.deleteMany({
    where: { id: req.params.id, userId: req.user.id },
  });
  if (result.count === 0) {
    return res.status(404).json({ error: "Monitor not found" });
  }
  res.status(204).end(); // related CheckResults and Incidents cascade-delete
});