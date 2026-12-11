-- 010 · Funções que o site (startechpt.github.io) já chama e que faltavam na base de dados
--  · site_prices()          → preços da app por cima do catalogo.json (a app é a base dos preços)
--  · order_public(p_token)  → página pública do pedido (#p/<token>), sem telemóvel nem morada
--  · order_confirm(p_token) → o cliente confirma o pedido nessa página
-- Seguro de correr mais de uma vez.

-- 1) Token público por pedido (link enviado ao cliente pela app) + data em que o cliente confirmou
alter table orders add column if not exists public_token text;
alter table orders add column if not exists confirmed_at timestamptz;
update orders set public_token = replace(gen_random_uuid()::text, '-', '') where public_token is null;
alter table orders alter column public_token set default replace(gen_random_uuid()::text, '-', '');
alter table orders alter column public_token set not null;
create unique index if not exists orders_public_token_key on orders (public_token);

-- 2) Preços para o site (mesmo formato que o applyPrices() do index.html espera)
create or replace function site_prices() returns jsonb
language sql security definer stable set search_path = public as $$
  select jsonb_build_object(
    'linux', coalesce((
      select jsonb_object_agg(m.site_id, p.precos) from models m
      join lateral (
        select jsonb_object_agg(regexp_replace(v.label, '\D', '', 'g'), v.price) as precos
        from model_versions v where v.model_id = m.id and regexp_replace(v.label, '\D', '', 'g') in ('64', '128')
      ) p on p.precos is not null
      where m.site_id is not null and m.active and m.system = 'linux'), '{}'::jsonb),
    'android', coalesce((
      select jsonb_object_agg(m.site_id, jsonb_build_object('v', p.v)) from models m
      join lateral (
        select jsonb_agg(v.price order by v.sort, v.price) as v from model_versions v where v.model_id = m.id
      ) p on p.v is not null
      where m.site_id is not null and m.active and m.system = 'android'), '{}'::jsonb),
    'acc', coalesce((select jsonb_object_agg(a.key, a.price) from accessories a where a.active and a.price is not null), '{}'::jsonb),
    'opcoes', coalesce((select jsonb_object_agg(o.code, o.price) from android_options o), '{}'::jsonb)
  );
$$;

-- 3) Pedido público: só quem tem o link (token de 32 caracteres) vê; sem telemóvel, e-mail nem morada
create or replace function order_public(p_token text) returns jsonb
language sql security definer stable set search_path = public as $$
  select case when o.id is null then jsonb_build_object('ok', false) else jsonb_build_object(
    'ok', true, 'ref', o.ref, 'status', o.status, 'first_name', split_part(btrim(o.name), ' ', 1),
    'created_at', o.created_at, 'confirmed_at', o.confirmed_at, 'paid_at', o.paid_at, 'shipped_at', o.shipped_at,
    'tracking', o.tracking, 'ship_method', o.ship_method, 'delivery', o.delivery, 'ship_cost', o.ship_cost,
    'subtotal', o.subtotal, 'total', o.total, 'payment', o.payment, 'preorder', o.preorder,
    'items', coalesce((select jsonb_agg(jsonb_build_object('name', i->>'name', 'desc', i->>'desc', 'color', i->>'color',
                        'price', i->'price', 'qty', coalesce((i->>'qty')::int, 1))) from jsonb_array_elements(o.items) i),
                      jsonb_build_array(jsonb_build_object('name', o.model_name, 'desc', o.extras, 'color', o.color, 'price', o.total, 'qty', 1))),
    'pay', (select jsonb_build_object('mbway', s.value->>'mbway', 'iban', nullif(s.value->>'iban', ''), 'titular', s.value->>'titular')
            from settings s where s.key = 'pagamento')) end
  from (select 1) x left join orders o on length(coalesce(p_token, '')) >= 24 and o.public_token = btrim(p_token)
  limit 1;
$$;

-- 4) O cliente confirma o pedido (só marca a data; o estado continua a ser mudado na app) + aviso ntfy
create or replace function order_confirm(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_ref text; v_topic text;
begin
  if length(coalesce(p_token, '')) < 24 then return jsonb_build_object('ok', false); end if;
  update orders set confirmed_at = now()
    where public_token = btrim(p_token) and confirmed_at is null and status not in ('cancelado')
    returning ref into v_ref;
  if v_ref is null then return jsonb_build_object('ok', exists (select 1 from orders where public_token = btrim(p_token))); end if;
  select value #>> '{}' into v_topic from settings where key = 'ntfy_topic';
  if v_topic is not null then
    begin
      perform net.http_post(url := 'https://ntfy.sh',
        body := jsonb_build_object('topic', v_topic, 'title', 'Cliente confirmou ' || v_ref,
          'message', 'O cliente confirmou o pedido ' || v_ref || ' no site.', 'tags', jsonb_build_array('white_check_mark'),
          'click', 'https://console-manager.pages.dev/pedidos/'));
    exception when others then null;
    end;
  end if;
  return jsonb_build_object('ok', true, 'ref', v_ref);
end $$;

revoke all on function site_prices() from public;
revoke all on function order_public(text) from public;
revoke all on function order_confirm(text) from public;
grant execute on function site_prices() to anon, authenticated;
grant execute on function order_public(text) to anon, authenticated;
grant execute on function order_confirm(text) to anon, authenticated;

notify pgrst, 'reload schema';
