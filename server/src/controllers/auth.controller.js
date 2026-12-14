import bcrypt from "bcryptjs";
import { prisma } from "../db.js";
import { config } from "../config.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import {
  signAccessToken,
  generateRefreshToken,
  hashToken,
} from "../utils/tokens.js";

const REFRESH_COOKIE = "refreshToken";
const COOKIE_PATH = "/api/auth";
const REFRESH_TTL_MS = config.refreshTtlDays * 24 * 60 * 60 * 1000;

const cookieOptions = {
  httpOnly: true,
  secure: config.nodeEnv === "production",
  sameSite: "lax",
  path: COOKIE_PATH,
  maxAge: REFRESH_TTL_MS,
};

// Used so login takes similar time whether or not the email exists
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 12);

async function startSession(res, userId) {
  const refreshToken = generateRefreshToken();
  await prisma.refreshToken.create({
    data: {
      userId,
      tokenHash: hashToken(refreshToken),
      expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
    },
  });
  res.cookie(REFRESH_COOKIE, refreshToken, cookieOptions);
  return signAccessToken(userId);
}

export const register = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    return res.status(409).json({ error: "Email already registered" });
  }

  const passwordHash = await bcrypt.hash(password, 12);

  let user;
  try {
    user = await prisma.user.create({
      data: { email, password: passwordHash }, // the column stores the hash
      select: { id: true, email: true, createdAt: true },
    });
  } catch (err) {
    // two simultaneous registrations with the same email
    if (err.code === "P2002") {
      return res.status(409).json({ error: "Email already registered" });
    }
    throw err;
  }

  const accessToken = await startSession(res, user.id);
  res.status(201).json({ user, accessToken });
});

export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  const user = await prisma.user.findUnique({ where: { email } });
  const valid = await bcrypt.compare(password, user ? user.password : DUMMY_HASH);

  if (!user || !valid) {
    return res.status(401).json({ error: "Invalid email or password" });
  }

  const accessToken = await startSession(res, user.id);
  res.json({
    user: { id: user.id, email: user.email, createdAt: user.createdAt },
    accessToken,
  });
});

export const refresh = asyncHandler(async (req, res) => {
  const token = req.cookies?.[REFRESH_COOKIE];
  if (!token) return res.status(401).json({ error: "No refresh token" });

  const record = await prisma.refreshToken.findUnique({
    where: { tokenHash: hashToken(token) },
  });
  if (!record) {
    return res.status(401).json({ error: "Invalid refresh token" });
  }

  // A revoked token being used again suggests theft: end all sessions
  if (record.revokedAt) {
    await prisma.refreshToken.updateMany({
      where: { userId: record.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    res.clearCookie(REFRESH_COOKIE, { path: COOKIE_PATH });
    return res.status(401).json({ error: "Refresh token reuse detected" });
  }

  if (record.expiresAt < new Date()) {
    return res.status(401).json({ error: "Refresh token expired" });
  }

  // Atomically claim the token so two parallel requests can't both succeed
  const claimed = await prisma.refreshToken.updateMany({
    where: { id: record.id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (claimed.count === 0) {
    return res.status(401).json({ error: "Invalid refresh token" });
  }

  const accessToken = await startSession(res, record.userId);
  res.json({ accessToken });
});

export const logout = asyncHandler(async (req, res) => {
  const token = req.cookies?.[REFRESH_COOKIE];
  if (token) {
    await prisma.refreshToken.updateMany({
      where: { tokenHash: hashToken(token), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  res.clearCookie(REFRESH_COOKIE, { path: COOKIE_PATH });
  res.status(204).end();
});

export const me = asyncHandler(async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user.id },
    select: { id: true, email: true, createdAt: true },
  });
  if (!user) return res.status(401).json({ error: "User not found" });
  res.json({ user });
});