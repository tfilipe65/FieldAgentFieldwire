-- A company meeting (the production meeting) is organised by project: the projects on its agenda, with the minutes of each.
CREATE TABLE meeting_project_notes (
  meeting_id integer NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  project_id integer NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  notes      text,
  PRIMARY KEY (meeting_id, project_id)
);
