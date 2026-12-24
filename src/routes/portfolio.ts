import { Router } from "express";
import { prisma } from "../config/database.js";
export const portfolio = Router();
portfolio.get("/", async (_req, res) => {
  const published = {
    where: { published: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  } as const;
  const list = { where: published.where, orderBy: [...published.orderBy] };
  const [
    profile,
    certifications,
    volunteering,
    categories,
    projects,
    blogs,
    roles,
    education,
    interests,
    socialLinks,
  ] = await Promise.all([
    prisma.profile.findUnique({ where: { id: "main" } }),
    prisma.certification.findMany(list),
    prisma.volunteer.findMany({ ...list, include: { images: list } }),
    prisma.skillCategory.findMany({ ...list, include: { skills: list } }),
    prisma.project.findMany(list),
    prisma.blogPost.findMany(list),
    prisma.role.findMany(list),
    prisma.education.findMany(list),
    prisma.interest.findMany(list),
    prisma.socialLink.findMany(list),
  ]);
  res.json({
    profile,
    certifications,
    volunteering,
    categories,
    projects,
    blogs,
    roles,
    education,
    interests,
    socialLinks,
  });
});
