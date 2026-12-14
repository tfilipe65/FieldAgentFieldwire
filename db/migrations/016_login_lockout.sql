-- Wrong-password counter per username (lower case). 4 wrong tries lock the username for 15 minutes.
-- Kept in the database so a restart of the server does not clear it. The account owner can unlock from the Users page.
CREATE TABLE login_failures (
  username     text PRIMARY KEY,
  fails        integer NOT NULL DEFAULT 0,
  last_fail    timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz
);
