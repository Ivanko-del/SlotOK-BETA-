-- Розклад (розширення pg_cron є в Supabase, у локальному Postgres — ні).
create extension if not exists pg_cron;
select cron.schedule('rt-reap',  '* * * * *',  'select rt.reap()');
select cron.schedule('rt-prune', '7 * * * *',  'select rt.prune()');
-- Журнал самого cron інакше росте без кінця.
select cron.schedule('rt-cron-log', '23 3 * * *', $$delete from cron.job_run_details where end_time < now() - interval '2 days'$$);
