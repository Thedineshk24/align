CREATE TYPE "public"."org_kind" AS ENUM('private', 'signup', 'demo');
--> statement-breakpoint
CREATE TABLE "org_counter" (
	"org_id" uuid PRIMARY KEY NOT NULL,
	"requirement" integer DEFAULT 0 NOT NULL,
	"change" integer DEFAULT 0 NOT NULL,
	"decision" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organization" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"kind" "org_kind" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "usage_count" (
	"key" text NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "usage_count_key_window_start_pk" PRIMARY KEY("key","window_start")
);
--> statement-breakpoint
-- Existing work moves into one organization. A new, empty installation gets none.
INSERT INTO "organization" ("id", "name", "kind") SELECT '00000000-0000-4000-8000-000000000001', 'My organization', 'private' WHERE EXISTS (SELECT 1 FROM "user");
--> statement-breakpoint
-- A new column with a default fills existing rows without an UPDATE, so the triggers that protect
-- decided changes stay on throughout. The default goes away again: new rows must name their organization.
ALTER TABLE "user" ADD COLUMN "org_id" uuid DEFAULT '00000000-0000-4000-8000-000000000001' NOT NULL;
--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "org_id" uuid DEFAULT '00000000-0000-4000-8000-000000000001' NOT NULL;
--> statement-breakpoint
ALTER TABLE "project_member" ADD COLUMN "org_id" uuid DEFAULT '00000000-0000-4000-8000-000000000001' NOT NULL;
--> statement-breakpoint
ALTER TABLE "requirement" ADD COLUMN "org_id" uuid DEFAULT '00000000-0000-4000-8000-000000000001' NOT NULL;
--> statement-breakpoint
ALTER TABLE "change_request" ADD COLUMN "org_id" uuid DEFAULT '00000000-0000-4000-8000-000000000001' NOT NULL;
--> statement-breakpoint
ALTER TABLE "decision" ADD COLUMN "org_id" uuid DEFAULT '00000000-0000-4000-8000-000000000001' NOT NULL;
--> statement-breakpoint
ALTER TABLE "user" ALTER COLUMN "org_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "project" ALTER COLUMN "org_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "project_member" ALTER COLUMN "org_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "requirement" ALTER COLUMN "org_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "change_request" ALTER COLUMN "org_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "decision" ALTER COLUMN "org_id" DROP DEFAULT;
--> statement-breakpoint
-- Numbers go on from the highest one in use.
INSERT INTO "org_counter" ("org_id", "requirement", "change", "decision")
SELECT "id",
  (SELECT coalesce(max("number"), 0) FROM "requirement"),
  (SELECT coalesce(max("number"), 0) FROM "change_request"),
  (SELECT coalesce(max("number"), 0) FROM "decision")
FROM "organization";
--> statement-breakpoint
ALTER TABLE "change_request" ALTER COLUMN "number" DROP IDENTITY;
--> statement-breakpoint
ALTER TABLE "decision" ALTER COLUMN "number" DROP IDENTITY;
--> statement-breakpoint
ALTER TABLE "requirement" ALTER COLUMN "number" DROP IDENTITY;
--> statement-breakpoint
ALTER TABLE "change_request" DROP CONSTRAINT "change_request_number_unique";
--> statement-breakpoint
ALTER TABLE "decision" DROP CONSTRAINT "decision_number_unique";
--> statement-breakpoint
ALTER TABLE "project" DROP CONSTRAINT "project_key_unique";
--> statement-breakpoint
ALTER TABLE "requirement" DROP CONSTRAINT "requirement_number_unique";
--> statement-breakpoint
ALTER TABLE "decision" DROP CONSTRAINT "decision_project_id_project_id_fk";
--> statement-breakpoint
ALTER TABLE "project" DROP CONSTRAINT "project_owner_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "project_member" DROP CONSTRAINT "project_member_project_id_project_id_fk";
--> statement-breakpoint
ALTER TABLE "project_member" DROP CONSTRAINT "project_member_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "requirement" DROP CONSTRAINT "requirement_project_id_project_id_fk";
--> statement-breakpoint
ALTER TABLE "requirement" DROP CONSTRAINT "requirement_owner_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "change_request" ADD CONSTRAINT "change_request_org_number_uq" UNIQUE("org_id","number");
--> statement-breakpoint
ALTER TABLE "decision" ADD CONSTRAINT "decision_org_number_uq" UNIQUE("org_id","number");
--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_org_key_uq" UNIQUE("org_id","key");
--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_id_org_uq" UNIQUE("id","org_id");
--> statement-breakpoint
ALTER TABLE "requirement" ADD CONSTRAINT "requirement_org_number_uq" UNIQUE("org_id","number");
--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_id_org_uq" UNIQUE("id","org_id");
--> statement-breakpoint
ALTER TABLE "org_counter" ADD CONSTRAINT "org_counter_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "change_request" ADD CONSTRAINT "change_request_project_org_fk" FOREIGN KEY ("project_id","org_id") REFERENCES "public"."project"("id","org_id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "decision" ADD CONSTRAINT "decision_project_org_fk" FOREIGN KEY ("project_id","org_id") REFERENCES "public"."project"("id","org_id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_owner_org_fk" FOREIGN KEY ("owner_id","org_id") REFERENCES "public"."user"("id","org_id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "project_member" ADD CONSTRAINT "project_member_project_org_fk" FOREIGN KEY ("project_id","org_id") REFERENCES "public"."project"("id","org_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "project_member" ADD CONSTRAINT "project_member_user_org_fk" FOREIGN KEY ("user_id","org_id") REFERENCES "public"."user"("id","org_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "requirement" ADD CONSTRAINT "requirement_project_org_fk" FOREIGN KEY ("project_id","org_id") REFERENCES "public"."project"("id","org_id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "requirement" ADD CONSTRAINT "requirement_owner_org_fk" FOREIGN KEY ("owner_id","org_id") REFERENCES "public"."user"("id","org_id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "usage_count_window_start_index" ON "usage_count" USING btree ("window_start");
--> statement-breakpoint
CREATE INDEX "user_org_id_index" ON "user" USING btree ("org_id");
