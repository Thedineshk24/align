-- Agreed requirement versions and audit events are append-only.
CREATE OR REPLACE FUNCTION align_reject_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% rows are immutable', TG_TABLE_NAME USING ERRCODE = 'integrity_constraint_violation';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER requirement_version_immutable
  BEFORE UPDATE OR DELETE ON requirement_version
  FOR EACH ROW EXECUTE FUNCTION align_reject_mutation();
--> statement-breakpoint
CREATE TRIGGER audit_event_immutable
  BEFORE UPDATE OR DELETE ON audit_event
  FOR EACH ROW EXECUTE FUNCTION align_reject_mutation();
--> statement-breakpoint
-- Once acknowledged, an acknowledgement cannot be changed or removed.
CREATE OR REPLACE FUNCTION align_ack_guard() RETURNS trigger AS $$
BEGIN
  IF OLD.acknowledged_at IS NOT NULL THEN
    RAISE EXCEPTION 'acknowledgement is final' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.change_request_id <> OLD.change_request_id OR NEW.user_id <> OLD.user_id OR NEW.version_id <> OLD.version_id) THEN
    RAISE EXCEPTION 'acknowledgement subject is immutable' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER acknowledgement_final
  BEFORE UPDATE OR DELETE ON acknowledgement
  FOR EACH ROW EXECUTE FUNCTION align_ack_guard();
--> statement-breakpoint
-- Decided change requests keep their content: only draft/pending rows may change content.
CREATE OR REPLACE FUNCTION align_change_request_guard() RETURNS trigger AS $$
BEGIN
  IF OLD.status IN ('accepted', 'deferred', 'withdrawn') THEN
    RAISE EXCEPTION 'decided change request % is immutable', OLD.number USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER change_request_decided_immutable
  BEFORE UPDATE ON change_request
  FOR EACH ROW EXECUTE FUNCTION align_change_request_guard();
