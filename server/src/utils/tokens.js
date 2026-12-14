import jwt from "jsonwebtoken";
import crypto from "node:crypto";
import { config } from "../config.js";

export function signAccessToken(userId) {
  return jwt.sign({ sub: userId }, config.jwtAccessSecret, {
    algorithm: "HS256",
    expiresIn: config.accessTtl,
  });
}

export function generateRefreshToken() {
  return crypto.randomBytes(48).toString("hex");
}

export function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}