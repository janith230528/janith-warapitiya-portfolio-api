import { prisma } from "../src/config/database.js";
import { InterestKind } from "../src/generated/prisma/client.js";
import data from "./portfolio.json" with { type: "json" };

function ordered<T extends object>(items: T[]) {
  return items.map((item, sortOrder) => ({ ...item, sortOrder, published: true }));
}

try {
  const result = await prisma.$transaction(async (tx) => {
    // Mark the import in the same transaction so later seeds respect admin deletions.
    const marker = await tx.seedHistory.createMany({
      data: [{ key: "initial-portfolio" }],
      skipDuplicates: true,
    });
    if (!marker.count) return "Portfolio already imported. No changes made.";

    await tx.profile.create({ data: data.profile });
    await tx.role.createMany({ data: ordered(data.roles) });
    await tx.socialLink.createMany({ data: ordered(data.socialLinks) });
    await tx.education.createMany({ data: ordered(data.education) });
    await tx.interest.createMany({
      data: ordered(data.interests).map(item => ({
        ...item, kind: InterestKind[item.kind as keyof typeof InterestKind],
      })),
    });
    await tx.certification.createMany({ data: ordered(data.certifications) });
    for (const { images, ...entry } of ordered(data.volunteering)) {
      await tx.volunteer.create({
        data: { ...entry, images: { create: ordered(images) } },
      });
    }
    for (const { skills, ...category } of ordered(data.categories)) {
      await tx.skillCategory.create({
        data: { ...category, skills: { create: ordered(skills) } },
      });
    }
    return "Portfolio imported.";
  }, { timeout: 60000 });
  console.log(result);
} finally {
  await prisma.$disconnect();
}
