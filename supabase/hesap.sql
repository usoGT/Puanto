-- Puanto hesap silme (ekip.sql'den SONRA çalıştırılır; tekrar çalıştırmak güvenlidir).
-- Apple ve KVKK gereği kullanıcı hesabını uygulamanın içinden kalıcı olarak silebilir.
--   * Şef / çalışan: yalnızca kendi hesabı silinir. Yazdığı kayıtlar firmanın verisidir, firmada kalır
--     (kayıtlardaki "yazan kişi" bağı boşalır).
--   * İşletme sahibi: işletme de bütün verisiyle (çalışanlar, puantaj, bordro, giderler…) silinir;
--     firmadaki diğer kişiler işletmesiz kalır ve yeni bir işletme kurabilir ya da başka birine katılabilir.
-- Yanlışlıkla silinmesin diye kullanıcı kendi e-posta adresini yazarak onaylar.

create or replace function public.account_delete(confirm_email text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me public.profiles; t record; ws_deleted boolean := false;
begin
  if auth.uid() is null then raise exception 'Giriş gerekli' using errcode = '42501'; end if;
  select * into me from public.profiles where id = auth.uid();
  if me.id is null then raise exception 'Hesap bulunamadı.' using errcode = 'P0002'; end if;
  if lower(trim(coalesce(confirm_email, ''))) <> lower(me.email) then
    raise exception 'Yazdığınız e-posta adresi hesabınızla eşleşmiyor.' using errcode = '22023';
  end if;

  if me.workspace_id is not null and me.workspace_role = 'owner' then
    set constraints all deferred;
    -- Bağlı tablolardan başlayarak işletmenin bütün kayıtları
    for t in select * from public.sync_tables() order by ord desc loop
      execute format('delete from public.%I where workspace_id = $1', t.tbl) using me.workspace_id;
    end loop;
    delete from public.workspaces where id = me.workspace_id;
    delete from public.sync_deletes where workspace_id = me.workspace_id;
    ws_deleted := true;
  end if;

  -- Profil, site üyelikleri, deneme kayıtları auth.users'a bağlı olarak silinir
  delete from public.workspace_invites where lower(email) = lower(me.email);
  delete from auth.users where id = me.id;
  return jsonb_build_object('workspaceDeleted', ws_deleted);
end $$;

revoke all on function public.account_delete(text) from public, anon;
grant execute on function public.account_delete(text) to authenticated;
