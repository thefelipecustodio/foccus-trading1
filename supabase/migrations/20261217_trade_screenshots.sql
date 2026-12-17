insert into storage.buckets (id, name, public)
values ('trade-screenshots', 'trade-screenshots', false)
on conflict (id) do update set public = false;

drop policy if exists "users_own_trade_screenshots_select" on storage.objects;
create policy "users_own_trade_screenshots_select"
on storage.objects for select to authenticated
using (bucket_id = 'trade-screenshots' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "users_own_trade_screenshots_insert" on storage.objects;
create policy "users_own_trade_screenshots_insert"
on storage.objects for insert to authenticated
with check (bucket_id = 'trade-screenshots' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "users_own_trade_screenshots_update" on storage.objects;
create policy "users_own_trade_screenshots_update"
on storage.objects for update to authenticated
using (bucket_id = 'trade-screenshots' and (storage.foldername(name))[1] = (select auth.uid())::text)
with check (bucket_id = 'trade-screenshots' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "users_own_trade_screenshots_delete" on storage.objects;
create policy "users_own_trade_screenshots_delete"
on storage.objects for delete to authenticated
using (bucket_id = 'trade-screenshots' and (storage.foldername(name))[1] = (select auth.uid())::text);
