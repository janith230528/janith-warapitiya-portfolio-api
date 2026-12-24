import type { Prisma } from "../generated/prisma/client.js";
import { PDFiumLibrary } from "@hyzyla/pdfium";
import { createClient } from "@supabase/supabase-js";
import { randomUUID, createHash } from "node:crypto";
import { fileTypeFromBuffer } from "file-type";
import sharp from "sharp";
import { prisma } from "../config/database.js";
import { Router } from "express";
import multer from "multer";

const url = process.env.SUPABASE_URL?.trim();
const key = process.env.SUPABASE_SECRET_KEY?.trim();
const storage =
  url && key
    ? createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: false },
      }).storage
    : null;
export const folders = [
  "profile",
  "branding",
  "volunteering",
  "technologies",
  "certifications/previews",
  "certifications/badges",
  "projects",
  "blogs",
  "certificates",
  "cv",
  "private",
];
const images = ["image/jpeg", "image/png", "image/webp"];
const pdf = "application/pdf";
const buckets = [
  { name: "portfolio-images", public: true, allowedMimeTypes: images },
  { name: "portfolio-documents", public: true, allowedMimeTypes: [pdf] },
  {
    name: "portfolio-private",
    public: false,
    allowedMimeTypes: [...images, pdf],
  },
];
export async function setup() {
  if (!storage) throw Error("Storage credentials missing");
  const { data, error } = await storage.listBuckets();
  if (error) throw Error("Cannot list buckets. Check credentials.");
  for (const b of buckets) {
    const existing = data.find((x) => x.name === b.name);
    if (existing) {
      if (existing.public !== b.public)
        throw Error("Unexpected bucket visibility: " + b.name);
      continue;
    }
    const result = await storage.createBucket(b.name, {
      public: b.public,
      allowedMimeTypes: b.allowedMimeTypes,
      fileSizeLimit: 10485760,
    });
    if (result.error) throw Error("Cannot create " + b.name);
  }
}
type Asset = { storagePath: string; bucket: string };
export function publicUrl(a: Asset) {
  if (!storage || a.bucket === "portfolio-private") return null;
  return storage.from(a.bucket).getPublicUrl(a.storagePath).data.publicUrl;
}
async function references() {
  const links = new Map<string, string[]>(),
    previews = new Map<string, string>();
  function add(url: string | null, label: string) {
    if (!url) return;
    const path = url.split(/[?#]/)[0];
    links.set(path, [...(links.get(path) || []), label]);
  }
  const [profiles, skills, certs, vol, projects, blogs] = await Promise.all([
    prisma.profile.findMany(),
    prisma.skill.findMany(),
    prisma.certification.findMany(),
    prisma.volunteerImage.findMany({ include: { volunteer: true } }),
    prisma.project.findMany(),
    prisma.blogPost.findMany(),
  ]);
  for (const p of profiles) {
    add(p.logo, "Profile · Logo");
    add(p.portrait, "Profile · Portrait");
    add(p.background, "Profile · Background");
    add(p.cvUrl, "Profile · CV");
  }
  for (const s of skills) add(s.src, "Skill · " + s.name);
  for (const c of certs) {
    add(c.pdf, "Certificate · " + c.title);
    add(c.preview, "Certificate preview · " + c.title);
    if (c.pdf) previews.set(c.pdf, c.preview);
  }
  for (const v of vol)
    add(
      v.src,
      "Volunteering · " +
        v.volunteer.organization +
        " · " +
        (v.caption || v.id),
    );
  for (const p of projects) add(p.image, "Project · " + p.title);
  for (const b of blogs) add(b.image, "Blog · " + b.title);
  return { links, previews };
}
export async function upload(
  buffer: Buffer,
  fileName: string,
  category: string,
  folder = category,
  migrating = false,
  db: Prisma.TransactionClient = prisma,
  staged?: Asset[],
) {
  if (!storage) throw Error("Storage credentials missing");
  if (!folders.includes(category) || !/^[-a-z0-9/]+$/.test(folder))
    throw Error("Invalid category");
  if (buffer.length > 10485760) throw Error("Maximum file size is 10 MiB");
  const sourceHash = createHash("sha256").update(buffer).digest("hex");
  const detected = await fileTypeFromBuffer(buffer);
  const type = detected ? { ...detected } : null;
  if (!type || ![...images, pdf].includes(type.mime))
    throw Error("Choose a PNG, JPEG, WebP or PDF");
  const isPdf = type.mime === pdf;
  if (
    category !== "private" &&
    isPdf !== ["certificates", "cv"].includes(category)
  )
    throw Error("File does not match category");
  const bucket =
    category === "private"
      ? "portfolio-private"
      : isPdf
        ? "portfolio-documents"
        : "portfolio-images";
  let width: number | undefined, height: number | undefined;
  if (!isPdf) {
    const image = sharp(buffer, {
      limitInputPixels: 40000000,
      failOn: "error",
    });
    const info = await image.metadata();
    if (!["webp", "png", "jpeg"].includes(info.format))
      throw Error("Invalid image");
    width = info.width;
    height = info.height;
    if (!migrating && category !== "private") {
      const output = await image
        .rotate()
        .resize({
          width: category === "technologies" ? 512 : 2560,
          withoutEnlargement: true,
        })
        .webp({ quality: 91 })
        .toBuffer({ resolveWithObject: true });
      buffer = output.data;
      width = output.info.width;
      height = output.info.height;
      type.ext = "webp";
      type.mime = "image/webp";
    }
  } else if (!buffer.subarray(-4096).includes(Buffer.from("%%EOF")))
    throw Error("Incomplete PDF");
  const digest = createHash("sha256").update(buffer).digest("hex");
  if (!migrating) {
    const match = await db.mediaAsset.findFirst({
      where: {
        bucket,
        OR: [{ sourceHash }, { contentHash: { in: [sourceHash, digest] } }],
      },
      orderBy: { createdAt: "asc" },
    });
    if (match) {
      if (match.trashedAt)
        throw Error("Duplicate in recycle bin. Restore it first.");
      return { ...match, reused: true };
    }
  }
  const storagePath =
    folder +
    "/" +
    (migrating
      ? category === "private"
        ? createHash("sha256")
            .update(fileName + digest)
            .digest("hex")
        : digest
      : randomUUID()) +
    "." +
    type.ext;
  const existing = await db.mediaAsset.findUnique({
    where: { bucket_storagePath: { bucket, storagePath } },
  });
  const client = storage.from(bucket);
  if (!existing) {
    staged?.push({ bucket, storagePath });
    for (let attempt = 1; attempt <= 4; attempt++) {
      const { error } = await client.upload(storagePath, buffer, {
        contentType: type.mime,
        cacheControl: "31536000",
        upsert: false,
      });
      if (
        !error ||
        (migrating && /already exists|duplicate/i.test(error.message))
      )
        break;
      if (!migrating || attempt === 4)
        throw Error(
          "Storage upload failed " +
            error.name +
            " " +
            (error as { statusCode?: string }).statusCode +
            " " +
            category,
        );
      await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
    }
  }
  if (migrating) {
    if (bucket === "portfolio-private") {
      const download = await client.download(storagePath);
      if (
        !download.data ||
        !Buffer.from(await download.data.arrayBuffer()).equals(buffer)
      )
        throw Error("Private verification failed");
      const test = await fetch(
        client.getPublicUrl(storagePath).data.publicUrl,
        { signal: AbortSignal.timeout(20000) },
      );
      if (![400, 401, 403, 404].includes(test.status))
        throw Error("Unexpected private access response");
    } else {
      const response = await fetch(publicUrl({ bucket, storagePath })!, {
        signal: AbortSignal.timeout(30000),
      });
      if (
        !response.ok ||
        !Buffer.from(await response.arrayBuffer()).equals(buffer)
      )
        throw Error("Public download verification failed for " + fileName);
    }
  }
  if (existing) return existing;
  return db.mediaAsset.create({
    data: {
      bucket,
      storagePath,
      fileName,
      category,
      mimeType: type.mime,
      fileSize: buffer.length,
      sourceHash,
      contentHash: digest,
      width,
      height,
    },
  });
}

export const media = Router();
media.get("/", async (_req, res) => {
  const [items, refs] = await Promise.all([
    prisma.mediaAsset.findMany({ orderBy: { createdAt: "desc" } }),
    references(),
  ]);
  res.json({
    configured: !!storage,
    folders,
    items: items.map((item) => {
      const link = publicUrl(item);
      const usage = refs.links.get(link ?? "") ?? [];
      return {
        ...item,
        url: link,
        usage,
        used: usage.length > 0,
        thumbnail: refs.previews.get(link ?? ""),
      };
    }),
  });
});
const parse = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10485760, files: 1, fields: 1 },
}).single("file");
media.post("/", (req, res) => {
  parse(req, res, async (err) => {
    if (err || !req.file)
      return res.status(400).send("Select one file up to 10 MiB");
    try {
      const item = await upload(
        req.file.buffer,
        req.file.originalname,
        req.body.category,
      );
      res.json({ ...item, url: publicUrl(item) });
    } catch (e) {
      res
        .status(400)
        .send(
          e instanceof Error && e.message.length < 100
            ? e.message
            : "File upload failed",
        );
    }
  });
});
media.get("/:id/link", async (req, res) => {
  const item = await prisma.mediaAsset.findUnique({
    where: { id: req.params.id },
  });
  if (!item || !storage) return res.sendStatus(404);
  const result = await storage
    .from(item.bucket)
    .createSignedUrl(item.storagePath, 120);
  if (result.error) return res.sendStatus(502);
  res.json({ url: result.data.signedUrl });
});
const thumbnails = new Map<string, Buffer>();
let renderer: ReturnType<typeof PDFiumLibrary.init> | undefined;
media.get("/:id/thumbnail", async (req, res) => {
  const item = await prisma.mediaAsset.findUnique({
    where: { id: req.params.id },
  });
  if (!item || !storage || item.mimeType !== "application/pdf")
    return res.sendStatus(404);
  try {
    let bytes = thumbnails.get(item.id);
    if (!bytes) {
      const file = await storage.from(item.bucket).download(item.storagePath);
      if (!file.data) return res.sendStatus(502);
      const engine = await (renderer ??= PDFiumLibrary.init());
      const doc = await engine.loadDocument(
        new Uint8Array(await file.data.arrayBuffer()),
      );
      try {
        const page = doc.getPage(0);
        const { originalWidth, originalHeight } = page.getOriginalSize();
        const edge = Math.max(originalWidth, originalHeight);
        if (!Number.isFinite(edge) || edge < 1) throw Error();
        const image = await page.render({
          scale: 420 / edge,
          render: async ({ width, height, data }) =>
            sharp(data, { raw: { width, height, channels: 4 } })
              .webp()
              .toBuffer(),
        });
        bytes = Buffer.from(image.data);
        if (thumbnails.size >= 64)
          thumbnails.delete(thumbnails.keys().next().value!);
        thumbnails.set(item.id, bytes);
      } finally {
        doc.destroy();
      }
    }
    res.type("webp").send(bytes);
  } catch {
    res.sendStatus(422);
  }
});
media.patch("/", async (req, res) => {
  const { ids, action } = req.body ?? {};
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > 500 ||
    !ids.every((id) => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id)) ||
    !["trash", "restore"].includes(action)
  )
    return res.sendStatus(400);
  const items = await prisma.mediaAsset.findMany({
    where: { id: { in: ids } },
  });
  if (action === "trash") {
    const { links } = await references();
    if (!storage || items.some((i) => links.has(publicUrl(i) ?? "")))
      return res.status(409).send("Cannot trash files in use.");
  }
  await prisma.mediaAsset.updateMany({
    where: { id: { in: ids } },
    data: { trashedAt: action === "trash" ? new Date() : null },
  });
  res.sendStatus(204);
});
media.delete("/:id", async (req, res) => {
  const item = await prisma.mediaAsset.findUnique({
    where: { id: req.params.id },
  });
  if (!item || !storage) return res.sendStatus(404);
  if (!item.trashedAt || req.query.confirm !== "permanent")
    return res.status(409).send("Move to the recycle bin first.");
  const link = publicUrl(item);
  if (link && (await references()).links.has(link))
    return res.status(409).send("File in use.");
  const { error } = await storage.from(item.bucket).remove([item.storagePath]);
  if (error) return res.sendStatus(502);
  thumbnails.delete(item.id);
  await prisma.mediaAsset.delete({ where: { id: item.id } });
  res.sendStatus(204);
});

export async function rollbackUploads(objects: Asset[]) {
  // Never remove reused files or an object whose transaction actually committed.
  for (const { bucket, storagePath } of objects) {
    try {
      const saved = await prisma.mediaAsset.findUnique({
        where: { bucket_storagePath: { bucket, storagePath } },
      });
      if (!saved && storage) {
        const { error } = await storage.from(bucket).remove([storagePath]);
        if (error) throw error;
      }
    } catch {
      console.error("Could not verify upload cleanup", bucket, storagePath);
    }
  }
}
