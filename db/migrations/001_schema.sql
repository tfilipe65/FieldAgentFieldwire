-- FieldAgentFieldwire schema (modelled on Fieldwire's project / plans / tasks / forms structure)

CREATE TABLE users (
  id            serial PRIMARY KEY,
  username      text NOT NULL UNIQUE,
  name          text NOT NULL,
  password_hash text NOT NULL,
  role          text NOT NULL DEFAULT 'USER' CHECK (role IN ('ADMIN','USER')),   -- ADMIN = account owner, sees every project
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE projects (
  id          serial PRIMARY KEY,
  name        text NOT NULL,
  code        text,
  address     text,
  description text,
  archived    boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Fieldwire roles: admin (everything), member (create/edit), follower (read + messages)
CREATE TABLE project_members (
  project_id integer NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id    integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role       text NOT NULL DEFAULT 'member' CHECK (role IN ('admin','member','follower')),
  PRIMARY KEY (project_id, user_id)
);

CREATE TABLE locations (
  id         serial PRIMARY KEY,
  project_id integer NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  parent_id  integer REFERENCES locations(id) ON DELETE CASCADE,
  name       text NOT NULL,
  sort       integer NOT NULL DEFAULT 0
);
CREATE TABLE categories (
  id         serial PRIMARY KEY,
  project_id integer NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name       text NOT NULL,
  color      text NOT NULL DEFAULT '#6b7a90',
  UNIQUE (project_id, name)
);
CREATE TABLE tags (
  id         serial PRIMARY KEY,
  project_id integer NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name       text NOT NULL,
  UNIQUE (project_id, name)
);

-- uploaded files: plan versions, task photos, general project files
CREATE TABLE files (
  id            serial PRIMARY KEY,
  project_id    integer NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind IN ('file','photo','plan')),
  folder        text,
  name          text NOT NULL,
  original_name text NOT NULL,
  stored_name   text NOT NULL UNIQUE,
  mime          text NOT NULL,
  bytes         bigint NOT NULL,
  task_id       integer,
  form_id       integer,
  taken_on      date,
  uploaded_by   integer REFERENCES users(id) ON DELETE SET NULL,
  uploaded_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX files_project_kind ON files (project_id, kind);
CREATE INDEX files_task ON files (task_id);

-- plans: folders -> sheets -> versions, with markups on the sheet
CREATE TABLE plan_folders (
  id         serial PRIMARY KEY,
  project_id integer NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name       text NOT NULL,
  sort       integer NOT NULL DEFAULT 0
);
CREATE TABLE plan_sheets (
  id         serial PRIMARY KEY,
  project_id integer NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  folder_id  integer REFERENCES plan_folders(id) ON DELETE SET NULL,
  number     text NOT NULL,
  title      text NOT NULL,
  scale_ppu  numeric,          -- calibrated scale: image-widths per metre (null = not calibrated)
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE plan_versions (
  id          serial PRIMARY KEY,
  sheet_id    integer NOT NULL REFERENCES plan_sheets(id) ON DELETE CASCADE,
  version_no  integer NOT NULL,
  file_id     integer NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  note        text,
  uploaded_by integer REFERENCES users(id) ON DELETE SET NULL,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (sheet_id, version_no)
);
CREATE TABLE plan_markups (
  id         serial PRIMARY KEY,
  sheet_id   integer NOT NULL REFERENCES plan_sheets(id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('rect','ellipse','line','arrow','text','pen')),
  data       jsonb NOT NULL,   -- coordinates are fractions (0..1) of the sheet's width/height
  color      text NOT NULL DEFAULT '#e5484d',
  created_by integer REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- tasks (a task with sheet + pin_x/pin_y is a pin on that plan)
CREATE TABLE tasks (
  id           serial PRIMARY KEY,
  project_id   integer NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  number       integer NOT NULL,
  title        text NOT NULL,
  description  text,
  status       text NOT NULL DEFAULT 'p2' CHECK (status IN ('p1','p2','p3','completed','verified')),
  category_id  integer REFERENCES categories(id) ON DELETE SET NULL,
  assignee_id  integer REFERENCES users(id) ON DELETE SET NULL,
  location_id  integer REFERENCES locations(id) ON DELETE SET NULL,
  sheet_id     integer REFERENCES plan_sheets(id) ON DELETE SET NULL,
  pin_x        numeric,
  pin_y        numeric,
  start_date   date,
  end_date     date,
  manpower     numeric,
  cost         numeric,
  created_by   integer REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (project_id, number)
);
CREATE INDEX tasks_project ON tasks (project_id, status);
CREATE INDEX tasks_sheet ON tasks (sheet_id);
CREATE TABLE task_watchers (
  task_id integer NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, user_id)
);
CREATE TABLE task_tags (
  task_id integer NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  tag_id  integer NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, tag_id)
);
CREATE TABLE task_checks (
  id      serial PRIMARY KEY,
  task_id integer NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  text    text NOT NULL,
  done    boolean NOT NULL DEFAULT false,
  sort    integer NOT NULL DEFAULT 0
);
CREATE TABLE task_relations (
  task_id    integer NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  related_id integer NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, related_id)
);

-- messages: on a task (task_id set) or on the whole project (the Messages feed)
CREATE TABLE messages (
  id         serial PRIMARY KEY,
  project_id integer NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  task_id    integer REFERENCES tasks(id) ON DELETE CASCADE,
  user_id    integer REFERENCES users(id) ON DELETE SET NULL,
  body       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX messages_task ON messages (task_id);

-- forms: templates (fields as JSON) and filled-in forms
CREATE TABLE form_templates (
  id         serial PRIMARY KEY,
  project_id integer NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name       text NOT NULL,
  fields     jsonb NOT NULL DEFAULT '[]',   -- [{id,label,type,options?}]
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE forms (
  id            serial PRIMARY KEY,
  project_id    integer NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  template_id   integer REFERENCES form_templates(id) ON DELETE SET NULL,
  number        integer NOT NULL,
  title         text NOT NULL,
  template_name text NOT NULL,
  fields        jsonb NOT NULL,              -- copy of the template's fields at creation time
  data          jsonb NOT NULL DEFAULT '{}', -- {fieldId: value}
  status        text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted')),
  task_id       integer REFERENCES tasks(id) ON DELETE SET NULL,
  created_by    integer REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, number)
);

CREATE TABLE activity (
  id         serial PRIMARY KEY,
  project_id integer NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  entity     text NOT NULL,
  entity_id  integer,
  user_id    integer REFERENCES users(id) ON DELETE SET NULL,
  action     text NOT NULL,
  detail     text,
  at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX activity_project ON activity (project_id, at DESC);
