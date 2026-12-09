-- Runs once, when the Postgres data volume is first created (docker-entrypoint-initdb.d).
-- Least privilege (security-privacy.md): the application never connects as the owner.

CREATE ROLE kmm_app LOGIN PASSWORD 'kmm_app_dev';

-- Do NOT set a role timezone here. The app forces UTC per connection (Prisma's pg adapter
-- assumes UTC). India-based business dates must use an explicit AT TIME ZONE 'Asia/Kolkata'.

CREATE DATABASE kmm_test OWNER kmm_owner;
-- Scratch database used only by `prisma migrate diff` (the drift check).
CREATE DATABASE kmm_shadow OWNER kmm_owner;

REVOKE ALL ON DATABASE kmm_dev FROM PUBLIC;
REVOKE ALL ON DATABASE kmm_test FROM PUBLIC;
GRANT CONNECT ON DATABASE kmm_dev TO kmm_app;
GRANT CONNECT ON DATABASE kmm_test TO kmm_app;
