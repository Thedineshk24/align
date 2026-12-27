-- Row-level security without any policy: whoever reaches the database without being its owner sees no rows. Some
-- hosts, AWS Amplify among them, give it a public address. The app connects as the owner, whom this does not limit.
ALTER TABLE "account" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "acknowledgement" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ai_finding" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ai_review" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "audit_event" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "change_impact" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "change_request" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "change_request_work_item" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "decision" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "decision_requirement" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "discussion" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "discussion_reply" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "feature" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "notification" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "org_counter" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "organization" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "project" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "project_member" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "rate_limit" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "requirement" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "requirement_dependency" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "requirement_stakeholder" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "requirement_version" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "rework_incident" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "session" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "usage_count" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "user" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "user_role" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "verification" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "work_item_ref" ENABLE ROW LEVEL SECURITY;
