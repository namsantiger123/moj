
-- ───────── 최고 관리자는 모든 문제를 맞힌 것으로 ─────────
-- 자동으로 넣은 기록은 detail의 auto 표시로 구분하고, 채점 현황과 문제 통계에는 나오지 않는다.
create or replace function public.grant_all_ac(uid uuid) returns void
language sql security definer set search_path = public as $$
  insert into public.submissions (user_id, pid, answer, verdict, detail)
  select uid, pr.id, '{"auto": true}'::jsonb, 'AC', '{"auto": "관리자"}'::jsonb
  from public.problems pr
  where pr.status = 'approved'
    and not exists (select 1 from public.submissions s where s.user_id = uid and s.pid = pr.id and s.verdict = 'AC')
$$;
revoke execute on function public.grant_all_ac(uuid) from public, anon, authenticated;

create or replace function public.super_all_ac() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'profiles' then
    if new.is_super then perform public.grant_all_ac(new.id); end if;
  elsif new.status = 'approved' then
    insert into public.submissions (user_id, pid, answer, verdict, detail)
    select p.id, new.id, '{"auto": true}'::jsonb, 'AC', '{"auto": "관리자"}'::jsonb from public.profiles p
    where p.is_super and not exists (select 1 from public.submissions s where s.user_id = p.id and s.pid = new.id and s.verdict = 'AC');
  end if;
  return new;
end $$;
drop trigger if exists super_all_ac_profile on public.profiles;
create trigger super_all_ac_profile after insert or update of is_super on public.profiles for each row execute function public.super_all_ac();
drop trigger if exists super_all_ac_problem on public.problems;
create trigger super_all_ac_problem after insert or update of status on public.problems for each row execute function public.super_all_ac();

create or replace function public.status_feed(lim integer default 100, only_pid integer default null) returns table (id bigint, handle text, pid integer, verdict text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select s.id, p.handle, s.pid, s.verdict, s.created_at from public.submissions s join public.profiles p on p.id = s.user_id
  where (only_pid is null or s.pid = only_pid) and s.detail->>'auto' is null order by s.id desc limit least(greatest(lim, 1), 500)
$$;

create or replace function public.problem_stats() returns table (pid integer, tries bigint, acs bigint, solvers bigint)
language sql stable security definer set search_path = public as $$
  select pid, count(*), count(*) filter (where verdict = 'AC'), count(distinct user_id) filter (where verdict = 'AC')
  from public.submissions where detail->>'auto' is null group by pid
$$;

-- 이미 가입한 최고 관리자에게 지금 적용
select public.grant_all_ac(id) from public.profiles where is_super;
