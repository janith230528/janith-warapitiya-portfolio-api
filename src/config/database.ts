import { PrismaClient } from "../generated/prisma/client.js";
import { PrismaPg } from "@prisma/adapter-pg";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { env } from "./env.js";

import pg from "pg";
export const poolLimit=5;
export const pool = new pg.Pool({
  connectionString: env.DATABASE_URL,

  ssl: {
    ca: readFileSync(
      resolve(env.DATABASE_SSL_CERT_PATH),
      "utf8"
    ),
    rejectUnauthorized: true,
  },

  max: poolLimit,

  connectionTimeoutMillis: 10000,
});

const adapter = new PrismaPg(pool,{disposeExternalPool:true});
export const prisma = new PrismaClient({
  adapter,

  log:
    env.NODE_ENV === "development"
      ? ["warn", "error"]
      : ["error"],
});