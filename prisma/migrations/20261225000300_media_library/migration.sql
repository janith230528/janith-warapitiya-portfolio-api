ALTER TABLE portfolio.media_assets ADD COLUMN "trashedAt" TIMESTAMPTZ(3), ADD COLUMN "contentHash" TEXT, ADD COLUMN "sourceHash" TEXT;
UPDATE portfolio.media_assets SET "contentHash"=substring("storagePath" from '/([0-9a-f]{64})\.[^.]+$') WHERE bucket IN ('portfolio-images','portfolio-documents');
CREATE INDEX "media_assets_bucket_contentHash_idx" ON portfolio.media_assets(bucket,"contentHash");
