import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  type PgTableExtraConfigValue,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => ts("created_at").notNull().defaultNow();

// ---------------------------------------------------------------------------
// Organizations: everyone and everything belongs to exactly one
// ---------------------------------------------------------------------------

/** private: a company's own installation. signup: made on the public sign-up page. demo: a visitor's sample copy. */
export const ORG_KINDS = ["private", "signup", "demo"] as const;
export type OrgKind = (typeof ORG_KINDS)[number];
export const orgKindEnum = pgEnum("org_kind", ORG_KINDS);

export const organization = pgTable("organization", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  kind: orgKindEnum("kind").notNull(),
  createdAt: createdAt(),
});

/** The last number given out in each organization: every one starts at REQ-1, CR-1 and decision 1. */
export const orgCounter = pgTable("org_counter", {
  orgId: uuid("org_id").primaryKey().references(() => organization.id),
  requirement: integer("requirement").notNull().default(0),
  change: integer("change").notNull().default(0),
  decision: integer("decision").notNull().default(0),
});

/** Hourly and daily limits on what strangers can use up. Sign-in has its own table, which Better Auth clears after minutes. */
export const usageCount = pgTable(
  "usage_count",
  {
    key: text("key").notNull(),
    windowStart: ts("window_start").notNull(),
    count: integer("count").notNull(),
  },
  (t) => [primaryKey({ columns: [t.key, t.windowStart] }), index().on(t.windowStart)],
);

const orgId = () => uuid("org_id").notNull().references(() => organization.id);

// ---------------------------------------------------------------------------
// Better Auth core tables (names/columns follow Better Auth's default schema)
// ---------------------------------------------------------------------------

export const user = pgTable(
  "user",
  {
    id: text("id").primaryKey(),
    /** Ours, not Better Auth's. */
    orgId: orgId(),
    name: text("name").notNull(),
    email: text("email").notNull().unique(),
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text("image"),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [unique("user_id_org_uq").on(t.id, t.orgId), index().on(t.orgId)],
);

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: ts("expires_at").notNull(),
  token: text("token").notNull().unique(),
  createdAt: createdAt(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
});

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: ts("access_token_expires_at"),
  refreshTokenExpiresAt: ts("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: createdAt(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: ts("expires_at").notNull(),
  createdAt: createdAt(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const rateLimit = pgTable("rate_limit", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------

export const ROLES = ["admin", "product", "ux", "frontend", "backend", "qa"] as const;
export const TEAMS = ["product", "ux", "frontend", "backend", "qa"] as const;
export type Role = (typeof ROLES)[number];
export type Team = (typeof TEAMS)[number];

export const roleEnum = pgEnum("role", ROLES);
export const teamEnum = pgEnum("team", TEAMS);
export const requirementStatusEnum = pgEnum("requirement_status", [
  "draft",
  "agreed",
  "in_development",
  "done",
]);
export const crKindEnum = pgEnum("change_kind", ["baseline", "requirement", "design"]);
export const crTrackEnum = pgEnum("change_track", ["lightweight", "standard"]);
export const crStatusEnum = pgEnum("change_status", [
  "draft",
  "pending_review",
  "accepted",
  "deferred",
  "withdrawn",
]);
export const workItemRelationEnum = pgEnum("work_item_relation", ["implements", "tests", "related"]);
export const discussionStatusEnum = pgEnum("discussion_status", ["open", "resolved"]);
export const severityEnum = pgEnum("finding_severity", ["low", "medium", "high"]);
export const findingStatusEnum = pgEnum("finding_status", ["open", "dismissed", "converted"]);
export const reworkCategoryEnum = pgEnum("rework_category", [
  "requirement_change",
  "design_change",
  "ambiguous_requirement",
  "qa_bug_ambiguous_requirement",
  "missed_communication",
  "other",
]);

// Snapshot shapes stored inside versions / change requests. `id` is stable
// across edits so diffs can distinguish "modified" from "removed + added".
export type Criterion = { id: string; text: string };
export type DesignRef = {
  id: string;
  url: string;
  label: string;
  /** Agreed version or name in whichever tool the link opens. The key predates non-Figma links and is stored in immutable versions. */
  figmaVersion?: string;
  screenshotUrl?: string;
  note?: string;
};

// ---------------------------------------------------------------------------
// People and projects
// ---------------------------------------------------------------------------

export const userRole = pgTable(
  "user_role",
  {
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    role: roleEnum("role").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.role] })],
);

export const project = pgTable(
  "project",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: orgId(),
    key: varchar("key", { length: 10 }).notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    ownerId: text("owner_id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("project_org_key_uq").on(t.orgId, t.key),
    unique("project_id_org_uq").on(t.id, t.orgId),
    // the owner belongs to the same organization
    foreignKey({ name: "project_owner_org_fk", columns: [t.ownerId, t.orgId], foreignColumns: [user.id, user.orgId] }),
  ],
);

export const projectMember = pgTable(
  "project_member",
  {
    projectId: uuid("project_id").notNull(),
    userId: text("user_id").notNull(),
    orgId: uuid("org_id").notNull(),
    addedAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.projectId, t.userId] }),
    index().on(t.userId),
    // one organization on both sides
    foreignKey({ name: "project_member_project_org_fk", columns: [t.projectId, t.orgId], foreignColumns: [project.id, project.orgId] }).onDelete("cascade"),
    foreignKey({ name: "project_member_user_org_fk", columns: [t.userId, t.orgId], foreignColumns: [user.id, user.orgId] }).onDelete("cascade"),
  ],
);

export const feature = pgTable(
  "feature",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id").notNull().references(() => project.id),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    createdAt: createdAt(),
  },
  (t) => [unique().on(t.projectId, t.name), unique("feature_id_project_uq").on(t.id, t.projectId)],
);

// ---------------------------------------------------------------------------
// Requirements and immutable versions
// ---------------------------------------------------------------------------

export const requirement = pgTable(
  "requirement",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id").notNull(),
    /** From nextNumber(). */
    number: integer("number").notNull(),
    projectId: uuid("project_id").notNull(),
    featureId: uuid("feature_id").notNull(),
    ownerId: text("owner_id").notNull(),
    status: requirementStatusEnum("status").notNull().default("draft"),
    currentVersionId: uuid("current_version_id"),
    devStartedAt: ts("dev_started_at"),
    createdBy: text("created_by").notNull().references(() => user.id),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t): PgTableExtraConfigValue[] => [
    unique("requirement_org_number_uq").on(t.orgId, t.number),
    unique("requirement_id_project_uq").on(t.id, t.projectId),
    foreignKey({ name: "requirement_project_org_fk", columns: [t.projectId, t.orgId], foreignColumns: [project.id, project.orgId] }),
    foreignKey({ name: "requirement_owner_org_fk", columns: [t.ownerId, t.orgId], foreignColumns: [user.id, user.orgId] }),
    foreignKey({ columns: [t.featureId, t.projectId], foreignColumns: [feature.id, feature.projectId] }),
    // current version must belong to this requirement
    foreignKey({
      name: "requirement_current_version_fk",
      columns: [t.currentVersionId, t.id],
      foreignColumns: [requirementVersion.id, requirementVersion.requirementId],
    }),
    check("requirement_agreed_has_version", sql`${t.status} = 'draft' or ${t.currentVersionId} is not null`),
    index().on(t.featureId),
  ],
);

export const requirementVersion = pgTable(
  "requirement_version",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requirementId: uuid("requirement_id").notNull().references((): AnyPgColumn => requirement.id),
    version: integer("version").notNull(),
    title: text("title").notNull(),
    businessRule: text("business_rule").notNull(),
    notes: text("notes").notNull().default(""),
    acceptanceCriteria: jsonb("acceptance_criteria").$type<Criterion[]>().notNull(),
    designRefs: jsonb("design_refs").$type<DesignRef[]>().notNull(),
    changeRequestId: uuid("change_request_id").notNull(),
    acceptedBy: text("accepted_by").notNull().references(() => user.id),
    acceptedAt: ts("accepted_at").notNull().defaultNow(),
  },
  (t): PgTableExtraConfigValue[] => [
    unique().on(t.requirementId, t.version),
    unique("requirement_version_id_req_uq").on(t.id, t.requirementId),
    unique().on(t.changeRequestId),
    foreignKey({
      name: "requirement_version_change_request_fk",
      columns: [t.changeRequestId, t.requirementId],
      foreignColumns: [changeRequest.id, changeRequest.requirementId],
    }),
    check("requirement_version_positive", sql`${t.version} >= 1`),
  ],
);

export const requirementStakeholder = pgTable(
  "requirement_stakeholder",
  {
    requirementId: uuid("requirement_id").notNull().references(() => requirement.id),
    userId: text("user_id").notNull().references(() => user.id),
    addedAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.requirementId, t.userId] }), index().on(t.userId)],
);

export const requirementDependency = pgTable(
  "requirement_dependency",
  {
    projectId: uuid("project_id").notNull(),
    requirementId: uuid("requirement_id").notNull(),
    dependsOnId: uuid("depends_on_id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.requirementId, t.dependsOnId] }),
    foreignKey({ columns: [t.requirementId, t.projectId], foreignColumns: [requirement.id, requirement.projectId] }),
    foreignKey({ columns: [t.dependsOnId, t.projectId], foreignColumns: [requirement.id, requirement.projectId] }),
    check("requirement_dependency_not_self", sql`${t.requirementId} <> ${t.dependsOnId}`),
  ],
);

// ---------------------------------------------------------------------------
// Change requests (also used for the initial baseline)
// ---------------------------------------------------------------------------

export const changeRequest = pgTable(
  "change_request",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id").notNull(),
    /** From nextNumber(). */
    number: integer("number").notNull(),
    projectId: uuid("project_id").notNull(),
    requirementId: uuid("requirement_id").notNull(),
    kind: crKindEnum("kind").notNull(),
    track: crTrackEnum("track").notNull().default("standard"),
    status: crStatusEnum("status").notNull().default("draft"),
    revision: integer("revision").notNull().default(1),
    baseVersionId: uuid("base_version_id"),
    title: text("title").notNull(),
    businessRule: text("business_rule").notNull(),
    notes: text("notes").notNull().default(""),
    acceptanceCriteria: jsonb("acceptance_criteria").$type<Criterion[]>().notNull(),
    designRefs: jsonb("design_refs").$type<DesignRef[]>().notNull(),
    reason: text("reason").notNull().default(""),
    affectedTeams: teamEnum("affected_teams").array().notNull().default(sql`'{}'`),
    authorId: text("author_id").notNull().references(() => user.id),
    afterDevStart: boolean("after_dev_start"),
    submittedAt: ts("submitted_at"),
    decidedBy: text("decided_by").references(() => user.id),
    decidedAt: ts("decided_at"),
    decisionReason: text("decision_reason"),
    resultingVersionId: uuid("resulting_version_id"),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t): PgTableExtraConfigValue[] => [
    unique("change_request_org_number_uq").on(t.orgId, t.number),
    unique("change_request_id_req_uq").on(t.id, t.requirementId),
    foreignKey({ name: "change_request_project_org_fk", columns: [t.projectId, t.orgId], foreignColumns: [project.id, project.orgId] }),
    foreignKey({ columns: [t.requirementId, t.projectId], foreignColumns: [requirement.id, requirement.projectId] }),
    foreignKey({
      name: "change_request_base_version_fk",
      columns: [t.baseVersionId, t.requirementId],
      foreignColumns: [requirementVersion.id, requirementVersion.requirementId],
    }),
    foreignKey({
      name: "change_request_resulting_version_fk",
      columns: [t.resultingVersionId, t.requirementId],
      foreignColumns: [requirementVersion.id, requirementVersion.requirementId],
    }),
    check("change_request_baseline_has_no_base", sql`(${t.kind} = 'baseline') = (${t.baseVersionId} is null)`),
    check(
      "change_request_accepted_has_version",
      sql`(${t.status} = 'accepted') = (${t.resultingVersionId} is not null)`,
    ),
    // ponytail: one open proposal per requirement; collaborators edit the same one
    // instead of racing full snapshots that would silently revert each other.
    uniqueIndex("change_request_one_open_per_requirement")
      .on(t.requirementId)
      .where(sql`${t.status} in ('draft', 'pending_review')`),
    index().on(t.projectId, t.status),
  ],
);

export const changeImpact = pgTable(
  "change_impact",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    changeRequestId: uuid("change_request_id")
      .notNull()
      .references(() => changeRequest.id, { onDelete: "cascade" }),
    team: teamEnum("team").notNull(),
    authorId: text("author_id").notNull().references(() => user.id),
    summary: text("summary").notNull(),
    estimatedHours: numeric("estimated_hours", { precision: 6, scale: 1, mode: "number" }),
    crRevision: integer("cr_revision").notNull(),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    unique().on(t.changeRequestId, t.team),
    check("change_impact_hours_nonneg", sql`${t.estimatedHours} is null or ${t.estimatedHours} >= 0`),
  ],
);

// ---------------------------------------------------------------------------
// Azure DevOps references
// ---------------------------------------------------------------------------

export const workItemRef = pgTable(
  "work_item_ref",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id").notNull(),
    requirementId: uuid("requirement_id").notNull(),
    adoId: integer("ado_id").notNull(),
    /** Azure DevOps organisation: work item numbers are only unique within one. */
    org: text("org").notNull().default(""),
    url: text("url").notNull(),
    relation: workItemRelationEnum("relation").notNull().default("implements"),
    title: text("title").notNull().default(""),
    type: text("type").notNull().default(""),
    createdBy: text("created_by").notNull().references(() => user.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique("work_item_ref_req_org_ado_uq").on(t.requirementId, t.org, t.adoId),
    unique("work_item_ref_id_req_uq").on(t.id, t.requirementId),
    foreignKey({ columns: [t.requirementId, t.projectId], foreignColumns: [requirement.id, requirement.projectId] }),
    check("work_item_ref_ado_id_positive", sql`${t.adoId} > 0`),
  ],
);

export const changeRequestWorkItem = pgTable(
  "change_request_work_item",
  {
    changeRequestId: uuid("change_request_id").notNull(),
    workItemId: uuid("work_item_id").notNull(),
    requirementId: uuid("requirement_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.changeRequestId, t.workItemId] }),
    foreignKey({
      columns: [t.changeRequestId, t.requirementId],
      foreignColumns: [changeRequest.id, changeRequest.requirementId],
    }).onDelete("cascade"),
    foreignKey({
      columns: [t.workItemId, t.requirementId],
      foreignColumns: [workItemRef.id, workItemRef.requirementId],
    }),
  ],
);

// ---------------------------------------------------------------------------
// Acknowledgements and notifications
// ---------------------------------------------------------------------------

export const acknowledgement = pgTable(
  "acknowledgement",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    changeRequestId: uuid("change_request_id").notNull().references(() => changeRequest.id),
    versionId: uuid("version_id").notNull().references(() => requirementVersion.id),
    userId: text("user_id").notNull().references(() => user.id),
    assignedAt: createdAt(),
    acknowledgedAt: ts("acknowledged_at"),
  },
  (t) => [unique().on(t.changeRequestId, t.userId), index().on(t.userId, t.acknowledgedAt)],
);

export const notification = pgTable(
  "notification",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    href: text("href").notNull(),
    createdAt: createdAt(),
    readAt: ts("read_at"),
  },
  (t) => [index().on(t.userId, t.readAt)],
);

// ---------------------------------------------------------------------------
// Discussions and decisions
// ---------------------------------------------------------------------------

export const discussion = pgTable(
  "discussion",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id").notNull(),
    requirementId: uuid("requirement_id").notNull(),
    version: integer("version"),
    authorId: text("author_id").notNull().references(() => user.id),
    body: text("body").notNull(),
    assigneeId: text("assignee_id").references(() => user.id),
    status: discussionStatusEnum("status").notNull().default("open"),
    resolvedBy: text("resolved_by").references(() => user.id),
    resolvedAt: ts("resolved_at"),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({ columns: [t.requirementId, t.projectId], foreignColumns: [requirement.id, requirement.projectId] }),
    index().on(t.requirementId),
  ],
);

export const discussionReply = pgTable("discussion_reply", {
  id: uuid("id").primaryKey().defaultRandom(),
  discussionId: uuid("discussion_id")
    .notNull()
    .references(() => discussion.id, { onDelete: "cascade" }),
  authorId: text("author_id").notNull().references(() => user.id),
  body: text("body").notNull(),
  createdAt: createdAt(),
});

export const decision = pgTable(
  "decision",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id").notNull(),
    /** From nextNumber(). */
    number: integer("number").notNull(),
    projectId: uuid("project_id").notNull(),
    description: text("description").notNull(),
    reason: text("reason").notNull(),
    ownerId: text("owner_id").notNull().references(() => user.id),
    discussionId: uuid("discussion_id").references(() => discussion.id),
    changeRequestId: uuid("change_request_id").references(() => changeRequest.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique("decision_org_number_uq").on(t.orgId, t.number),
    foreignKey({ name: "decision_project_org_fk", columns: [t.projectId, t.orgId], foreignColumns: [project.id, project.orgId] }),
  ],
);

export const decisionRequirement = pgTable(
  "decision_requirement",
  {
    decisionId: uuid("decision_id")
      .notNull()
      .references(() => decision.id, { onDelete: "cascade" }),
    requirementId: uuid("requirement_id").notNull(),
    projectId: uuid("project_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.decisionId, t.requirementId] }),
    foreignKey({ columns: [t.requirementId, t.projectId], foreignColumns: [requirement.id, requirement.projectId] }),
  ],
);

// ---------------------------------------------------------------------------
// AI review
// ---------------------------------------------------------------------------

export const aiReview = pgTable(
  "ai_review",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requirementId: uuid("requirement_id").notNull().references(() => requirement.id),
    changeRequestId: uuid("change_request_id").references(() => changeRequest.id),
    crRevision: integer("cr_revision"),
    versionId: uuid("version_id").references(() => requirementVersion.id),
    model: text("model").notNull(),
    ok: boolean("ok").notNull(),
    error: text("error"),
    createdBy: text("created_by").notNull().references(() => user.id),
    createdAt: createdAt(),
  },
  (t) => [
    check("ai_review_one_subject", sql`(${t.changeRequestId} is null) <> (${t.versionId} is null)`),
    index().on(t.requirementId, t.createdAt),
  ],
);

export const aiFinding = pgTable("ai_finding", {
  id: uuid("id").primaryKey().defaultRandom(),
  reviewId: uuid("review_id")
    .notNull()
    .references(() => aiReview.id, { onDelete: "cascade" }),
  category: text("category").notNull(),
  severity: severityEnum("severity").notNull(),
  relatedRequirement: text("related_requirement"),
  description: text("description").notNull(),
  suggestion: text("suggestion").notNull(),
  status: findingStatusEnum("status").notNull().default("open"),
  discussionId: uuid("discussion_id").references(() => discussion.id),
});

// ---------------------------------------------------------------------------
// Audit and evidence
// ---------------------------------------------------------------------------

export const auditEvent = pgTable(
  "audit_event",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    projectId: uuid("project_id").references(() => project.id),
    actorId: text("actor_id").references(() => user.id),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    action: text("action").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.entityType, t.entityId)],
);

export const reworkIncident = pgTable(
  "rework_incident",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id").notNull(),
    featureId: uuid("feature_id").notNull(),
    requirementId: uuid("requirement_id"),
    category: reworkCategoryEnum("category").notNull(),
    team: teamEnum("team").notNull(),
    description: text("description").notNull(),
    reason: text("reason").notNull(),
    hours: numeric("hours", { precision: 6, scale: 1, mode: "number" }).notNull(),
    occurredOn: date("occurred_on", { mode: "string" }).notNull(),
    createdBy: text("created_by").notNull().references(() => user.id),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({ columns: [t.featureId, t.projectId], foreignColumns: [feature.id, feature.projectId] }),
    foreignKey({ columns: [t.requirementId, t.projectId], foreignColumns: [requirement.id, requirement.projectId] }),
    check("rework_incident_hours_positive", sql`${t.hours} > 0`),
  ],
);
