-- Rate limits live in the database so they hold across serverless instances. Keys are hashed (no emails or IPs stored).
create table rate_limits (key text primary key, n int not null, reset_at timestamptz not null);
alter table rate_limits enable row level security;
do $$ declare r text; begin
  for r in select rolname from pg_roles where rolname in ('anon','authenticated') loop
    execute format('revoke all on public.rate_limits from %I', r);
  end loop;
end $$;
