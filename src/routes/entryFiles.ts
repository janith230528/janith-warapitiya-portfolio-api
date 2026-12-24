import { tmpdir } from "node:os";
import { readFile, unlink } from "node:fs/promises";
import type { RequestHandler } from "express";
import multer from "multer";
import { upload, publicUrl } from "./media.js";
import type { Prisma } from "../generated/prisma/client.js";

const multipart = multer({
  dest: tmpdir(),
  limits: { fileSize: 10485760, fields: 1 },
}).array("files");
export const readEntry: RequestHandler = (req, res, next) => {
  if (!req.is("multipart/form-data")) return next();
  multipart(req, res, (error) => {
    if (error)
      return res
        .status(400)
        .send("Check the files. Each must be 10 MiB or smaller.");
    const files = req.files as Express.Multer.File[];
    const clean = () => {
      for (const file of files) void unlink(file.path).catch(() => {});
    };
    res.once("close", clean);
    if (res.destroyed) {
      clean();
      return;
    }
    try {
      req.body = JSON.parse(req.body.entry);
    } catch {
      return res.status(400).send("Invalid entry.");
    }
    next();
  });
};

const categories: Record<string, Record<string, string>> = {
  profile: {
    portrait: "profile",
    logo: "branding",
    background: "branding",
    cvUrl: "cv",
  },
  certification: { preview: "certifications/previews", pdf: "certificates" },
  project: { image: "projects" },
  blogPost: { image: "blogs" },
  skill: { src: "technologies" },
};
export function planFiles(
  model: string,
  data: Record<string, unknown>,
  files: Express.Multer.File[],
) {
  const tasks: Array<
    (
      tx: Prisma.TransactionClient,
      objects: { bucket: string; storagePath: string }[],
    ) => Promise<void>
  > = [];
  function collect(
    target: Record<string, unknown>,
    field: string,
    category: string,
  ) {
    const value = target[field];
    if (typeof value !== "string" || !value.startsWith("/__pending/")) return;
    const index = tasks.length;
    if (value !== "/__pending/" + index || !files[index])
      throw Error("Missing upload");
    const file = files[index];
    tasks.push(async (tx, objects) => {
      const asset = await upload(
        await readFile(file.path),
        file.originalname,
        category,
        category,
        false,
        tx,
        objects,
      );
      target[field] = publicUrl(asset);
    });
  }
  for (const [field, category] of Object.entries(categories[model] ?? {}))
    collect(data, field, category);
  if (model === "volunteer" && Array.isArray(data.images))
    for (const image of data.images) collect(image, "src", "volunteering");
  if (files.length !== tasks.length) throw Error("Unexpected files");
  return tasks;
}
