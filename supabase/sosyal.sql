-- Puanto: Google / Apple ile giriş (ayrilis.sql'den SONRA çalıştırılır; tekrar çalıştırmak güvenlidir).
--   * Google/Apple ile açılan hesapta ad "full_name" yerine "name" alanında gelebilir: ikisine de bakılır.
--   * Bu girişlerde kayıt formu olmadığı için KVKK açık rızası girişten sonra ayrıca alınır:
--     me_json() rızanın verilip verilmediğini söyler (kvkkConsent), kvkk_consent() rızayı kaydeder.

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare ws bigint; consent timestamptz;
begin
  select workspace_id into ws from public.workspace_invites where lower(email) = lower(coalesce(new.email, '')) order by created_at limit 1;
  begin
    consent := nullif(new.raw_user_meta_data->>'kvkk_consent_at', '')::timestamptz;
  exception when others then
    consent := null;
  end;
  insert into public.profiles (id, email, full_name, workspace_id, workspace_role, kvkk_consent_at, kvkk_version)
  values (new.id, coalesce(new.email, ''),
          left(coalesce(nullif(new.raw_user_meta_data->>'full_name', ''), nullif(new.raw_user_meta_data->>'name', ''), ''), 100),
          ws, 'member',
          case when consent is not null then now() end, new.raw_user_meta_data->>'kvkk_version');
  if ws is not null then delete from public.workspace_invites where lower(email) = lower(coalesce(new.email, '')); end if;
  return new;
end $$;

create or replace function public.me_json() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', p.id, 'email', p.email, 'fullName', p.full_name, 'role', case when p.workspace_role = 'owner' then 'admin' else 'chief' end,
           'workspaceId', p.workspace_id, 'workspaceRole', p.workspace_role, 'workspaceName', w.name,
           'kvkkConsent', p.kvkk_consent_at is not null,
           'siteIds', coalesce((select jsonb_agg(m.site_id order by m.site_id) from public.site_members m
                                join public.sites s on s.id = m.site_id where m.user_id = p.id and s.workspace_id = p.workspace_id), '[]'::jsonb))
  from public.profiles p left join public.workspaces w on w.id = p.workspace_id where p.id = auth.uid();
$$;

-- Açık rıza: zaman sunucudan alınır, metin sürümü istemciden gelir.
create or replace function public.kvkk_consent(version text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Giriş gerekli' using errcode = '42501'; end if;
  if coalesce(trim(version), '') = '' or length(version) > 20 then raise exception 'Geçersiz metin sürümü' using errcode = '22023'; end if;
  update public.profiles set kvkk_consent_at = now(), kvkk_version = trim(version) where id = auth.uid();
end $$;

revoke all on function public.kvkk_consent(text) from public, anon;
grant execute on function public.kvkk_consent(text) to authenticated;
