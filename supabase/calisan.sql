-- Puanto çalışan girişi (gelir-proje.sql'den SONRA çalıştırılır; tekrar çalıştırmak güvenlidir).
-- Çalışan kendi hesabıyla yalnızca KENDİ puantajını ve maaşını görür; işletmenin paneline hiç girmez.
--   * Her işletmenin ayrı bir "çalışan kodu" vardır (8 karakter; 6 karakterli firma kodundan ayrı).
--     Şef ve sahip bu kodu / linki çalışana gönderir.
--   * Çalışan kayıt olur, kodu ve adını-soyadını yazar → başvurusu işletmeye düşer.
--   * İşletme sahibi başvuruyu personel listesindeki bir çalışanla eşleştirir. Eşleşene kadar çalışan hiçbir şey görmez.
--   * Çalışanın profilinde işletme YOKTUR (workspace_id boş): bu yüzden bütün tablo politikaları ona kapalıdır.
--     Kendi verisini yalnızca staff_me() ile, yalnızca eşleştiği çalışan için alır.

-- ───────────── Çalışan kodu ─────────────
create or replace function public.gen_staff_code() returns text
language sql volatile as $$
  select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + floor(random() * 31)::int, 1), '') from generate_series(1, 8);
$$;

alter table public.workspaces add column if not exists staff_code text;
update public.workspaces set staff_code = public.gen_staff_code() where staff_code is null;
alter table public.workspaces alter column staff_code set default public.gen_staff_code();
alter table public.workspaces alter column staff_code set not null;
create unique index if not exists ux_workspaces_staff_code on public.workspaces (staff_code);

-- ───────────── Başvuru / eşleşme ─────────────
create table if not exists public.staff_links (
  user_id      uuid   primary key references public.profiles(id) on delete cascade,
  workspace_id bigint not null references public.workspaces(id) on delete cascade,
  first_name   text   not null check (length(trim(first_name)) between 1 and 50),
  last_name    text   not null check (length(trim(last_name)) between 1 and 50),
  employee_id  bigint references public.employees(id) on delete set null,
  created_at   timestamptz not null default now(),
  matched_at   timestamptz
);
create index if not exists ix_staff_links_workspace on public.staff_links (workspace_id);
-- Bir çalışan kartına tek hesap bağlanır
create unique index if not exists ux_staff_links_employee on public.staff_links (employee_id) where employee_id is not null;
-- Politika yok: tabloya doğrudan kimse erişemez, yalnızca aşağıdaki işlevler.
alter table public.staff_links enable row level security;

-- Kişi şef olarak bir işletmeye girerse (firma kodu, e-postayla ekleme, işletme açma) çalışan başvurusu düşer.
create or replace function public.staff_link_clear() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.workspace_id is not null and old.workspace_id is distinct from new.workspace_id then
    delete from public.staff_links where user_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists staff_link_clear on public.profiles;
create trigger staff_link_clear after update of workspace_id on public.profiles for each row execute function public.staff_link_clear();

-- Çalışan kodu: işletmedeki herkes (sahip ve şefler) görür, çalışanlara gönderir.
create or replace function public.staff_code() returns text
language plpgsql stable security definer set search_path = public as $$
begin
  if public.my_workspace() is null then raise exception 'Giriş gerekli' using errcode = '42501'; end if;
  return (select staff_code from public.workspaces where id = public.my_workspace());
end $$;

create or replace function public.staff_reset_code() returns text
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if not public.is_admin() then raise exception 'Çalışan kodunu yalnızca işletme sahibi yenileyebilir.' using errcode = '42501'; end if;
  loop
    c := public.gen_staff_code();
    exit when not exists (select 1 from public.workspaces where staff_code = c);
  end loop;
  update public.workspaces set staff_code = c where id = public.my_workspace();
  return c;
end $$;

-- Çalışan kodla başvurur. Yanlış kod hata yerine {"error": ...} döndürür (deneme kaydı geri alınmasın diye).
create or replace function public.staff_join(code text, first_name text, last_name text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare ws public.workspaces; tries int; fn text := trim(coalesce(first_name, '')); ln text := trim(coalesce(last_name, ''));
begin
  if auth.uid() is null then raise exception 'Giriş gerekli' using errcode = '42501'; end if;
  if public.my_workspace() is not null then
    raise exception 'Bu hesap bir işletmenin yönetim panelinde. Çalışan girişi için ayrı bir hesapla kayıt olun.' using errcode = '42501';
  end if;
  if length(fn) < 1 or length(fn) > 50 then raise exception 'Adınızı yazın.' using errcode = '22023'; end if;
  if length(ln) < 1 or length(ln) > 50 then raise exception 'Soyadınızı yazın.' using errcode = '22023'; end if;
  delete from public.workspace_join_attempts where at < now() - interval '1 day';
  select count(*) into tries from public.workspace_join_attempts where user_id = auth.uid() and at > now() - interval '1 hour';
  if tries >= 10 then
    return jsonb_build_object('error', 'Çok fazla yanlış kod denendi. 1 saat sonra tekrar deneyin ya da kodu şefinizden kontrol edin.');
  end if;
  select * into ws from public.workspaces where staff_code = upper(regexp_replace(coalesce(code, ''), '[^A-Za-z0-9]', '', 'g'));
  if ws.id is null then
    insert into public.workspace_join_attempts (user_id) values (auth.uid());
    return jsonb_build_object('error', 'Bu çalışan kodu bulunamadı. Kodu şefinizden ya da işletme sahibinden kontrol edin.');
  end if;
  insert into public.staff_links (user_id, workspace_id, first_name, last_name)
    values (auth.uid(), ws.id, fn, ln)
    on conflict (user_id) do update set workspace_id = excluded.workspace_id, first_name = excluded.first_name, last_name = excluded.last_name,
      employee_id = null, matched_at = null, created_at = now();
  delete from public.workspace_join_attempts where user_id = auth.uid();
  return jsonb_build_object('name', ws.name);
end $$;

-- Çalışan başvurusunu geri alır (yanlış firma, yanlış hesap)
create or replace function public.staff_leave() returns void
language sql security definer set search_path = public as $$
  delete from public.staff_links where user_id = auth.uid();
$$;

-- İşletmenin çalışan başvuruları ve eşleşmeleri (sahip)
create or replace function public.staff_requests() returns table (user_id uuid, email text, first_name text, last_name text,
  employee_id bigint, employee_name text, created_at timestamptz, matched_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Çalışan eşleştirmeyi yalnızca işletme sahibi yapabilir.' using errcode = '42501'; end if;
  return query
    select l.user_id, p.email, l.first_name, l.last_name, l.employee_id, e.full_name, l.created_at, l.matched_at
    from public.staff_links l join public.profiles p on p.id = l.user_id
    left join public.employees e on e.id = l.employee_id
    where l.workspace_id = public.my_workspace()
    order by (l.employee_id is not null), l.created_at desc;
end $$;

-- Sahip başvuruyu bir çalışan kartıyla eşleştirir; emp boş verilirse eşleşmeyi kaldırır.
create or replace function public.staff_match(member uuid, emp bigint) returns void
language plpgsql security definer set search_path = public as $$
declare ws bigint := public.my_workspace(); other text;
begin
  if not public.is_admin() then raise exception 'Çalışan eşleştirmeyi yalnızca işletme sahibi yapabilir.' using errcode = '42501'; end if;
  if not exists (select 1 from public.staff_links where user_id = member and workspace_id = ws) then
    raise exception 'Bu başvuru bulunamadı.' using errcode = 'P0002';
  end if;
  if emp is not null then
    if not exists (select 1 from public.employees where id = emp and workspace_id = ws) then
      raise exception 'Bu çalışan işletmenizde yok.' using errcode = 'P0002';
    end if;
    select l.first_name || ' ' || l.last_name into other from public.staff_links l where l.employee_id = emp and l.user_id <> member;
    if other is not null then
      raise exception 'Bu çalışan kartı zaten başka bir hesapla (%) eşleşmiş. Önce o eşleşmeyi kaldırın.', other using errcode = '22023';
    end if;
  end if;
  update public.staff_links set employee_id = emp, matched_at = case when emp is null then null else now() end
    where user_id = member and workspace_id = ws;
end $$;

-- Sahip başvuruyu siler (çalışan bir daha görmez; isterse kodla yeniden başvurur)
create or replace function public.staff_remove(member uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Çalışan eşleştirmeyi yalnızca işletme sahibi yapabilir.' using errcode = '42501'; end if;
  delete from public.staff_links where user_id = member and workspace_id = public.my_workspace();
end $$;

-- Çalışanın kendi ekranı: eşleşmediyse yalnızca başvuru bilgisi; eşleştiyse o ayın puantajı, mesaisi ve bordrosu.
-- period: 'YYYY-MM'
create or replace function public.staff_me(period text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare l public.staff_links; ws_name text; e public.employees; d1 date; d2 date; res jsonb;
begin
  if auth.uid() is null then raise exception 'Giriş gerekli' using errcode = '42501'; end if;
  select * into l from public.staff_links where user_id = auth.uid();
  if l.user_id is null or public.my_workspace() is not null then return null; end if;
  select name into ws_name from public.workspaces where id = l.workspace_id;
  res := jsonb_build_object('workspaceName', ws_name, 'firstName', l.first_name, 'lastName', l.last_name, 'matched', false);
  if l.employee_id is null then return res; end if;
  select * into e from public.employees where id = l.employee_id and workspace_id = l.workspace_id;
  if e.id is null then return res; end if;
  if coalesce(period, '') !~ '^\d{4}-(0[1-9]|1[0-2])$' then raise exception 'Geçersiz ay' using errcode = '22023'; end if;
  d1 := (period || '-01')::date;
  d2 := (d1 + interval '1 month' - interval '1 day')::date;
  return res || jsonb_build_object(
    'matched', true,
    'period', period,
    'employee', jsonb_build_object('fullName', e.full_name, 'position', e.position, 'monthlySalaryKurus', e.monthly_salary_kurus,
                                   'overtimeRateKurus', e.overtime_rate_kurus, 'startDate', e.start_date, 'endDate', e.end_date, 'status', e.status),
    'statuses', coalesce((select jsonb_agg(jsonb_build_object('code', s.code, 'short', s.short, 'label', s.label, 'color', s.color,
                                   'paidHalf', s.paid_half, 'workedHalf', s.worked_half, 'isSystem', s.is_system, 'sortOrder', s.sort_order) order by s.sort_order, s.code)
                          from public.attendance_statuses s where s.workspace_id = l.workspace_id), '[]'::jsonb),
    'attendance', coalesce((select jsonb_agg(jsonb_build_object('date', a.date, 'status', a.status) order by a.date)
                            from public.attendance a where a.employee_id = e.id and a.workspace_id = l.workspace_id and a.date between d1 and d2), '[]'::jsonb),
    'overtime', coalesce((select jsonb_agg(jsonb_build_object('date', o.date, 'startTime', o.start_time, 'endTime', o.end_time,
                                   'workedMinutes', o.worked_minutes, 'totalKurus', o.total_kurus, 'description', o.description) order by o.date, o.start_time)
                          from public.overtime_records o where o.employee_id = e.id and o.workspace_id = l.workspace_id and o.date between d1 and d2), '[]'::jsonb),
    'dailyMinWageKurus', coalesce((select nullif(value, '')::bigint from public.settings
                                   where workspace_id = l.workspace_id and key = 'dailyMinWageKurus' and value ~ '^\d+$'), 0),
    'payroll', (select jsonb_build_object('paidHalfDays', p.paid_half_days, 'monthlySalaryKurus', p.monthly_salary_kurus, 'normalKurus', p.normal_kurus,
                                   'overtimeMinutes', p.overtime_minutes, 'overtimeKurus', p.overtime_kurus, 'totalKurus', p.total_kurus, 'isPaid', x.is_paid)
                from public.payrolls p join public.expenses x on x.id = p.expense_id
                where p.employee_id = e.id and p.workspace_id = l.workspace_id and p.period = staff_me.period)
  );
end $$;

-- me_json: işletmesi olmayan hesap çalışan başvurusu yaptıysa "staff" alanı dolu gelir (sosyal.sql'deki sürümün devamı).
create or replace function public.me_json() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', p.id, 'email', p.email, 'fullName', p.full_name, 'role', case when p.workspace_role = 'owner' then 'admin' else 'chief' end,
           'workspaceId', p.workspace_id, 'workspaceRole', p.workspace_role, 'workspaceName', w.name,
           'kvkkConsent', p.kvkk_consent_at is not null,
           'staff', (select jsonb_build_object('workspaceName', sw.name, 'firstName', l.first_name, 'lastName', l.last_name, 'matched', l.employee_id is not null)
                     from public.staff_links l join public.workspaces sw on sw.id = l.workspace_id
                     where l.user_id = p.id and p.workspace_id is null),
           'siteIds', coalesce((select jsonb_agg(m.site_id order by m.site_id) from public.site_members m
                                join public.sites s on s.id = m.site_id where m.user_id = p.id and s.workspace_id = p.workspace_id), '[]'::jsonb))
  from public.profiles p left join public.workspaces w on w.id = p.workspace_id where p.id = auth.uid();
$$;

revoke all on function public.gen_staff_code(), public.staff_link_clear(), public.staff_code(), public.staff_reset_code(),
  public.staff_join(text, text, text), public.staff_leave(), public.staff_requests(), public.staff_match(uuid, bigint),
  public.staff_remove(uuid), public.staff_me(text) from public, anon;
grant execute on function public.staff_code(), public.staff_reset_code(), public.staff_join(text, text, text), public.staff_leave(),
  public.staff_requests(), public.staff_match(uuid, bigint), public.staff_remove(uuid), public.staff_me(text) to authenticated;

