CREATE TYPE "public"."change_kind" AS ENUM('baseline', 'requirement', 'design');--> statement-breakpoint
CREATE TYPE "public"."change_status" AS ENUM('draft', 'pending_review', 'accepted', 'deferred', 'withdrawn');--> statement-breakpoint
CREATE TYPE "public"."change_track" AS ENUM('lightweight', 'standard');--> statement-breakpoint
CREATE TYPE "public"."discussion_status" AS ENUM('open', 'resolved');--> statement-breakpoint
CREATE TYPE "public"."finding_status" AS ENUM('open', 'dismissed', 'converted');--> statement-breakpoint
CREATE TYPE "public"."requirement_status" AS ENUM('draft', 'agreed', 'in_development', 'done');--> statement-breakpoint
CREATE TYPE "public"."rework_category" AS ENUM('requirement_change', 'design_change', 'ambiguous_requirement', 'qa_bug_ambiguous_requirement', 'missed_communication', 'other');--> statement-breakpoint
CREATE TYPE "public"."role" AS ENUM('admin', 'product', 'ux', 'frontend', 'backend', 'qa');--> statement-breakpoint
CREATE TYPE "public"."finding_severity" AS ENUM('low', 'medium', 'high');--> statement-breakpoint
CREATE TYPE "public"."team" AS ENUM('product', 'ux', 'frontend', 'backend', 'qa');--> statement-breakpoint
CREATE TYPE "public"."work_item_relation" AS ENUM('implements', 'tests', 'related');--> statement-breakpoint
CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "acknowledgement" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"change_request_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"acknowledged_at" timestamp with time zone,
	CONSTRAINT "acknowledgement_change_request_id_user_id_unique" UNIQUE("change_request_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "ai_finding" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"review_id" uuid NOT NULL,
	"category" text NOT NULL,
	"severity" "finding_severity" NOT NULL,
	"description" text NOT NULL,
	"suggestion" text NOT NULL,
	"status" "finding_status" DEFAULT 'open' NOT NULL,
	"discussion_id" uuid
);
--> statement-breakpoint
CREATE TABLE "ai_review" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"requirement_id" uuid NOT NULL,
	"change_request_id" uuid,
	"cr_revision" integer,
	"version_id" uuid,
	"model" text NOT NULL,
	"ok" boolean NOT NULL,
	"error" text,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_review_one_subject" CHECK (("ai_review"."change_request_id" is null) <> ("ai_review"."version_id" is null))
);
--> statement-breakpoint
CREATE TABLE "audit_event" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "audit_event_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"project_id" uuid,
	"actor_id" text,
	"entity_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"action" text NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "change_impact" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"change_request_id" uuid NOT NULL,
	"team" "team" NOT NULL,
	"author_id" text NOT NULL,
	"summary" text NOT NULL,
	"estimated_hours" numeric(6, 1),
	"cr_revision" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "change_impact_change_request_id_team_unique" UNIQUE("change_request_id","team"),
	CONSTRAINT "change_impact_hours_nonneg" CHECK ("change_impact"."estimated_hours" is null or "change_impact"."estimated_hours" >= 0)
);
--> statement-breakpoint
CREATE TABLE "change_request" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" integer GENERATED ALWAYS AS IDENTITY (sequence name "change_request_number_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"project_id" uuid NOT NULL,
	"requirement_id" uuid NOT NULL,
	"kind" "change_kind" NOT NULL,
	"track" "change_track" DEFAULT 'standard' NOT NULL,
	"status" "change_status" DEFAULT 'draft' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"base_version_id" uuid,
	"title" text NOT NULL,
	"business_rule" text NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"acceptance_criteria" jsonb NOT NULL,
	"design_refs" jsonb NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"affected_teams" "team"[] DEFAULT '{}' NOT NULL,
	"author_id" text NOT NULL,
	"after_dev_start" boolean,
	"submitted_at" timestamp with time zone,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"decision_reason" text,
	"resulting_version_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "change_request_number_unique" UNIQUE("number"),
	CONSTRAINT "change_request_id_req_uq" UNIQUE("id","requirement_id"),
	CONSTRAINT "change_request_baseline_has_no_base" CHECK (("change_request"."kind" = 'baseline') = ("change_request"."base_version_id" is null)),
	CONSTRAINT "change_request_accepted_has_version" CHECK (("change_request"."status" = 'accepted') = ("change_request"."resulting_version_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "change_request_work_item" (
	"change_request_id" uuid NOT NULL,
	"work_item_id" uuid NOT NULL,
	"requirement_id" uuid NOT NULL,
	CONSTRAINT "change_request_work_item_change_request_id_work_item_id_pk" PRIMARY KEY("change_request_id","work_item_id")
);
--> statement-breakpoint
CREATE TABLE "decision" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" integer GENERATED ALWAYS AS IDENTITY (sequence name "decision_number_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"project_id" uuid NOT NULL,
	"description" text NOT NULL,
	"reason" text NOT NULL,
	"owner_id" text NOT NULL,
	"discussion_id" uuid,
	"change_request_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "decision_number_unique" UNIQUE("number")
);
--> statement-breakpoint
CREATE TABLE "decision_requirement" (
	"decision_id" uuid NOT NULL,
	"requirement_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	CONSTRAINT "decision_requirement_decision_id_requirement_id_pk" PRIMARY KEY("decision_id","requirement_id")
);
--> statement-breakpoint
CREATE TABLE "discussion" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"requirement_id" uuid NOT NULL,
	"version" integer,
	"author_id" text NOT NULL,
	"body" text NOT NULL,
	"assignee_id" text,
	"status" "discussion_status" DEFAULT 'open' NOT NULL,
	"resolved_by" text,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "discussion_reply" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"discussion_id" uuid NOT NULL,
	"author_id" text NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "feature" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "feature_project_id_name_unique" UNIQUE("project_id","name"),
	CONSTRAINT "feature_id_project_uq" UNIQUE("id","project_id")
);
--> statement-breakpoint
CREATE TABLE "notification" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"href" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"read_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "project" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" varchar(10) NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"owner_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "project_member" (
	"project_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_member_project_id_user_id_pk" PRIMARY KEY("project_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "rate_limit" (
	"id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"count" integer NOT NULL,
	"last_request" bigint NOT NULL,
	CONSTRAINT "rate_limit_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "requirement" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" integer GENERATED ALWAYS AS IDENTITY (sequence name "requirement_number_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"project_id" uuid NOT NULL,
	"feature_id" uuid NOT NULL,
	"owner_id" text NOT NULL,
	"status" "requirement_status" DEFAULT 'draft' NOT NULL,
	"current_version_id" uuid,
	"dev_started_at" timestamp with time zone,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "requirement_number_unique" UNIQUE("number"),
	CONSTRAINT "requirement_id_project_uq" UNIQUE("id","project_id"),
	CONSTRAINT "requirement_agreed_has_version" CHECK ("requirement"."status" = 'draft' or "requirement"."current_version_id" is not null)
);
--> statement-breakpoint
CREATE TABLE "requirement_dependency" (
	"project_id" uuid NOT NULL,
	"requirement_id" uuid NOT NULL,
	"depends_on_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "requirement_dependency_requirement_id_depends_on_id_pk" PRIMARY KEY("requirement_id","depends_on_id"),
	CONSTRAINT "requirement_dependency_not_self" CHECK ("requirement_dependency"."requirement_id" <> "requirement_dependency"."depends_on_id")
);
--> statement-breakpoint
CREATE TABLE "requirement_stakeholder" (
	"requirement_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "requirement_stakeholder_requirement_id_user_id_pk" PRIMARY KEY("requirement_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "requirement_version" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"requirement_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"title" text NOT NULL,
	"business_rule" text NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"acceptance_criteria" jsonb NOT NULL,
	"design_refs" jsonb NOT NULL,
	"change_request_id" uuid NOT NULL,
	"accepted_by" text NOT NULL,
	"accepted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "requirement_version_requirement_id_version_unique" UNIQUE("requirement_id","version"),
	CONSTRAINT "requirement_version_id_req_uq" UNIQUE("id","requirement_id"),
	CONSTRAINT "requirement_version_change_request_id_unique" UNIQUE("change_request_id"),
	CONSTRAINT "requirement_version_positive" CHECK ("requirement_version"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "rework_incident" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"feature_id" uuid NOT NULL,
	"requirement_id" uuid,
	"category" "rework_category" NOT NULL,
	"team" "team" NOT NULL,
	"description" text NOT NULL,
	"reason" text NOT NULL,
	"hours" numeric(6, 1) NOT NULL,
	"occurred_on" date NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rework_incident_hours_positive" CHECK ("rework_incident"."hours" > 0)
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "user_role" (
	"user_id" text NOT NULL,
	"role" "role" NOT NULL,
	CONSTRAINT "user_role_user_id_role_pk" PRIMARY KEY("user_id","role")
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "work_item_ref" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"requirement_id" uuid NOT NULL,
	"ado_id" integer NOT NULL,
	"url" text NOT NULL,
	"relation" "work_item_relation" DEFAULT 'implements' NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"type" text DEFAULT '' NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "work_item_ref_requirement_id_ado_id_unique" UNIQUE("requirement_id","ado_id"),
	CONSTRAINT "work_item_ref_id_req_uq" UNIQUE("id","requirement_id"),
	CONSTRAINT "work_item_ref_ado_id_positive" CHECK ("work_item_ref"."ado_id" > 0)
);
--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acknowledgement" ADD CONSTRAINT "acknowledgement_change_request_id_change_request_id_fk" FOREIGN KEY ("change_request_id") REFERENCES "public"."change_request"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acknowledgement" ADD CONSTRAINT "acknowledgement_version_id_requirement_version_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."requirement_version"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acknowledgement" ADD CONSTRAINT "acknowledgement_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_finding" ADD CONSTRAINT "ai_finding_review_id_ai_review_id_fk" FOREIGN KEY ("review_id") REFERENCES "public"."ai_review"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_finding" ADD CONSTRAINT "ai_finding_discussion_id_discussion_id_fk" FOREIGN KEY ("discussion_id") REFERENCES "public"."discussion"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_review" ADD CONSTRAINT "ai_review_requirement_id_requirement_id_fk" FOREIGN KEY ("requirement_id") REFERENCES "public"."requirement"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_review" ADD CONSTRAINT "ai_review_change_request_id_change_request_id_fk" FOREIGN KEY ("change_request_id") REFERENCES "public"."change_request"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_review" ADD CONSTRAINT "ai_review_version_id_requirement_version_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."requirement_version"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_review" ADD CONSTRAINT "ai_review_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_event" ADD CONSTRAINT "audit_event_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_event" ADD CONSTRAINT "audit_event_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change_impact" ADD CONSTRAINT "change_impact_change_request_id_change_request_id_fk" FOREIGN KEY ("change_request_id") REFERENCES "public"."change_request"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change_impact" ADD CONSTRAINT "change_impact_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change_request" ADD CONSTRAINT "change_request_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change_request" ADD CONSTRAINT "change_request_decided_by_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change_request" ADD CONSTRAINT "change_request_requirement_id_project_id_requirement_id_project_id_fk" FOREIGN KEY ("requirement_id","project_id") REFERENCES "public"."requirement"("id","project_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change_request" ADD CONSTRAINT "change_request_base_version_fk" FOREIGN KEY ("base_version_id","requirement_id") REFERENCES "public"."requirement_version"("id","requirement_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change_request" ADD CONSTRAINT "change_request_resulting_version_fk" FOREIGN KEY ("resulting_version_id","requirement_id") REFERENCES "public"."requirement_version"("id","requirement_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change_request_work_item" ADD CONSTRAINT "change_request_work_item_change_request_id_requirement_id_change_request_id_requirement_id_fk" FOREIGN KEY ("change_request_id","requirement_id") REFERENCES "public"."change_request"("id","requirement_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change_request_work_item" ADD CONSTRAINT "change_request_work_item_work_item_id_requirement_id_work_item_ref_id_requirement_id_fk" FOREIGN KEY ("work_item_id","requirement_id") REFERENCES "public"."work_item_ref"("id","requirement_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decision" ADD CONSTRAINT "decision_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decision" ADD CONSTRAINT "decision_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decision" ADD CONSTRAINT "decision_discussion_id_discussion_id_fk" FOREIGN KEY ("discussion_id") REFERENCES "public"."discussion"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decision" ADD CONSTRAINT "decision_change_request_id_change_request_id_fk" FOREIGN KEY ("change_request_id") REFERENCES "public"."change_request"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decision_requirement" ADD CONSTRAINT "decision_requirement_decision_id_decision_id_fk" FOREIGN KEY ("decision_id") REFERENCES "public"."decision"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decision_requirement" ADD CONSTRAINT "decision_requirement_requirement_id_project_id_requirement_id_project_id_fk" FOREIGN KEY ("requirement_id","project_id") REFERENCES "public"."requirement"("id","project_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discussion" ADD CONSTRAINT "discussion_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discussion" ADD CONSTRAINT "discussion_assignee_id_user_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discussion" ADD CONSTRAINT "discussion_resolved_by_user_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discussion" ADD CONSTRAINT "discussion_requirement_id_project_id_requirement_id_project_id_fk" FOREIGN KEY ("requirement_id","project_id") REFERENCES "public"."requirement"("id","project_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discussion_reply" ADD CONSTRAINT "discussion_reply_discussion_id_discussion_id_fk" FOREIGN KEY ("discussion_id") REFERENCES "public"."discussion"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discussion_reply" ADD CONSTRAINT "discussion_reply_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feature" ADD CONSTRAINT "feature_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_member" ADD CONSTRAINT "project_member_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_member" ADD CONSTRAINT "project_member_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement" ADD CONSTRAINT "requirement_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement" ADD CONSTRAINT "requirement_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement" ADD CONSTRAINT "requirement_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement" ADD CONSTRAINT "requirement_feature_id_project_id_feature_id_project_id_fk" FOREIGN KEY ("feature_id","project_id") REFERENCES "public"."feature"("id","project_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement" ADD CONSTRAINT "requirement_current_version_fk" FOREIGN KEY ("current_version_id","id") REFERENCES "public"."requirement_version"("id","requirement_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement_dependency" ADD CONSTRAINT "requirement_dependency_requirement_id_project_id_requirement_id_project_id_fk" FOREIGN KEY ("requirement_id","project_id") REFERENCES "public"."requirement"("id","project_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement_dependency" ADD CONSTRAINT "requirement_dependency_depends_on_id_project_id_requirement_id_project_id_fk" FOREIGN KEY ("depends_on_id","project_id") REFERENCES "public"."requirement"("id","project_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement_stakeholder" ADD CONSTRAINT "requirement_stakeholder_requirement_id_requirement_id_fk" FOREIGN KEY ("requirement_id") REFERENCES "public"."requirement"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement_stakeholder" ADD CONSTRAINT "requirement_stakeholder_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement_version" ADD CONSTRAINT "requirement_version_requirement_id_requirement_id_fk" FOREIGN KEY ("requirement_id") REFERENCES "public"."requirement"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement_version" ADD CONSTRAINT "requirement_version_accepted_by_user_id_fk" FOREIGN KEY ("accepted_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement_version" ADD CONSTRAINT "requirement_version_change_request_fk" FOREIGN KEY ("change_request_id","requirement_id") REFERENCES "public"."change_request"("id","requirement_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rework_incident" ADD CONSTRAINT "rework_incident_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rework_incident" ADD CONSTRAINT "rework_incident_feature_id_project_id_feature_id_project_id_fk" FOREIGN KEY ("feature_id","project_id") REFERENCES "public"."feature"("id","project_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rework_incident" ADD CONSTRAINT "rework_incident_requirement_id_project_id_requirement_id_project_id_fk" FOREIGN KEY ("requirement_id","project_id") REFERENCES "public"."requirement"("id","project_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_role" ADD CONSTRAINT "user_role_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_item_ref" ADD CONSTRAINT "work_item_ref_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_item_ref" ADD CONSTRAINT "work_item_ref_requirement_id_project_id_requirement_id_project_id_fk" FOREIGN KEY ("requirement_id","project_id") REFERENCES "public"."requirement"("id","project_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "acknowledgement_user_id_acknowledged_at_index" ON "acknowledgement" USING btree ("user_id","acknowledged_at");--> statement-breakpoint
CREATE INDEX "ai_review_requirement_id_created_at_index" ON "ai_review" USING btree ("requirement_id","created_at");--> statement-breakpoint
CREATE INDEX "audit_event_entity_type_entity_id_index" ON "audit_event" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "change_request_one_open_per_requirement" ON "change_request" USING btree ("requirement_id") WHERE "change_request"."status" in ('draft', 'pending_review');--> statement-breakpoint
CREATE INDEX "change_request_project_id_status_index" ON "change_request" USING btree ("project_id","status");--> statement-breakpoint
CREATE INDEX "discussion_requirement_id_index" ON "discussion" USING btree ("requirement_id");--> statement-breakpoint
CREATE INDEX "notification_user_id_read_at_index" ON "notification" USING btree ("user_id","read_at");--> statement-breakpoint
CREATE INDEX "project_member_user_id_index" ON "project_member" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "requirement_feature_id_index" ON "requirement" USING btree ("feature_id");--> statement-breakpoint
CREATE INDEX "requirement_stakeholder_user_id_index" ON "requirement_stakeholder" USING btree ("user_id");