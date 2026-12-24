import { readFile, realpath } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { prisma } from "../config/database.js";
import { setup, upload, publicUrl } from "../routes/media.js";
const root = await realpath(
  process.argv[2] || "../janith-warapitiya-Portfolio/public",
);
const apply = process.argv.includes("--apply");
const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 70);
const plan = new Map<
  string,
  { category: string; folder: string; file: string }
>();
async function add(src: string | null, category: string, group = "") {
  if (!src?.startsWith("/")) return;
  const file = await realpath(
    path.resolve(root, decodeURIComponent(src.slice(1))),
  );
  if (!file.startsWith(root + path.sep)) throw Error("Outside public folder");
  plan.set(src, {
    category,
    folder: group ? category + "/" + slug(group) : category,
    file,
  });
}
try {
  const profile = await prisma.profile.findUniqueOrThrow({
    where: { id: "main" },
  });
  await add(profile.portrait, "profile");
  await add(profile.logo, "branding");
  await add(profile.background, "branding");
  if (profile.cvUrl !== "/cv.pdf") await add(profile.cvUrl, "cv");
  for (const s of await prisma.skill.findMany({ include: { category: true } }))
    await add(s.src, "technologies", s.category.title);
  for (const v of await prisma.volunteerImage.findMany({
    include: { volunteer: true },
  }))
    await add(v.src, "volunteering", v.volunteer.organization);
  for (const c of await prisma.certification.findMany()) {
    await add(c.pdf, "certificates", c.issuer);
    await add(
      c.preview,
      c.pdf ? "certifications/previews" : "certifications/badges",
    );
  }
  for (const p of await prisma.project.findMany())
    await add(p.image, "projects");
  for (const b of await prisma.blogPost.findMany()) await add(b.image, "blogs");
  console.log(plan.size, "referenced local assets");
  if (apply) await setup();
  const replacements = new Map<string, string>();
  const queue = Array.from(plan);
  while (queue.length) {
    await Promise.all(
      queue.splice(0, 4).map(async ([src, { file, category, folder }]) => {
        let buffer = await readFile(file);
        if (file.endsWith(".svg"))
          buffer = await sharp(buffer, { density: 192 })
            .resize(512)
            .png()
            .toBuffer();
        if (!apply) return;
        const asset = await upload(
          buffer,
          path.basename(file),
          category,
          folder,
          true,
        );
        replacements.set(src, publicUrl(asset)!);
        console.log(replacements.size, "verified");
      }),
    );
  }
  if (apply && replacements.size) {
    // Only rewrite columns whose value still matches the source at migration time.
    const fields = [
      ["profiles", "portrait"],
      ["profiles", "background"],
      ["profiles", "logo"],
      ["profiles", "cvUrl"],
      ["skills", "src"],
      ["volunteer_images", "src"],
      ["certifications", "preview"],
      ["certifications", "pdf"],
      ["projects", "image"],
      ["blog_posts", "image"],
    ];
    const json = JSON.stringify(Object.fromEntries(replacements));
    await prisma.$transaction(
      fields.map(([table, column]) =>
        prisma.$executeRawUnsafe(
          'UPDATE portfolio."' +
            table +
            '" AS t SET "' +
            column +
            '"=m.value, "updatedAt"=now() FROM jsonb_each_text($1::jsonb) m WHERE t."' +
            column +
            '"=m.key',
          json,
        ),
      ),
      { timeout: 60000 },
    );
    console.log("References updated");
  }
} catch (e) {
  console.error(
    e instanceof Error &&
      /^(Storage|Cannot|Unexpected|Public|Choose|Invalid|File|Incomplete)/.test(
        e.message,
      )
      ? e.message
      : "Migration interrupted",
  );
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
