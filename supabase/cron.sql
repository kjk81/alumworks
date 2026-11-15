-- Optional: in-database schedules. Run once after the migrations if pg_cron is available
-- (Supabase: Database > Extensions > pg_cron). Without it, /api/cron does the same work on Vercel Cron.
create extension if not exists pg_cron;

select cron.schedule('swarm-materialize-series', '15 3 * * *', $$select public.materialize_all_series()$$);
select cron.schedule('swarm-happening-soon', '0 * * * *', $$select public.notify_happening_soon()$$);
