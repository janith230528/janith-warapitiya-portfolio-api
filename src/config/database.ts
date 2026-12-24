import { PrismaClient } from "../generated/prisma/client.js";
import { PrismaPg } from "@prisma/adapter-pg";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { env } from "./env.js";

const adapter = new PrismaPg({
  connectionString: env.DATABASE_URL,

  ssl: {
    ca: readFileSync(
      resolve(env.DATABASE_SSL_CERT_PATH),
      "utf8"
    ),
    rejectUnauthorized: true,
  },

  max: 5,

  connectionTimeoutMillis: 10000,
});

export const prisma = new PrismaClient({
  adapter,

  log:
    env.NODE_ENV === "development"
      ? ["warn", "error"]
      : ["error"],
});