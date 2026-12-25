import { Router, type Request } from "express";
import { rateLimit } from "express-rate-limit";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "../config/env.js";
import { config } from "dotenv";
import { z } from "zod";
import { prisma } from "../config/database.js";

config({ path: ".env.admin", quiet: true });
const router = Router();
const key = process.env.PORTFOLIO_ADMIN_KEY;

// Local editor only. Do not expose this development login on a deployed API.
router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (
    process.env.NODE_ENV === "production" ||
    !key ||
    key.length < 32 ||
    !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
      req.socket.remoteAddress ?? "",
    )
  ) {
    return res.sendStatus(403);
  }
  next();
});

// A restart invalidates sessions alongside any change to the local key.
const lifetime = 8 * 60 * 60 * 1000;
const sessions = new Map<string, number>();
const cookie = "portfolio_studio";
const client = new URL(env.CLIENT_URL).origin;
const loginLimit = rateLimit({ windowMs: 60000, limit: 10, skipSuccessfulRequests: true });

function validKey(req: Request) {
  const supplied = Buffer.from(req.get("authorization") ?? "");
  const expected = Buffer.from("Bearer " + key);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function sessionId(req: Request) {
  return req.headers.cookie?.split(/;\s*/)
    .find((part) => part.startsWith(cookie + "="))?.slice(cookie.length + 1);
}

function cookieOptions(req: Request) {
  return {
    path: "/api/v1/admin",
    httpOnly: true,
    sameSite: "strict" as const,
    secure: req.secure,
  };
}

router.use((req, res, next) => {
  // Only the configured frontend may create or use a browser session.
  const browser = req.get("origin") === client && req.get("X-Portfolio-Studio") === "1";
  if (!browser && (req.get("origin") || !req.get("authorization"))) {
    return res.sendStatus(403);
  }
  const now = Date.now();
  sessions.forEach((expiry, id) => {
    if (expiry <= now) sessions.delete(id);
  });
  res.locals.browser = browser;
  res.locals.authenticated = browser && sessions.has(sessionId(req) ?? "");
  next();
});

router.use("/session", (_req, res, next) => {
  if (!res.locals.browser) return res.sendStatus(403);
  next();
});
router.get("/session", (_req, res) => {
  res.json({ authenticated: res.locals.authenticated });
});
router.delete("/session", (req, res) => {
  sessions.delete(sessionId(req) ?? "");
  res.clearCookie(cookie, cookieOptions(req));
  res.sendStatus(204);
});
router.post("/session", loginLimit, (req, res) => {
  if (!validKey(req)) return res.sendStatus(401);
  sessions.delete(sessionId(req) ?? "");
  const value = randomBytes(32).toString("hex");
  sessions.set(value, Date.now() + lifetime);
  res.cookie(cookie, value, { ...cookieOptions(req), maxAge: lifetime });
  res.sendStatus(204);
});

// Preserve direct local API access for existing bearer-key clients.
router.use((req, res, next) => {
  if (req.get("authorization")) {
    return loginLimit(req, res, (error) => {
      if (error) return next(error);
      if (!validKey(req)) return res.sendStatus(401);
      next();
    });
  }
  if (!res.locals.authenticated) return res.sendStatus(401);
  next();
});

import { monitor } from "../controllers/monitor.js";
import { readEntry, planFiles } from "./entryFiles.js";
import { media, rollbackUploads } from "./media.js";
router.use("/media", media);
router.get("/monitor", monitor);
const text = z.string().trim().min(1).max(1000);
const optional = text.nullable();
const long = z.string().trim().min(1).max(100000);
const list = z.array(text).max(100);
const link = z.url({ protocol: /^https?$/ });
const asset = z.union([link, text.regex(/^\/(?!\/)[^\\\s]+$/)]);
const color = text.regex(/^#(?:[a-f\d]{3}|[a-f\d]{6})$/i).nullable();
const date = z.iso.datetime().nullable();
const common = {
  published: z.boolean(),
  sortOrder: z.number().int().min(0).max(1000000),
};
const gallery = z.array(
  z.strictObject({
    id: z.uuid().optional(),
    src: asset,
    caption: optional,
    published: z.boolean(),
  }),
);
const schemas = {
  profile: z.strictObject({
    firstName: text,
    lastName: text,
    fullName: text,
    bio: long,
    city: text,
    country: text,
    timeZone: text.refine((value) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: value });
        return true;
      } catch {
        return false;
      }
    }),
    languages: list,
    workPreferences: list,
    availability: optional,
    portrait: asset.nullable(),
    logo: asset.nullable(),
    background: asset.nullable(),
    cvUrl: asset.nullable(),
    email: z.email(),
    whatsapp: optional,
    contactIntro: long,
    contactTags: list,
  }),
  role: z.strictObject({ ...common, title: text }),
  socialLink: z.strictObject({ ...common, name: text, href: link, color }),
  education: z.strictObject({
    ...common,
    title: text,
    institution: text,
    date: text,
    current: z.boolean(),
    badges: list,
    icon: optional,
  }),
  interest: z.strictObject({
    ...common,
    name: text,
    kind: z.enum(["INTEREST", "LEARNING", "SOFT_SKILL"]),
    icon: optional,
    color,
  }),
  volunteer: z.strictObject({
    ...common,
    organization: text,
    role: text,
    linkedin: link.nullable(),
    images: gallery.optional(),
    icon: optional,
  }),

  skillCategory: z.strictObject({ ...common, title: text }),
  skill: z.strictObject({
    ...common,
    name: text,
    categoryId: z.uuid(),
    src: asset.nullable(),
    icon: optional,
    color,
  }),
  certification: z.strictObject({
    ...common,
    title: text,
    issuer: text,
    preview: asset,
    pdf: asset.nullable(),
    credential: link.nullable(),
    issuedAt: date,
  }),
  project: z.strictObject({
    ...common,
    title: text,
    description: long.nullable(),
    url: link.nullable(),
    repository: link.nullable(),
    image: asset.nullable(),
    skills: z.array(z.uuid()).max(200),
  }),
  blogPost: z.strictObject({
    ...common,
    title: text,
    slug: text.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    body: long,
    excerpt: optional,
    image: asset.nullable(),
    publishedAt: date,
  }),
};
type Model = keyof typeof schemas;
const models = Object.keys(schemas) as Model[];

router.get("/", async (_req, res) => {
  try {
    const rows = await Promise.all(
      models.map(async (name) => {
        const records =
          name === "volunteer"
            ? await prisma.volunteer.findMany({
                orderBy: { sortOrder: "asc" },
                include: {
                  images: {
                    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
                  },
                },
              })
            : name === "profile"
              ? await prisma.profile.findMany()
              : name === "project"
                ? await prisma.project.findMany({
                    include: { skills: { select: { id: true } } },
                    orderBy: { sortOrder: "asc" },
                  })
                : await (
                    prisma[name] as unknown as {
                      findMany(args: {
                        orderBy: { sortOrder: "asc" };
                      }): Promise<unknown[]>;
                    }
                  ).findMany({ orderBy: { sortOrder: "asc" } });
        return [name, { fields: Object.keys(schemas[name].shape), records }];
      }),
    );
    res.json(Object.fromEntries(rows));
  } catch {
    res.sendStatus(503);
  }
});

router.all("/:model", readEntry, async (req, res) => {
  const model = req.params.model as Model;
  if (!models.includes(model)) return res.sendStatus(404);
  const id = req.query.id;
  const creating = req.method === "POST";
  if (
    !["POST", "PUT", "DELETE"].includes(req.method) ||
    (model === "profile" && req.method !== "PUT")
  )
    return res.sendStatus(405);
  if (
    !creating &&
    (typeof id !== "string" ||
      !id ||
      typeof req.query.version !== "string" ||
      !z.iso.datetime().safeParse(req.query.version).success)
  )
    return res.sendStatus(400);
  const where = { id: id as string, updatedAt: req.query.version as string };
  // Only the allowlisted delegates and validated scalar fields above can be written.
  type Delegate = {
    delete(args: { where: typeof where }): Promise<unknown>;
    create(args: { data: object }): Promise<unknown>;
    update(args: { data: object; where: typeof where }): Promise<unknown>;
  };
  const delegate = prisma[model] as unknown as Delegate;
  const staged: { bucket: string; storagePath: string }[] = [];
  try {
    if (req.method === "DELETE") await delegate.delete({ where });
    else {
      const parsed = schemas[model].safeParse(req.body);
      if (!parsed.success)
        return res
          .status(400)
          .send(
            "Check " +
              parsed.error.issues.map((i) => i.path.join(".")).join(", "),
          );
      const data: Record<string, unknown> = { ...parsed.data };
      let tasks;
      try {
        tasks = planFiles(
          model,
          data,
          (req.files ?? []) as Express.Multer.File[],
        );
      } catch {
        return res.status(400).send("Check the files attached to this entry.");
      }
      const save = async (writer: Delegate) => {
        if (model === "volunteer" && data.images !== undefined) {
          const images = data.images as z.infer<typeof gallery>;
          const keep = images.flatMap((i) => (i.id ? [i.id] : []));
          if ((creating && keep.length) || new Set(keep).size !== keep.length)
            throw Error("Invalid image IDs");
          const entries = images.map((image, sortOrder) => ({
            ...image,
            sortOrder,
          }));
          // Prisma scopes nested writes to this entry and rolls the whole edit back on failure.
          const create = entries.filter((i) => !i.id);
          data.images = creating
            ? { create }
            : {
                deleteMany: keep.length ? { id: { notIn: keep } } : {},
                update: entries.flatMap(({ id, ...changes }) =>
                  id ? [{ where: { id }, data: changes }] : [],
                ),
                create,
              };
        }
        if (model === "project")
          data.skills = {
            [creating ? "connect" : "set"]: (data.skills as string[]).map(
              (id) => ({ id }),
            ),
          };
        if (creating) await writer.create({ data });
        else await writer.update({ where, data });
      };
      if (!tasks.length) await save(delegate);
      else
        await prisma.$transaction(
          async (tx) => {
            if (!creating)
              await (
                tx[model] as unknown as {
                  findFirstOrThrow(args: {
                    where: typeof where;
                  }): Promise<unknown>;
                }
              ).findFirstOrThrow({ where });
            for (const task of tasks) await task(tx, staged);
            await save(tx[model] as unknown as Delegate);
          },
          { timeout: 120000 },
        );
    }
    res.sendStatus(204);
  } catch (err) {
    await rollbackUploads(staged);
    if (
      err instanceof Error &&
      /^(Duplicate in recycle|Choose a PNG|File does not match|Incomplete PDF|Invalid image|Storage upload failed)/.test(
        err.message,
      )
    )
      return res.status(400).send(err.message);
    res
      .status(409)
      .send(
        "Check for duplicate values or linked records, or refresh to load newer changes.",
      );
  }
});
export default router;
