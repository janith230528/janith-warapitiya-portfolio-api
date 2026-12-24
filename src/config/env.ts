import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),

  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),

  CLIENT_URL: z.url(),

  DATABASE_URL: z.url({
    protocol: /^postgres(ql)?$/,
  }),

  DATABASE_SSL_CERT_PATH: z.string().min(1),
});

export const env = envSchema.parse(process.env);