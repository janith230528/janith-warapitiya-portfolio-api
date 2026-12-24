CREATE TABLE "portfolio"."media_assets" (
"id" UUID PRIMARY KEY, "bucket" TEXT NOT NULL, "storagePath" TEXT NOT NULL,
"fileName" TEXT NOT NULL, "mimeType" TEXT NOT NULL, "fileSize" INTEGER NOT NULL,
"category" TEXT NOT NULL, "altText" TEXT, "width" INTEGER, "height" INTEGER,
"createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
"updatedAt" TIMESTAMPTZ(3) NOT NULL,
UNIQUE ("bucket","storagePath")
);
