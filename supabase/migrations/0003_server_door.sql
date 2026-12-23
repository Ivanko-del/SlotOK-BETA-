-- Доступ сервера сайту до бази без секретного ключа у змінних Vercel.
--
-- 1. Функція на Vercel має підписаний Vercel токен (OIDC). Його перевіряє
--    supabase/functions/server-door і через rt_door_open записує хеш нового
--    випадкового ключа, дійсного годину.
-- 2. Далі сервер викликає rt_door із цим ключем. Сама функція відкрита для
--    anon, але без чинного ключа (256 випадкових біт) нічого не робить.
--
-- server_envs — яким середовищам Vercel відчиняти («production» або
-- «production,preview»). server_root — постійний секрет сервера: від нього
-- походять підписи сесій і результати раундів api/live, тож він не змінюється,
-- коли міняється тимчасовий ключ.

create table if not exists rt.server_keys (
  hash text primary key,
  expires_at timestamptz not null
);
alter table rt.server_keys enable row level security;
insert into rt.config values
  ('server_root', encode(extensions.gen_random_bytes(32), 'hex')),
  ('server_envs', 'production')
on conflict do nothing;

create or replace function public.rt_door_open(p_hash text, p_env text, p_ttl integer) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_hash !~ '^[0-9a-f]{64}$' or not coalesce(p_env = any (string_to_array((select v from rt.config where k = 'server_envs'), ',')), false) then
    return null;
  end if;
  delete from rt.server_keys where expires_at < now();
  insert into rt.server_keys values (p_hash, now() + make_interval(secs => least(greatest(p_ttl, 60), 3600)));
  return jsonb_build_object('root', (select v from rt.config where k = 'server_root'));
end $$;

create or replace function public.rt_door(p_key text, p_fn text, p_args jsonb) returns jsonb language plpgsql security definer set search_path = '' set statement_timeout = '15s' as $$
begin
  if not exists (select 1 from rt.server_keys
    where hash = encode(extensions.digest(coalesce(p_key, ''), 'sha256'), 'hex') and expires_at > now()) then
    raise exception 'door is closed' using errcode = '28000'; -- PostgREST відповідає 403
  end if;
  case p_fn
    when 'rt_read' then return public.rt_read(p_args->'p_reqs');
    when 'rt_commit' then return public.rt_commit(p_args->'p_checks', p_args->'p_sets');
    when 'rt_session' then
      perform public.rt_session((p_args->>'p_id')::uuid, p_args->'p_ops', (p_args->>'p_ttl')::integer);
      return null;
  end case;
end $$;

revoke all on rt.server_keys from public, anon, authenticated;
revoke all on function public.rt_door_open(text, text, integer) from public, anon, authenticated;
revoke all on function public.rt_door(text, text, jsonb) from public, authenticated;
grant execute on function public.rt_door_open(text, text, integer) to service_role;
grant execute on function public.rt_door(text, text, jsonb) to anon, service_role;
