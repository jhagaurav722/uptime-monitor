import "dotenv/config";

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required env var: ${name}`);
  return value;
}

export const config = {
  port: Number(process.env.PORT) || 4000,
  nodeEnv: process.env.NODE_ENV || "development",
  jwtAccessSecret: required("JWT_ACCESS_SECRET"),
  accessTtl: "15m",
  refreshTtlDays: 7,
  allowPrivateTargets: process.env.ALLOW_PRIVATE_TARGETS === "true",
};
