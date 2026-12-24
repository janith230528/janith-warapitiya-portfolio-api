import "dotenv/config";
import { defineConfig, env } from "prisma/config";
import { resolve } from "node:path";

const databaseUrl = new URL(env("DATABASE_URL"));

databaseUrl.searchParams.set("schema", "portfolio");
databaseUrl.searchParams.set("sslmode", "verify-full");

databaseUrl.searchParams.set(
  "sslrootcert",
  resolve(env("DATABASE_SSL_CERT_PATH"))
);

export default defineConfig({
  schema: "prisma/schema.prisma",

  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },

  datasource: {
    url: databaseUrl.toString(),
  },
});