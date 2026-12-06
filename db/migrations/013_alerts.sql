-- What each person has already looked at, per project and section, so the app can show what is new (messages, tasks, meeting actions).
-- project_id 0 = the company meetings.
CREATE TABLE section_seen (
  user_id    integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id integer NOT NULL,
  section    text NOT NULL,
  seen_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, project_id, section)
);
ALTER TABLE meeting_items ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
