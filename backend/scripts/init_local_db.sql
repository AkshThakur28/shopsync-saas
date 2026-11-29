-- Local development setup. Run once as a PostgreSQL superuser, for example:
--   psql -U postgres -f scripts/init_local_db.sql
-- docker-compose runs it automatically on first start.
--
-- The API connects as shopsync_app, which owns nothing and cannot bypass Row-Level
-- Security. Migrations run as the superuser and grant it access to the tables.
-- Change this password anywhere other than your own machine.

CREATE ROLE shopsync_app LOGIN PASSWORD 'shopsync_app_password'
    NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;

CREATE DATABASE shopsync_db;
CREATE DATABASE shopsync_test_db;
