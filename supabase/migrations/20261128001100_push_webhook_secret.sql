-- حوّلي: سر مخصص لاستدعاء send-push
-- بدل مقارنة مفتاح service_role (صيغته تتغير بين المشاريع: JWT أو sb_secret_...)،
-- تستخدم قاعدة البيانات و send-push سراً عشوائياً مشتركاً بينهما فقط:
--   Vault:            push_webhook_secret
--   Edge Function:    PUSH_WEBHOOK_SECRET  (supabase secrets set)
-- ولا تحتاج قاعدة البيانات نسخة من مفتاح service_role.

create or replace function private.notify(p_event text, p_recipients uuid[], p_data jsonb)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_url text;
  v_secret text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'send_push_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'push_webhook_secret';
  if v_url is null or v_secret is null then
    raise warning 'send-push is not configured in Vault (send_push_url / push_webhook_secret)';
    return;
  end if;

  perform net.http_post(
    url     := v_url,
    body    := jsonb_build_object(
                 'event', p_event,
                 'recipients', coalesce(to_jsonb(p_recipients), '[]'::jsonb),
                 'data', coalesce(p_data, '{}'::jsonb)
               ),
    headers := jsonb_build_object(
                 'Content-Type', 'application/json',
                 'Authorization', 'Bearer ' || v_secret
               ),
    timeout_milliseconds := 5000
  );
exception when others then
  raise warning 'notify(%) failed: %', p_event, sqlerrm;
end;
$$;

revoke execute on function private.notify(text, uuid[], jsonb) from public, anon, authenticated;

-- مفتاح service_role لم يعد مطلوباً في Vault
delete from vault.secrets where name = 'service_role_key';
