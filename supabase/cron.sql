-- Required: in-database schedules. Run once after the migrations (Supabase: Database > Extensions > pg_cron first).
-- /api/cron on Vercel only syncs calendars; nothing else runs these jobs.
create extension if not exists pg_cron;

select cron.schedule('swarm-materialize-series', '15 3 * * *', $$select public.materialize_all_series()$$);
select cron.schedule('swarm-happening-soon', '0 * * * *', $$select public.notify_happening_soon()$$);
