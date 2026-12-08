@echo off
rem Starts the dev server against the demo database, never the one in .env.
rem
rem The demo database is BEACON_DEMO_DATABASE_URL when that is set in the shell, else the
rem beacon_demo database of docker-compose.yml. It is set here, before anything reads .env, and a
rem variable that is already set wins over .env.
rem
rem Arguments are passed on to "npm run dev", for example: scripts\dev-demo.cmd -p 3100
rem
rem To create and fill the demo database, run these with BEACON_DATABASE_URL set to it:
rem   docker compose exec db createdb -U beacon beacon_demo
rem   npm run db:migrate
rem   npm run db:seed-demo
rem db:seed-demo deletes all data first, and only in a database whose name contains "demo".
cd /d "%~dp0.."
set "BEACON_DATABASE_URL=postgresql://beacon:beacon@localhost:5432/beacon_demo"
if defined BEACON_DEMO_DATABASE_URL set "BEACON_DATABASE_URL=%BEACON_DEMO_DATABASE_URL%"
npm run dev -- %*
