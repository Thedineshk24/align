ALTER TABLE "work_item_ref" DROP CONSTRAINT "work_item_ref_requirement_id_ado_id_unique";--> statement-breakpoint
ALTER TABLE "work_item_ref" ADD COLUMN "org" text DEFAULT '' NOT NULL;--> statement-breakpoint
-- Existing links: the organisation is in the address (same rule as adoOrganisation in src/lib/urls.ts).
UPDATE "work_item_ref" SET "org" = coalesce(
  substring(lower("url") from '^https://([^/]+)\.visualstudio\.com(?:[:/]|$)'),
  substring(lower("url") from '^https://[^/]+/([^/?#]+)'),
  '');--> statement-breakpoint
ALTER TABLE "work_item_ref" ADD CONSTRAINT "work_item_ref_req_org_ado_uq" UNIQUE("requirement_id","org","ado_id");