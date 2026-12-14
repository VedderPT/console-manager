-- 012 · Propostas e alteração de pedidos (14 dez 2026, pedido do Dário)
--  · Estado novo "proposta": pedido montado pelo Dário no site (modo loja) e enviado ao cliente para confirmar.
--  · loja_pin (settings): chave do "modo loja" do site. A app lê-a (utilizador autenticado) e abre o site com ela.
--  · order_edit_data(token, pin) → dados para reabrir o pedido no formulário do site (dados pessoais só com o PIN).
--  · order_save(token, p, pin, confirm) → cria proposta (só com PIN), altera um pedido e/ou confirma-o.
--      Cliente (sem PIN): só enquanto o pedido não está pago (proposta, novo, contactado, confirmado).
--      Loja (com PIN): qualquer estado, sem confirmar em nome do cliente.
--  · order_public passa a devolver "editable".
-- Seguro de correr mais de uma vez.

alter table orders drop constraint if exists orders_status_check;
alter table orders add constraint orders_status_check check (status in
  ('proposta','novo','contactado','confirmado','pago','a_configurar','enviado','entregue','cancelado'));

insert into settings (key, value)
  values ('loja_pin', to_jsonb(substr(replace(gen_random_uuid()::text, '-', ''), 1, 20)))
  on conflict (key) do nothing;

create or replace function loja_pin_ok(p_pin text) returns boolean
language sql security definer stable set search_path = public as $$
  select length(coalesce(p_pin, '')) >= 12 and exists (select 1 from settings where key = 'loja_pin' and value #>> '{}' = btrim(p_pin));
$$;

-- só para o site confirmar que o PIN guardado ainda é válido (não devolve nada além de true/false)
create or replace function loja_check(p_pin text) returns boolean
language sql security definer stable set search_path = public as $$ select loja_pin_ok(p_pin); $$;

create or replace function order_edit_data(p_token text, p_pin text default null) returns jsonb
language plpgsql security definer stable set search_path = public as $$
declare o orders%rowtype; v_shop boolean := loja_pin_ok(p_pin);
begin
  if length(coalesce(p_token, '')) < 24 then return jsonb_build_object('ok', false); end if;
  select * into o from orders where public_token = btrim(p_token);
  if not found then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true, 'ref', o.ref, 'status', o.status, 'shop', v_shop,
    'editable', v_shop or (o.status in ('proposta','novo','contactado','confirmado') and o.paid_at is null),
    'items', coalesce(o.items, '[]'::jsonb), 'ship', case when o.status = 'proposta' then o.ship_method else coalesce(o.ship_method, o.delivery) end, 'dest', o.dest, 'payment', o.payment,
    'first_name', split_part(btrim(o.name), ' ', 1),
    'has_name', length(btrim(coalesce(o.name, ''))) >= 2 and o.name <> 'Cliente', 'has_phone', coalesce(o.phone, '') ~ '^\+?[0-9]{9,15}$',
    'has_address', length(btrim(coalesce(o.address, ''))) >= 8, 'stock_done', o.stock_done,
    'contact', case when v_shop then jsonb_build_object('name', o.name, 'phone', o.phone, 'email', o.email, 'address', o.address, 'notes', o.notes) else null end);
end $$;

create or replace function order_save(p_token text, p jsonb, p_pin text default null, p_confirm boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_shop boolean := loja_pin_ok(p_pin);
  o orders%rowtype;
  v_items jsonb := coalesce(p->'items', '[]'::jsonb);
  v_n int := jsonb_array_length(coalesce(p->'items', '[]'::jsonb));
  v_name text := nullif(btrim(coalesce(p->>'name', '')), '');
  v_phone text := nullif(regexp_replace(coalesce(p->>'phone', ''), '[^0-9+]', '', 'g'), '');
  v_email text := nullif(btrim(coalesce(p->>'email', '')), '');
  v_address text := nullif(btrim(coalesce(p->>'address', '')), '');
  v_notes text := nullif(btrim(coalesce(p->>'notes', '')), '');
  v_ship text := nullif(p->>'ship', '');
  v_pay text := nullif(btrim(coalesce(p->>'payment', '')), '');
  v_dest text := nullif(p->>'dest', '');
  v_shipc numeric := nullif(p->>'ship_cost', '')::numeric;
  v_sub numeric := 0; v_it jsonb; v_first text; v_m models%rowtype; v_pre boolean := false; v_topic text; v_new boolean := false;
  n_name text; n_phone text; n_email text; n_address text; n_notes text; n_ship text; n_delivery text; n_pay text; n_dest text; n_shipc numeric;
begin
  if v_n < 1 or v_n > 15 then raise exception 'O pedido tem de ter entre 1 e 15 artigos.'; end if;
  if length(v_items::text) > 30000 or length(coalesce(v_address, '')) > 300 or length(coalesce(v_notes, '')) > 800 then raise exception 'Texto demasiado longo.'; end if;
  if v_ship is not null and v_ship not in ('registado', 'expresso', 'cobranca', 'maos_faro') then raise exception 'Forma de envio inválida.'; end if;
  if v_pay = 'transf' then v_pay := 'transferencia'; end if;
  if v_pay is not null and v_pay not in ('mbway', 'transferencia', 'cobranca', 'maos') then raise exception 'Forma de pagamento inválida.'; end if;
  if v_phone is not null and v_phone !~ '^\+?[0-9]{9,15}$' then raise exception 'Indica um telemóvel válido.'; end if;
  if v_email is not null and (length(v_email) > 120 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then raise exception 'O e-mail não parece válido.'; end if;

  for v_it in select * from jsonb_array_elements(v_items) loop
    v_sub := v_sub + coalesce((v_it->>'price')::numeric, 0) * greatest(coalesce((v_it->>'qty')::int, 1), 1);
    if v_first is null then v_first := v_it->>'name'; end if;
    if v_it->>'kind' = 'consola' then
      select * into v_m from models where site_id = v_it->>'site_id';
      if found and not exists (select 1 from units where model_id = v_m.id and status = 'available') then v_pre := true; end if;
    end if;
  end loop;

  if p_token is null or btrim(p_token) = '' then
    -- nova proposta: só a loja
    if not v_shop then raise exception 'Sem permissão.'; end if;
    if (select count(*) from orders where created_at > now() - interval '1 hour') >= 60 then raise exception 'Demasiados pedidos numa hora.'; end if;
    insert into orders (ref, status, name, phone, email, model_name, extras, total, subtotal, ship_cost, ship_method, dest, weight_g,
                        delivery, payment, address, notes, preorder, consent_at, items, source)
    values ('ST-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)), 'proposta', coalesce(v_name, 'Cliente'), coalesce(v_phone, ''),
            v_email, coalesce(v_first, 'Pedido') || case when v_n > 1 then ' +' || (v_n - 1) else '' end, nullif(p->>'summary', ''),
            v_sub + coalesce(v_shipc, 0), v_sub, v_shipc, v_ship, coalesce(v_dest, 'cont'), nullif(p->>'weight', '')::int,
            coalesce(v_ship, 'registado'), v_pay, v_address, v_notes, v_pre, now(), v_items, 'proposta')
    returning * into o;
    return jsonb_build_object('ok', true, 'ref', o.ref, 'token', o.public_token, 'total', o.total, 'created', true);
  end if;

  select * into o from orders where public_token = btrim(p_token) and length(btrim(p_token)) >= 24 for update;
  if not found then raise exception 'Pedido não encontrado.'; end if;
  if not v_shop and (o.status not in ('proposta', 'novo', 'contactado', 'confirmado') or o.paid_at is not null) then
    raise exception 'Este pedido já não pode ser alterado no site. Fala connosco por WhatsApp.'; end if;

  -- dados pessoais: só substitui o que vier preenchido
  n_name := coalesce(v_name, o.name); n_phone := coalesce(v_phone, o.phone); n_email := coalesce(v_email, o.email);
  n_address := coalesce(v_address, o.address); n_notes := coalesce(v_notes, o.notes);
  n_ship := coalesce(v_ship, o.ship_method); n_delivery := coalesce(v_ship, o.delivery, 'registado');
  n_pay := coalesce(v_pay, o.payment); n_dest := coalesce(v_dest, o.dest);
  n_shipc := case when v_ship is not null then coalesce(v_shipc, 0) else o.ship_cost end;

  if p_confirm and not v_shop then
    if length(btrim(coalesce(n_name, ''))) < 2 or n_name = 'Cliente' then raise exception 'Indica o teu nome.'; end if;
    if coalesce(n_phone, '') !~ '^\+?[0-9]{9,15}$' then raise exception 'Indica um telemóvel válido.'; end if;
    if n_ship is null then raise exception 'Escolhe a forma de envio.'; end if;
    if n_ship <> 'maos_faro' and length(btrim(coalesce(n_address, ''))) < 8 then raise exception 'Indica a morada para o envio.'; end if;
    if n_pay is null then raise exception 'Escolhe a forma de pagamento.'; end if;
  end if;

  v_new := o.status = 'proposta' and p_confirm and not v_shop;
  update orders set items = v_items, subtotal = v_sub, total = v_sub + coalesce(n_shipc, 0),
    model_name = coalesce(v_first, 'Pedido') || case when v_n > 1 then ' +' || (v_n - 1) else '' end,
    extras = coalesce(nullif(p->>'summary', ''), extras), weight_g = coalesce(nullif(p->>'weight', '')::int, weight_g), preorder = v_pre,
    name = n_name, phone = n_phone, email = n_email, address = n_address, notes = n_notes, ship_method = n_ship,
    delivery = n_delivery, payment = n_pay, dest = n_dest, ship_cost = n_shipc,
    status = case when v_new then 'novo' else status end,
    confirmed_at = case when p_confirm and not v_shop then now() else confirmed_at end,
    internal_notes = case when not v_shop then trim(both E'\n' from coalesce(internal_notes, '') || E'\n' || to_char(now() at time zone 'Europe/Lisbon', 'DD/MM HH24:MI')
                       || ' · o cliente ' || case when p_confirm then 'alterou/confirmou' else 'alterou' end || ' o pedido no site') else internal_notes end
  where id = o.id returning * into o;

  if not v_shop then
    select value #>> '{}' into v_topic from settings where key = 'ntfy_topic';
    if v_topic is not null then
      begin
        perform net.http_post(url := 'https://ntfy.sh',
          body := jsonb_build_object('topic', v_topic,
            'title', case when v_new then 'Proposta aceite ' when p_confirm then 'Cliente confirmou ' else 'Cliente alterou ' end || o.ref,
            'message', coalesce(o.model_name, '') || ' · ' || o.total || ' €', 'tags', jsonb_build_array('pencil2'), 'priority', 4,
            'click', 'https://console-manager.pages.dev/pedidos/'));
      exception when others then null;
      end;
    end if;
  end if;
  return jsonb_build_object('ok', true, 'ref', o.ref, 'token', o.public_token, 'total', o.total, 'status', o.status, 'stock_done', o.stock_done);
end $$;

-- página pública: diz se o cliente ainda pode alterar
create or replace function order_public(p_token text) returns jsonb
language sql security definer stable set search_path = public as $$
  select case when o.id is null then jsonb_build_object('ok', false) else jsonb_build_object(
    'ok', true, 'ref', o.ref, 'status', o.status, 'first_name', case when o.name = 'Cliente' then '' else split_part(btrim(o.name), ' ', 1) end,
    'created_at', o.created_at, 'confirmed_at', o.confirmed_at, 'paid_at', o.paid_at, 'shipped_at', o.shipped_at,
    'tracking', o.tracking, 'ship_method', o.ship_method, 'delivery', o.delivery, 'ship_cost', o.ship_cost,
    'subtotal', o.subtotal, 'total', o.total, 'payment', o.payment, 'preorder', o.preorder,
    'editable', o.status in ('proposta','novo','contactado','confirmado') and o.paid_at is null,
    'items', coalesce((select jsonb_agg(jsonb_build_object('name', i->>'name', 'desc', i->>'desc', 'color', i->>'color',
                        'price', i->'price', 'qty', coalesce((i->>'qty')::int, 1))) from jsonb_array_elements(o.items) i),
                      jsonb_build_array(jsonb_build_object('name', o.model_name, 'desc', o.extras, 'color', o.color, 'price', o.total, 'qty', 1))),
    'pay', (select jsonb_build_object('mbway', s.value->>'mbway', 'iban', nullif(s.value->>'iban', ''), 'titular', s.value->>'titular')
            from settings s where s.key = 'pagamento')) end
  from (select 1) x left join orders o on length(coalesce(p_token, '')) >= 24 and o.public_token = btrim(p_token)
  limit 1;
$$;

-- o "Confirmo o pedido" simples não serve para propostas (faltam morada e dados): essas confirmam-se no formulário
create or replace function order_confirm(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_ref text; v_topic text;
begin
  if length(coalesce(p_token, '')) < 24 then return jsonb_build_object('ok', false); end if;
  update orders set confirmed_at = now()
    where public_token = btrim(p_token) and confirmed_at is null and status not in ('cancelado', 'proposta')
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

revoke all on function loja_pin_ok(text) from public, anon, authenticated;
revoke all on function loja_check(text) from public;
revoke all on function order_edit_data(text, text) from public;
revoke all on function order_save(text, jsonb, text, boolean) from public;
grant execute on function loja_check(text) to anon, authenticated;
grant execute on function order_edit_data(text, text) to anon, authenticated;
grant execute on function order_save(text, jsonb, text, boolean) to anon, authenticated;
grant execute on function order_public(text) to anon, authenticated;
grant execute on function order_confirm(text) to anon, authenticated;
