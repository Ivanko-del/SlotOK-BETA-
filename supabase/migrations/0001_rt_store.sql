-- SlotOK: база-дерево в Postgres (замість Firebase Realtime Database).
--
-- Кожен рядок rt.nodes — один листок дерева: шлях «users/нік/balance» і
-- примітивне значення. Піддерево — це діапазон шляхів, тож читається одним
-- проходом по індексу.
--
-- Доступ закрито за замовчуванням:
--   * схема rt не віддається через API, прав на неї в anon/authenticated немає;
--   * rt_read / rt_commit / rt_session може викликати лише сервер (service_role,
--     ключ SUPABASE_SECRET_KEY у Vercel) — правила доступу гравців перевіряє
--     api/db.js за database.rules.json;
--   * браузеру відкрито тільки rt_beat / rt_bye: продовжити чи завершити свою
--     сесію присутності за її випадковим UUID.
--
-- Зміни розсилаються через Realtime: у повідомленні лише шляхи, без значень,
-- а назва каналу — HMAC від шляху із секретом бази. Її сервер віддає тільки
-- тому, кому правила дозволили читати цей шлях.

create extension if not exists pgcrypto with schema extensions;

create schema if not exists rt;
revoke all on schema rt from public, anon, authenticated;

create table if not exists rt.nodes (
  path text collate "C" primary key,
  val  jsonb  not null,
  ver  bigint not null
);
create sequence if not exists rt.ver;
create table if not exists rt.sessions (
  id uuid primary key,
  ops jsonb not null default '[]',
  ttl integer not null default 150,
  expires_at timestamptz not null
);
create index if not exists sessions_expires on rt.sessions (expires_at);
create table if not exists rt.config (k text primary key, v text not null);
insert into rt.config values ('topic_secret', encode(extensions.gen_random_bytes(32), 'hex')) on conflict do nothing;
-- Номер версії на початок кожної години: за ним чистимо старі журнали.
create table if not exists rt.ticks (at timestamptz primary key default now(), ver bigint not null);

alter table rt.nodes enable row level security;
alter table rt.sessions enable row level security;
alter table rt.config enable row level security;
alter table rt.ticks enable row level security;

-- ── канали сповіщень ──
-- Вузли, на які підписуються цілком (чати, черги заявок). win_feed тут немає
-- навмисно: у ньому пише кожен виграш, тож браузер його просто опитує.
create or replace function rt.is_root(p_top text) returns boolean language sql immutable set search_path = '' as $$
  select p_top = any (array['global_chat','lobby_chat','online','announcement',
    'support_chats','deposit_requests','withdraw_requests','password_reset_requests','feedback']);
$$;
-- Службові журнали, яких браузер не читає (а win_feed — опитує): без сповіщень.
create or replace function rt.is_quiet(p_top text) returns boolean language sql immutable set search_path = '' as $$
  select p_top = any (array['win_feed','op_seen','user_secrets','notify_rate','game_rounds','game_sessions','room_state','room_of',
    'room_paid','live_open','live_paid','league_done','bot_config','telegram_state','telegram_links','telegram_link_tokens',
    'promo_redemptions','chat_rate','auth_links','visits']);
$$;
-- Канал, який слухає підписник шляху: верхній вузол або «вузол/ключ».
create or replace function rt.bucket(p_path text) returns text language sql immutable set search_path = '' as $$
  select case when strpos(p_path, '/') = 0 then p_path
    else split_part(p_path, '/', 1) || '/' || split_part(p_path, '/', 2) end;
$$;
create or replace function rt.topic(p_bucket text) returns text language sql stable set search_path = '' as $$
  select 'rt-' || left(encode(extensions.hmac(p_bucket, (select v from rt.config where k = 'topic_secret'), 'sha256'), 'hex'), 40);
$$;

-- ── читання ──
create or replace function rt.etag(p_path text, p_mode text) returns text language plpgsql stable set search_path = '' as $$
declare r text;
begin
  if p_mode = 'exists' then
    select case when exists (select 1 from rt.nodes where path = p_path)
      or exists (select 1 from rt.nodes where path >= p_path || '/' and path < p_path || '0') then 't' else 'f' end into r;
  else
    select count(*) || ':' || coalesce(max(ver), 0) into r from rt.nodes
      where path = p_path or (path >= p_path || '/' and path < p_path || '0');
  end if;
  return r;
end $$;

-- Прямі діти вузла без перегляду всього піддерева (стрибаємо по індексу).
create or replace function rt.keys(p_path text) returns setof text language plpgsql stable set search_path = '' as $$
declare
  lo text collate "C" := p_path || '/';
  hi text collate "C" := p_path || '0';
  cur text collate "C";
  k text;
begin
  loop
    select n.path into cur from rt.nodes n where n.path >= lo and n.path < hi order by n.path limit 1;
    exit when cur is null;
    k := split_part(substr(cur, length(p_path) + 2), '/', 1);
    return next k;
    lo := p_path || '/' || k || '0';
    -- «ключ» і «ключ-щось»: між ними можуть лежати символи до '/', тож
    -- продовжуємо одразу після самого ключа, а його піддерево пропускаємо нижче.
    if cur = p_path || '/' || k then lo := cur || chr(1); end if;
  end loop;
end $$;

-- Останні p_n прямих дітей за порядком шляхів (стрічки чатів). Для ключів push
-- це те саме, що порядок ключів; для довільних — ні, тож api/db.js їх так не читає.
create or replace function rt.last_keys(p_path text, p_n integer) returns setof text language plpgsql stable set search_path = '' as $$
declare
  lo text collate "C" := p_path || '/';
  hi text collate "C" := p_path || '0';
  cur text collate "C";
  k text;
begin
  for i in 1 .. least(p_n, 500) loop
    select n.path into cur from rt.nodes n where n.path >= lo and n.path < hi order by n.path desc limit 1;
    exit when cur is null;
    k := split_part(substr(cur, length(p_path) + 2), '/', 1);
    return next k;
    -- «ключ» як листок лежить перед «ключ-щось», а «ключ/…» — після.
    hi := p_path || '/' || k || case when cur = p_path || '/' || k then '' else '/' end;
  end loop;
end $$;

-- p_reqs: [{ p: шлях, m: tree|ver|exists|keys|by|last, c: поле, n: скільки, t: true — віддати канал }]
create or replace function public.rt_read(p_reqs jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  q jsonb; p text; m text; d jsonb; e text; out jsonb := '[]';
begin
  for q in select * from jsonb_array_elements(p_reqs) loop
    p := q->>'p'; m := coalesce(q->>'m', 'tree'); d := null; e := null;
    if m = 'tree' then
      select coalesce(jsonb_agg(jsonb_build_array(substr(n.path, length(p) + 2), n.val)), '[]'),
             count(*) || ':' || coalesce(max(n.ver), 0)
        into d, e from rt.nodes n
        where n.path = p or (n.path >= p || '/' and n.path < p || '0');
    elsif m = 'exists' then
      e := rt.etag(p, 'exists');
    elsif m = 'ver' then
      e := rt.etag(p, 'tree');
    elsif m = 'keys' then
      select coalesce(jsonb_agg(distinct k), '[]') into d from rt.keys(p) k;
    elsif m = 'last' then
      select coalesce(jsonb_agg(distinct k), '[]') into d from rt.last_keys(p, (q->>'n')::int) k;
    elsif m = 'by' then
      -- Поле-об'єкт позначаємо {}: у сортуванні воно стоїть після всіх, а не там, де порожнє.
      select coalesce(jsonb_agg(jsonb_build_array(t.k, coalesce(n.val,
          case when exists (select 1 from rt.nodes s where s.path >= t.f || '/' and s.path < t.f || '0') then '{}'::jsonb end))), '[]') into d
        from (select distinct k, p || '/' || k || case when coalesce(q->>'c', '') = '' then '' else '/' || (q->>'c') end as f from rt.keys(p) k) t
        left join rt.nodes n on n.path = t.f;
    end if;
    out := out || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('d', d, 'e', e,
      't', case when (q->>'t')::boolean then rt.topic(rt.bucket(p)) end)));
  end loop;
  return jsonb_build_object('v', (select last_value from rt.ver), 'r', out);
end $$;

-- ── запис ──
-- Файл можна виконувати повторно: тип результату rt.apply колись змінився, а
-- create or replace такого не дозволяє.
drop function if exists rt.apply(jsonb, bigint);
-- p_sets: [{ p: шлях, r: [[хвіст, значення], …] }] — замінити вузол цілком
-- (порожнє r — видалити). Значення-об'єкт {".sv": …} — час або приріст.
-- Повертає [[шлях, значення], …] лише для серверних значень (час, приріст).
create or replace function rt.apply(p_sets jsonb, p_ver bigint) returns jsonb language plpgsql set search_path = '' as $$
declare
  s jsonb; p text; rows jsonb; parts text[]; anc text[]; i int; b record;
  changed jsonb := '[]'; solved jsonb := '[]';
begin
  for s in select * from jsonb_array_elements(p_sets) loop
    p := s->>'p';
    if coalesce(p, '') = '' then raise exception 'rt.apply: порожній шлях'; end if;
    select coalesce(jsonb_agg(jsonb_build_array(
        case when r->>0 = '' then p else p || '/' || (r->>0) end,
        case when jsonb_typeof(r->1) <> 'object' then r->1
          when r->1->'.sv' = '"timestamp"' then to_jsonb(floor(extract(epoch from clock_timestamp()) * 1000))
          else to_jsonb(coalesce((select case when jsonb_typeof(n.val) = 'number' then (n.val #>> '{}')::numeric end
                 from rt.nodes n where n.path = case when r->>0 = '' then p else p || '/' || (r->>0) end), 0)
               + (r->1->'.sv'->>'increment')::numeric) end)), '[]'),
        solved || coalesce(jsonb_agg(case when r->>0 = '' then p else p || '/' || (r->>0) end)
          filter (where jsonb_typeof(r->1) = 'object'), '[]')
      into rows, solved from jsonb_array_elements(coalesce(s->'r', '[]')) r;

    delete from rt.nodes where path = p or (path >= p || '/' and path < p || '0');
    if jsonb_array_length(rows) > 0 then
      -- Примітив на місці предка поступається місцем піддереву.
      parts := string_to_array(p, '/'); anc := '{}';
      for i in 1 .. array_length(parts, 1) - 1 loop anc := anc || array_to_string(parts[1:i], '/'); end loop;
      if array_length(anc, 1) > 0 then delete from rt.nodes where path = any (anc); end if;
      insert into rt.nodes (path, val, ver) select x->>0, x->1, p_ver from jsonb_array_elements(rows) x;
    end if;
    changed := changed || to_jsonb(p);
  end loop;

  -- Сповіщення: канал «вузол/ключ» і, для стрічок, канал усього вузла.
  for b in
    select k.bucket, jsonb_agg(distinct c.p) as paths from (select x as p from jsonb_array_elements_text(changed) x where not rt.is_quiet(split_part(x, '/', 1))) c
      cross join lateral (
        select rt.bucket(c.p) as bucket
        union select split_part(c.p, '/', 1) where rt.is_root(split_part(c.p, '/', 1))
      ) k group by k.bucket
  loop
    begin
      perform realtime.send(jsonb_build_object('v', p_ver,
        'p', case when jsonb_array_length(b.paths) > 60 then to_jsonb(array[b.bucket]) else b.paths end),
        'c', rt.topic(b.bucket), false);
    exception when others then
      raise warning 'rt.apply: realtime.send: %', sqlerrm; -- сповіщення не має зривати запис
    end;
  end loop;
  return (select coalesce(jsonb_agg(jsonb_build_array(n.path, n.val)), '[]') from rt.nodes n
    where jsonb_array_length(solved) > 0 and n.path in (select jsonb_array_elements_text(solved)));
end $$;

-- p_checks: [{ p, m, e }] — стан, на підставі якого сервер вирішив писати.
-- Хоч щось змінилось — нічого не пишемо, сервер перечитає й спробує ще раз.
create or replace function public.rt_commit(p_checks jsonb, p_sets jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare c jsonb; v bigint; x jsonb;
begin
  perform pg_advisory_xact_lock(727001);
  for c in select * from jsonb_array_elements(coalesce(p_checks, '[]')) loop
    if rt.etag(c->>'p', c->>'m') is distinct from c->>'e' then
      return jsonb_build_object('ok', false, 'p', c->>'p');
    end if;
  end loop;
  v := nextval('rt.ver');
  x := rt.apply(p_sets, v);
  return jsonb_build_object('ok', true, 'v', v, 'x', x);
end $$;

-- ── присутність: що зробити, коли гравець зник ──
create or replace function public.rt_session(p_id uuid, p_ops jsonb, p_ttl integer) returns void language sql security definer set search_path = '' as $$
  insert into rt.sessions (id, ops, ttl, expires_at)
    values (p_id, p_ops, least(greatest(p_ttl, 30), 600), now() + make_interval(secs => least(greatest(p_ttl, 30), 600)))
  on conflict (id) do update set ops = excluded.ops, ttl = excluded.ttl, expires_at = excluded.expires_at;
$$;
create or replace function rt.finish(p_id uuid) returns boolean language plpgsql set search_path = '' as $$
declare o jsonb;
begin
  delete from rt.sessions where id = p_id returning ops into o;
  if o is null then return false; end if;
  if jsonb_array_length(o) > 0 then
    perform pg_advisory_xact_lock(727001);
    perform rt.apply(o, nextval('rt.ver'));
  end if;
  return true;
end $$;
-- true — сесія жива; false — її вже завершено, клієнт реєструється заново.
create or replace function public.rt_beat(p_id uuid) returns boolean language sql security definer set search_path = '' as $$
  with u as (update rt.sessions set expires_at = now() + make_interval(secs => ttl)
    where id = p_id and expires_at > now() returning 1)
  select exists (select 1 from u);
$$;
create or replace function public.rt_bye(p_id uuid) returns boolean language sql security definer set search_path = '' as $$
  select rt.finish(p_id);
$$;
create or replace function rt.reap() returns integer language plpgsql set search_path = '' as $$
declare s record; n int := 0;
begin
  for s in select id from rt.sessions where expires_at < now() order by expires_at limit 500 for update skip locked loop
    begin perform rt.finish(s.id); n := n + 1;
    exception when others then
      raise warning 'rt.reap %: %', s.id, sqlerrm;
      delete from rt.sessions where id = s.id;
    end;
  end loop;
  return n;
end $$;

-- ── прибирання журналів (раз на годину) ──
-- Рахуємо вік за версією рядка: rt.ticks пам'ятає, яка версія була в який час.
create or replace function rt.prune() returns integer language plpgsql set search_path = '' as $$
declare r record; edge bigint; n int; total int := 0; last_win text collate "C";
begin
  insert into rt.ticks (ver) select last_value from rt.ver on conflict do nothing;
  for r in select * from (values ('game_rounds', interval '2 days'), ('notify_rate', interval '1 day'), ('op_seen', interval '1 day'),
    ('live_paid', interval '7 days')) t(top, keep) loop
    select max(ver) into edge from rt.ticks where at < now() - r.keep;
    continue when edge is null;
    delete from rt.nodes where path >= r.top || '/' and path < r.top || '0' and ver <= edge;
    get diagnostics n = row_count;
    total := total + n;
  end loop;
  -- Стрічка виграшів: лишаємо останні 300 (ключі push — за часом).
  select min(k collate "C") into last_win from rt.last_keys('win_feed', 300) k;
  if last_win is not null then
    delete from rt.nodes where path >= 'win_feed/' and path < 'win_feed/' || last_win;
    get diagnostics n = row_count;
    total := total + n;
  end if;
  delete from rt.ticks where at < now() - interval '60 days';
  return total;
end $$;

-- ── права ──
revoke all on all tables in schema rt from public, anon, authenticated;
revoke all on all sequences in schema rt from public, anon, authenticated;
revoke all on all functions in schema rt from public, anon, authenticated;
revoke all on function public.rt_read(jsonb) from public, anon, authenticated;
revoke all on function public.rt_commit(jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.rt_session(uuid, jsonb, integer) from public, anon, authenticated;
revoke all on function public.rt_beat(uuid) from public, authenticated;
revoke all on function public.rt_bye(uuid) from public, authenticated;
grant execute on function public.rt_read(jsonb) to service_role;
grant execute on function public.rt_commit(jsonb, jsonb) to service_role;
grant execute on function public.rt_session(uuid, jsonb, integer) to service_role;
grant execute on function public.rt_beat(uuid) to anon, service_role;
grant execute on function public.rt_bye(uuid) to anon, service_role;
