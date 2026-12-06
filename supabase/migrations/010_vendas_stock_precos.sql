-- 010 · Vendas da app (presenciais / WhatsApp), stock automático, link de confirmação para o cliente
--       e preços editados na app (o site lê-os em direto).  Dez 2026.

-- 1) Pedidos: link público para o cliente confirmar e pagar; origem 'app'
alter table orders add column if not exists public_token uuid not null default gen_random_uuid();
create unique index if not exists orders_public_token_key on orders (public_token);
alter table orders add column if not exists confirmed_at timestamptz;
alter table orders add column if not exists stock_log text;
alter table orders drop constraint if exists orders_delivery_check;
alter table orders add constraint orders_delivery_check check (delivery in ('maos_faro','registado','expresso','cobranca'));

-- 2) Stock dos cartões microSD (não aparecem no site: active = false). Quantidades: na app > Acessórios.
insert into accessories (key, console_site_id, name, price, weight_g, active, sort) values
 ('microsd|kioxia-64', null, 'MicroSD Kioxia Exceria G2 64GB', null, 1, false, 900),
 ('microsd|kioxia-128', null, 'MicroSD Kioxia Exceria G2 128GB', null, 1, false, 901),
 ('microsd|samsung-128', null, 'MicroSD Samsung EVO Plus 128GB', null, 1, false, 902),
 ('microsd|samsung-256', null, 'MicroSD Samsung EVO Plus 256GB', null, 1, false, 903),
 ('microsd|samsung-512', null, 'MicroSD Samsung EVO Plus 512GB', null, 1, false, 904),
 ('microsd|samsung-1000', null, 'MicroSD Samsung EVO Plus 1TB', null, 1, false, 905)
on conflict (key) do nothing;
insert into accessory_stock (key, color, qty) select key, '', 0 from accessories where key like 'microsd|%'
on conflict (key, color) do nothing;
-- bolsa incluída da Miyoo Flip / RG35XX SP etc. já existem (…|bolsa-incluida)

-- 3) Página pública do pedido (o cliente abre o link enviado por WhatsApp): sem morada nem dados pessoais completos
create or replace function order_public(p_token uuid) returns jsonb
language sql security definer stable set search_path = public as $$
  select case when o.id is null then jsonb_build_object('ok', false) else jsonb_build_object(
    'ok', true, 'ref', o.ref, 'status', o.status, 'first_name', split_part(o.name, ' ', 1), 'created_at', o.created_at,
    'confirmed_at', o.confirmed_at, 'paid_at', o.paid_at, 'shipped_at', o.shipped_at, 'tracking', o.tracking,
    'ship_method', o.ship_method, 'delivery', o.delivery, 'payment', o.payment,
    'subtotal', o.subtotal, 'ship_cost', o.ship_cost, 'total', o.total,
    'items', coalesce((select jsonb_agg(jsonb_build_object('name', i->>'name', 'desc', i->>'desc', 'color', i->>'color',
        'qty', coalesce((i->>'qty')::int, 1), 'price', (i->>'price')::numeric, 'site_id', i->>'site_id', 'key', i->>'key'))
        from jsonb_array_elements(o.items) i), '[]'::jsonb),
    'pay', (select value from settings where key = 'pagamento')) end
  from (select 1) x left join orders o on o.public_token = p_token
  limit 1;
$$;

-- O cliente confirma o pedido pelo link: passa a "confirmado" e o dono é avisado (ntfy)
create or replace function order_confirm(p_token uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype; v_topic text;
begin
  select * into o from orders where public_token = p_token for update;
  if not found then return jsonb_build_object('ok', false); end if;
  if o.status in ('novo', 'contactado') then
    update orders set status = 'confirmado', confirmed_at = now() where id = o.id;
    select value #>> '{}' into v_topic from settings where key = 'ntfy_topic';
    if v_topic is not null then
      begin
        perform net.http_post(url := 'https://ntfy.sh',
          body := jsonb_build_object('topic', v_topic, 'title', 'Pedido ' || o.ref || ' confirmado pelo cliente',
            'message', o.model_name || ' · ' || o.total || ' €', 'tags', jsonb_build_array('white_check_mark'), 'priority', 4,
            'click', 'https://console-manager.pages.dev/pedidos/'));
      exception when others then null;
      end;
    end if;
  elsif o.confirmed_at is null then
    update orders set confirmed_at = now() where id = o.id;
  end if;
  return jsonb_build_object('ok', true, 'status', (select status from orders where id = o.id));
end $$;

-- 4) Preços para o site, lidos em direto da app (o site usa-os por cima do catalogo.json)
create or replace function site_prices() returns jsonb
language sql security definer stable set search_path = public as $$
  select jsonb_build_object(
    'linux', coalesce((select jsonb_object_agg(m.site_id, (
        select jsonb_object_agg(regexp_replace(v.label, '\D', '', 'g'), v.price) from model_versions v
        where v.model_id = m.id and regexp_replace(v.label, '\D', '', 'g') in ('64', '128')))
      from models m where m.site_id is not null and m.system = 'linux' and m.active), '{}'::jsonb),
    'android', coalesce((select jsonb_object_agg(m.site_id, jsonb_build_object(
        'v', (select jsonb_agg(v.price order by v.sort, v.price) from model_versions v where v.model_id = m.id),
        'bolsa', m.bag_price))
      from models m where m.site_id is not null and m.system = 'android' and m.active), '{}'::jsonb),
    'acc', coalesce((select jsonb_object_agg(a.key, a.price) from accessories a where a.price is not null), '{}'::jsonb),
    'opcoes', coalesce((select jsonb_object_agg(o.code, o.price) from android_options o), '{}'::jsonb)
  );
$$;

revoke all on function order_public(uuid) from public;
revoke all on function order_confirm(uuid) from public;
revoke all on function site_prices() from public;
grant execute on function order_public(uuid) to anon, authenticated;
grant execute on function order_confirm(uuid) to anon, authenticated;
grant execute on function site_prices() to anon, authenticated;

-- 5) Preços passam a ser editados na app: a sincronização noturna do Excel deixa de mexer em preços
--    (continua a aceitar pesos dos acessórios). Para voltar ao Excel: settings 'precos_da_app' = false.
insert into settings (key, value) values ('precos_da_app', 'true'::jsonb) on conflict (key) do nothing;

create or replace function sync_catalog_excel(p_token text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_tok text; n_lin int := 0; n_and int := 0; n_bag int := 0; n_acc int := 0; n_opt int := 0; x jsonb; k text; i int;
begin
  select value #>> '{}' into v_tok from settings where key = 'sync_token';
  if v_tok is null or p_token is distinct from v_tok then raise exception 'Chave inválida'; end if;

  -- Linux: versões "64GB" / "128GB"
  for x in select * from jsonb_array_elements(coalesce(p->'linux', '[]')) loop
    for k in select jsonb_object_keys(x->'precos') loop
      update model_versions v set price = (x->'precos'->>k)::numeric
        from models m where m.id = v.model_id and m.site_id = x->>'id'
        and regexp_replace(v.label, '\D', '', 'g') = k and v.price is distinct from (x->'precos'->>k)::numeric;
      get diagnostics i = row_count; n_lin := n_lin + i;
    end loop;
  end loop;

  -- Android: variantes pela ordem (só se o número de versões for igual)
  for x in select * from jsonb_array_elements(coalesce(p->'android', '[]')) loop
    with vv as (select v.id, row_number() over (order by v.sort, v.price) - 1 as ix, count(*) over () as n
                from model_versions v join models m on m.id = v.model_id where m.site_id = x->>'id')
    update model_versions t set price = (x->'variantes'->>vv.ix::int)::numeric
      from vv where t.id = vv.id and vv.n = jsonb_array_length(x->'variantes')
      and t.price is distinct from (x->'variantes'->>vv.ix::int)::numeric;
    get diagnostics i = row_count; n_and := n_and + i;
    if x ? 'bolsa' then
      update models set bag_price = nullif(x->>'bolsa', '')::numeric where site_id = x->>'id' and bag_price is distinct from nullif(x->>'bolsa', '')::numeric;
      get diagnostics i = row_count; n_bag := n_bag + i;
    end if;
  end loop;

  -- Acessórios (preço e peso)
  for x in select * from jsonb_array_elements(coalesce(p->'acc', '[]')) loop
    update accessories set price = nullif(x->>'price', '')::numeric, weight_g = nullif(x->>'g', '')::int
      where key = x->>'key' and (price is distinct from nullif(x->>'price', '')::numeric or weight_g is distinct from nullif(x->>'g', '')::int);
    get diagnostics i = row_count; n_acc := n_acc + i;
  end loop;

  -- Opções Android (A, B, C...)
  for x in select * from jsonb_array_elements(coalesce(p->'opcoes', '[]')) loop
    update android_options set price = (x->>'p')::numeric where code = x->>'id' and price is distinct from (x->>'p')::numeric;
    get diagnostics i = row_count; n_opt := n_opt + i;
  end loop;

  insert into settings (key, value) values ('ultima_sync', to_jsonb(now()::text))
    on conflict (key) do update set value = excluded.value;
  return jsonb_build_object('ok', true, 'linux', n_lin, 'android', n_and, 'bolsas', n_bag, 'acessorios', n_acc, 'opcoes', n_opt);
end $$;


create or replace function sync_catalog(p_token text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_tok text; n_acc int := 0; x jsonb; i int; v_app boolean;
begin
  select coalesce((value #>> '{}')::boolean, true) into v_app from settings where key = 'precos_da_app';
  if not coalesce(v_app, true) then return sync_catalog_excel(p_token, p); end if;
  select value #>> '{}' into v_tok from settings where key = 'sync_token';
  if v_tok is null or p_token is distinct from v_tok then raise exception 'Chave inválida'; end if;
  for x in select * from jsonb_array_elements(coalesce(p->'acc', '[]')) loop
    update accessories set weight_g = nullif(x->>'g', '')::int
      where key = x->>'key' and weight_g is distinct from nullif(x->>'g', '')::int;
    get diagnostics i = row_count; n_acc := n_acc + i;
  end loop;
  insert into settings (key, value) values ('ultima_sync', to_jsonb(now()::text)) on conflict (key) do update set value = excluded.value;
  return jsonb_build_object('ok', true, 'precos', 'editados na app (Excel ignorado)', 'pesos_acessorios', n_acc);
end $$;
revoke all on function sync_catalog_excel(text, jsonb) from public;
revoke all on function sync_catalog(text, jsonb) from public;
grant execute on function sync_catalog(text, jsonb) to anon, authenticated;

notify pgrst, 'reload schema';
