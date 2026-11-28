-- =====================================================================
-- 장난감 길드 이벤트 베팅 시스템 - Supabase 스키마
-- 실행 위치: Supabase 대시보드 → SQL Editor → New query → 전체 붙여넣기 → Run
--
-- !!! 실행 전에 맨 아래 "관리자 이메일" 부분을 본인 이메일로 바꾸세요 !!!
--
-- 다시 실행하면 모든 베팅/경기 데이터가 지워지고 처음 상태로 돌아갑니다.
-- =====================================================================

-- ---------- 0. 기존 객체 정리 (재실행 대비) ----------
drop table if exists public.bets cascade;
drop table if exists public.matches cascade;
drop table if exists public.event_settings cascade;
drop table if exists public.admins cascade;

-- ---------- 1. 테이블 ----------

-- 관리자 이메일 목록 (API로는 아무도 읽거나 쓸 수 없음)
create table public.admins (
  email text primary key
);

-- 이벤트 설정 + 방송 화면 원격 제어 (공개 읽기)
create table public.event_settings (
  id          int primary key default 1 check (id = 1),
  guild_name  text not null default '장난감',
  event_name  text not null default '언제까지 춤을 추게 할 거야',
  live_view   text not null default 'G1' check (live_view in ('G1', 'G2', 'BRACKET')),
  updated_at  timestamptz not null default now()
);

-- 경기 (공개 읽기: 팀, 상태, 인원수, 배당률만 들어 있음. 팀별 총 베팅량은 저장하지 않음)
create table public.matches (
  code          text primary key check (code in ('G1', 'G2')),
  sort          int  not null,
  title         text not null,
  team_a        text,
  team_b        text,
  status        text not null default 'READY'
                check (status in ('READY', 'OPEN', 'CLOSED', 'PLAYING', 'FINISHED')),
  min_bet       int  not null default 1,
  max_bet       int  not null default 10,
  count_a       int  not null default 0,
  count_b       int  not null default 0,
  odds_a        int  not null default 1,   -- 실시간 배당률
  odds_b        int  not null default 1,
  final_odds_a  int,                       -- 마감 시점 확정 배당률
  final_odds_b  int,
  winner        text check (winner in ('A', 'B')),
  closed_at     timestamptz,
  settled_at    timestamptz,
  updated_at    timestamptz not null default now()
);

-- 개인별 베팅 (관리자만 읽기 가능, 쓰기는 아래 함수로만)
create table public.bets (
  id          bigint generated always as identity primary key,
  match_code  text not null references public.matches(code),
  nickname    text not null check (length(btrim(nickname)) between 1 and 30),
  team        text not null check (team in ('A', 'B')),
  amount      int  not null check (amount between 1 and 10),
  delta       int,                         -- 정산 후 증감량 (정산 전 null)
  created_at  timestamptz not null default now(),
  unique (match_code, nickname)            -- 경기당 1인 1회
);

-- ---------- 2. 권한 확인 함수 ----------
create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.admins
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

-- ---------- 3. 배당률 재계산 (내부용) ----------
-- 배당률 = min(4, floor(경기 전체 베팅량 / 팀 베팅량)), 팀 베팅량 0이면 1
create or replace function public.recalc_match(p_code text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  ta int; tb int; ca int; cb int; tot int;
begin
  select coalesce(sum(amount) filter (where team = 'A'), 0),
         coalesce(sum(amount) filter (where team = 'B'), 0),
         count(*) filter (where team = 'A'),
         count(*) filter (where team = 'B')
    into ta, tb, ca, cb
    from public.bets where match_code = p_code;

  tot := ta + tb;

  update public.matches set
    count_a = ca,
    count_b = cb,
    odds_a = case when ta = 0 then 1 else least(4, tot / ta) end,  -- 정수 나눗셈 = 버림
    odds_b = case when tb = 0 then 1 else least(4, tot / tb) end,
    updated_at = now()
  where code = p_code;
end;
$$;

-- ---------- 4. 베팅 등록 ----------
create or replace function public.place_bet(p_code text, p_nickname text, p_team text, p_amount int)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  m public.matches%rowtype;
  nn text;
  new_id bigint;
begin
  if not public.is_admin() then raise exception '관리자 권한이 없습니다.'; end if;

  select * into m from public.matches where code = p_code for update;
  if not found then raise exception '경기를 찾을 수 없습니다.'; end if;
  if m.status <> 'OPEN' then
    raise exception '베팅 진행 중인 경기가 아닙니다. (현재 상태: %)', m.status;
  end if;
  if m.team_a is null or m.team_b is null then
    raise exception '참가 팀이 확정되지 않았습니다.';
  end if;

  nn := btrim(coalesce(p_nickname, ''));
  if nn = '' then raise exception '닉네임을 입력하세요.'; end if;
  if p_team is null or p_team not in ('A', 'B') then raise exception '팀을 선택하세요.'; end if;
  if p_amount is null or p_amount < m.min_bet or p_amount > m.max_bet then
    raise exception '베팅량은 %~% 사이 정수여야 합니다.', m.min_bet, m.max_bet;
  end if;
  if exists (select 1 from public.bets where match_code = p_code and nickname = nn) then
    raise exception '이미 이 경기에 베팅한 닉네임입니다: %', nn;
  end if;

  insert into public.bets (match_code, nickname, team, amount)
  values (p_code, nn, p_team, p_amount)
  returning id into new_id;

  perform public.recalc_match(p_code);
  return new_id;
end;
$$;

-- ---------- 5. 베팅 취소 (예외 처리용, 베팅 진행 중에만) ----------
create or replace function public.cancel_bet(p_id bigint)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  b public.bets%rowtype;
  m public.matches%rowtype;
begin
  if not public.is_admin() then raise exception '관리자 권한이 없습니다.'; end if;

  select * into b from public.bets where id = p_id;
  if not found then raise exception '베팅 내역을 찾을 수 없습니다.'; end if;

  select * into m from public.matches where code = b.match_code for update;
  if m.status <> 'OPEN' then
    raise exception '베팅 진행 중에만 취소할 수 있습니다. (현재 상태: %)', m.status;
  end if;

  delete from public.bets where id = p_id;
  perform public.recalc_match(b.match_code);
end;
$$;

-- ---------- 6. 경기 상태 변경 ----------
-- 허용: READY→OPEN, OPEN→CLOSED(배당률 확정), CLOSED→OPEN(마감 취소), CLOSED→PLAYING
-- FINISHED 는 finish_match 로만 가능
create or replace function public.set_match_status(p_code text, p_status text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  m public.matches%rowtype;
begin
  if not public.is_admin() then raise exception '관리자 권한이 없습니다.'; end if;

  select * into m from public.matches where code = p_code for update;
  if not found then raise exception '경기를 찾을 수 없습니다.'; end if;

  if m.status = 'READY' and p_status = 'OPEN' then
    if m.team_a is null or m.team_b is null then
      raise exception '참가 팀이 확정되지 않아 베팅을 시작할 수 없습니다.';
    end if;
    update public.matches set status = 'OPEN', updated_at = now() where code = p_code;

  elsif m.status = 'OPEN' and p_status = 'CLOSED' then
    perform public.recalc_match(p_code);
    update public.matches
       set status = 'CLOSED',
           final_odds_a = odds_a,
           final_odds_b = odds_b,
           closed_at = now(),
           updated_at = now()
     where code = p_code;

  elsif m.status = 'CLOSED' and p_status = 'OPEN' then
    update public.matches
       set status = 'OPEN', final_odds_a = null, final_odds_b = null,
           closed_at = null, updated_at = now()
     where code = p_code;

  elsif m.status = 'CLOSED' and p_status = 'PLAYING' then
    update public.matches set status = 'PLAYING', updated_at = now() where code = p_code;

  else
    raise exception '허용되지 않는 상태 변경입니다: % → %', m.status, p_status;
  end if;
end;
$$;

-- ---------- 7. 승리 팀 입력 + 자동 정산 ----------
create or replace function public.finish_match(p_code text, p_winner text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  m public.matches%rowtype;
  win_odds int;
  win_name text;
begin
  if not public.is_admin() then raise exception '관리자 권한이 없습니다.'; end if;

  select * into m from public.matches where code = p_code for update;
  if not found then raise exception '경기를 찾을 수 없습니다.'; end if;
  if m.status <> 'PLAYING' then
    raise exception '경기 진행 중 상태에서만 결과를 입력할 수 있습니다. (현재 상태: %)', m.status;
  end if;
  if p_winner is null or p_winner not in ('A', 'B') then raise exception '승리 팀을 선택하세요.'; end if;
  if m.final_odds_a is null or m.final_odds_b is null then
    raise exception '확정 배당률이 없습니다.';
  end if;

  win_odds := case when p_winner = 'A' then m.final_odds_a else m.final_odds_b end;

  update public.bets
     set delta = case when team = p_winner then amount * win_odds else -amount end
   where match_code = p_code;

  update public.matches
     set winner = p_winner, status = 'FINISHED', settled_at = now(), updated_at = now()
   where code = p_code;

  -- 준결승 승자를 결승에 자동 반영
  if p_code = 'G1' then
    win_name := case when p_winner = 'A' then m.team_a else m.team_b end;
    update public.matches set team_b = win_name, updated_at = now()
     where code = 'G2' and status = 'READY';
  end if;
end;
$$;

-- ---------- 8. 방송 화면 전환 ----------
create or replace function public.set_live_view(p_view text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then raise exception '관리자 권한이 없습니다.'; end if;
  if p_view not in ('G1', 'G2', 'BRACKET') then raise exception '잘못된 화면입니다.'; end if;
  update public.event_settings set live_view = p_view, updated_at = now() where id = 1;
end;
$$;

-- ---------- 9. 테스트용 전체 초기화 ----------
create or replace function public.reset_event(p_confirm text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then raise exception '관리자 권한이 없습니다.'; end if;
  if p_confirm is distinct from '초기화' then raise exception '확인 문구가 일치하지 않습니다.'; end if;

  delete from public.bets where true;
  update public.matches set
    status = 'READY', count_a = 0, count_b = 0, odds_a = 1, odds_b = 1,
    final_odds_a = null, final_odds_b = null, winner = null,
    closed_at = null, settled_at = null, updated_at = now()
  where true;
  update public.matches set team_a = '오윤럽', team_b = '별따개' where code = 'G1';
  update public.matches set team_a = '문어구슬', team_b = null where code = 'G2';
  update public.event_settings set live_view = 'G1', updated_at = now() where id = 1;
end;
$$;

-- ---------- 10. 보안: RLS + 권한 ----------
alter table public.admins         enable row level security;
alter table public.event_settings enable row level security;
alter table public.matches        enable row level security;
alter table public.bets           enable row level security;

create policy "anyone can read settings" on public.event_settings
  for select to anon, authenticated using (true);
create policy "anyone can read matches" on public.matches
  for select to anon, authenticated using (true);
create policy "only admins read bets" on public.bets
  for select to authenticated using (public.is_admin());

-- 직접 쓰기 금지 (모든 변경은 위 함수로만)
revoke all on public.admins from anon, authenticated;
revoke all on public.bets from anon;
revoke insert, update, delete, truncate on public.bets, public.matches, public.event_settings
  from anon, authenticated;

-- 함수 실행 권한: 로그인한 사용자만 (함수 안에서 관리자 여부를 다시 확인)
revoke all on function public.recalc_match(text) from public, anon, authenticated;
revoke all on function public.is_admin() from public, anon;
revoke all on function public.place_bet(text, text, text, int) from public, anon;
revoke all on function public.cancel_bet(bigint) from public, anon;
revoke all on function public.set_match_status(text, text) from public, anon;
revoke all on function public.finish_match(text, text) from public, anon;
revoke all on function public.set_live_view(text) from public, anon;
revoke all on function public.reset_event(text) from public, anon;

grant execute on function public.is_admin() to authenticated;
grant execute on function public.place_bet(text, text, text, int) to authenticated;
grant execute on function public.cancel_bet(bigint) to authenticated;
grant execute on function public.set_match_status(text, text) to authenticated;
grant execute on function public.finish_match(text, text) to authenticated;
grant execute on function public.set_live_view(text) to authenticated;
grant execute on function public.reset_event(text) to authenticated;

-- ---------- 11. 실시간 동기화 ----------
alter publication supabase_realtime add table public.matches, public.event_settings, public.bets;

-- ---------- 12. 초기 데이터 ----------
insert into public.event_settings (id) values (1);
insert into public.matches (code, sort, title, team_a, team_b) values
  ('G1', 1, '준결승', '오윤럽', '별따개'),
  ('G2', 2, '결승',   '문어구슬', null);

-- ---------- 13. 관리자 이메일 ----------
-- ↓↓↓ 아래 이메일을 Supabase Authentication에서 만든 관리자 계정 이메일로 바꾸세요 ↓↓↓
insert into public.admins (email) values
  ('tjdbsgk1016@gmail.com');
