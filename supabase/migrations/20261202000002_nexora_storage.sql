-- =====================================================================
-- NEXORA · Phase 1 · File storage
--   public-assets (public): u/<user_id>/...  profile photos, new-org logos
--                           o/<org_id>/...   logos, signatures, QR images
--   org-docs     (private): <org_id>/...     registration documents
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('public-assets', 'public-assets', true, 3145728, array['image/png','image/jpeg','image/webp']),
       ('org-docs', 'org-docs', false, 10485760, array['application/pdf','image/png','image/jpeg','image/webp'])
on conflict (id) do nothing;

create or replace function public.storage_org_perm(p_folder text, p_perm text) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  return public.has_org_perm(p_folder::uuid, p_perm);
exception when others then
  return false;
end $$;
revoke execute on function public.storage_org_perm(text, text) from public, anon;
grant execute on function public.storage_org_perm(text, text) to authenticated;

create policy nexora_assets_insert on storage.objects for insert to authenticated
with check (
  bucket_id = 'public-assets' and (
    ((storage.foldername(name))[1] = 'u' and (storage.foldername(name))[2] = auth.uid()::text)
    or ((storage.foldername(name))[1] = 'o' and public.storage_org_perm((storage.foldername(name))[2], 'settings'))
  )
);

create policy nexora_assets_delete on storage.objects for delete to authenticated
using (
  bucket_id = 'public-assets' and (
    ((storage.foldername(name))[1] = 'u' and (storage.foldername(name))[2] = auth.uid()::text)
    or ((storage.foldername(name))[1] = 'o' and public.storage_org_perm((storage.foldername(name))[2], 'settings'))
  )
);

create policy nexora_orgdocs_insert on storage.objects for insert to authenticated
with check (bucket_id = 'org-docs' and public.storage_org_perm((storage.foldername(name))[1], 'settings'));

create policy nexora_orgdocs_select on storage.objects for select to authenticated
using (bucket_id = 'org-docs' and (public.storage_org_perm((storage.foldername(name))[1], 'settings') or public.is_super_admin()));

create policy nexora_orgdocs_delete on storage.objects for delete to authenticated
using (bucket_id = 'org-docs' and public.storage_org_perm((storage.foldername(name))[1], 'settings'));
