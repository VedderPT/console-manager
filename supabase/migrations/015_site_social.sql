-- Prova social para o site: só contagens agregadas, sem nomes, moradas nem contactos.
create or replace function site_social() returns jsonb
language sql security definer stable set search_path = public as $$
  select jsonb_build_object(
    'enviadas_30d', (select count(*) from orders o
                      where o.status in ('enviado','entregue')
                        and coalesce(o.shipped_at, o.created_at) > now() - interval '30 days'),
    'entregues_total', (select count(*) from orders o where o.status in ('enviado','entregue')),
    'ultimo_envio', (select max(coalesce(o.shipped_at, o.created_at)) from orders o
                      where o.status in ('enviado','entregue'))
  )
$$;
revoke all on function site_social() from public;
grant execute on function site_social() to anon, authenticated;
