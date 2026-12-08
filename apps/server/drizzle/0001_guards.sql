-- Integrity rules the ORM cannot express.

-- Audit log and run events are append-only: history is never rewritten.
CREATE OR REPLACE FUNCTION rayza_forbid_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'check_violation';
END $$;
--> statement-breakpoint
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION rayza_forbid_update();
--> statement-breakpoint
CREATE TRIGGER run_events_no_update BEFORE UPDATE ON run_events
  FOR EACH ROW EXECUTE FUNCTION rayza_forbid_update();
--> statement-breakpoint
ALTER TABLE steps ADD CONSTRAINT steps_attempt_nonneg CHECK (attempt >= 0);
--> statement-breakpoint
ALTER TABLE runs ADD CONSTRAINT runs_finished_after_created CHECK (finished_at IS NULL OR finished_at >= created_at);
--> statement-breakpoint
ALTER TABLE runs ADD CONSTRAINT runs_terminal_has_finish CHECK (status NOT IN ('succeeded','failed') OR finished_at IS NOT NULL);
--> statement-breakpoint
ALTER TABLE dead_letters ADD CONSTRAINT dead_letters_resolution CHECK ((status = 'open') = (resolved_at IS NULL));
