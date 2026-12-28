-- What each person has done is for those who lead the team.
INSERT INTO permissions (key) VALUES ('analytics:agents');
INSERT INTO "_PermissionToRole" ("A", "B") VALUES
  ('analytics:agents', 'org_admin'), ('analytics:agents', 'support_manager');
