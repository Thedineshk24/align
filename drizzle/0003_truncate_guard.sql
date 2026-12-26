-- Row triggers do not fire on TRUNCATE; block it on the append-only history tables too.
CREATE TRIGGER requirement_version_no_truncate
  BEFORE TRUNCATE ON requirement_version
  FOR EACH STATEMENT EXECUTE FUNCTION align_reject_mutation();
--> statement-breakpoint
CREATE TRIGGER audit_event_no_truncate
  BEFORE TRUNCATE ON audit_event
  FOR EACH STATEMENT EXECUTE FUNCTION align_reject_mutation();
