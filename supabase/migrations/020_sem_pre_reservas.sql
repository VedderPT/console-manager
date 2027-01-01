-- 020 · Sem pré-reservas (pedido do Dário, 01/01/2027). O site já não deixa pedir o que está esgotado;
-- aqui a app recusa o pedido se o modelo estiver sem stock ou se o site marcar o artigo com pre=true
-- (cor esgotada na versão escolhida, cartão esgotado ou Brevemente). Quem quiser, usa o "Avisa-me".

create or replace function submit_order_v2(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_name text := btrim(coalesce(p->>'name', ''));
  v_phone text := regexp_replace(coalesce(p->>'phone', ''), '[^0-9+]', '', 'g');
  v_email text := nullif(btrim(coalesce(p->>'email', '')), '');
  v_address text := nullif(btrim(coalesce(p->>'address', '')), '');
  v_notes text := nullif(btrim(coalesce(p->>'notes', '')), '');
  v_ship text := coalesce(p->>'ship', '');
  v_pay text := nullif(btrim(coalesce(p->>'payment', '')), '');
  v_dest text := coalesce(nullif(p->>'dest', ''), 'cont');
  v_items jsonb := coalesce(p->'items', '[]'::jsonb);
  v_n int := jsonb_array_length(coalesce(p->'items', '[]'::jsonb));
  v_sub numeric := 0; v_shipc numeric := coalesce(nullif(p->>'ship_cost', '')::numeric, 0);
  v_it jsonb; v_ref text; v_topic text; v_first text; v_pg jsonb; v_m models%rowtype; v_pre boolean := false;
begin
  if coalesce(p->>'hp', '') <> '' then return jsonb_build_object('ok', true, 'ref', 'ST-000000', 'total', 0); end if;
  if coalesce(nullif(p->>'elapsed', '')::numeric, 0) < 3000 then raise exception 'Demasiado rápido. Tenta novamente.'; end if;
  if length(v_name) < 2 or length(v_name) > 80 then raise exception 'Indica o teu nome.'; end if;
  if v_phone !~ '^\+?[0-9]{9,15}$' then raise exception 'Indica um telemóvel válido.'; end if;
  if v_email is not null and (length(v_email) > 120 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then raise exception 'O e-mail não parece válido.'; end if;
  if v_ship not in ('registado', 'expresso', 'cobranca', 'maos_faro') then raise exception 'Escolhe a forma de envio.'; end if;
  if v_pay is not null and v_pay not in ('mbway', 'transf', 'cobranca', 'maos') then raise exception 'Forma de pagamento inválida.'; end if;
  if v_ship = 'maos_faro' and v_pay = 'cobranca' then raise exception 'Na entrega em mãos não há pagamento à cobrança.'; end if;
  if v_pay = 'maos' and v_ship <> 'maos_faro' then raise exception 'Pagamento em dinheiro só na entrega em mãos em Faro.'; end if;
  if v_ship = 'maos_faro' then v_shipc := 0; end if;
  if v_ship <> 'maos_faro' and (v_address is null or length(v_address) < 8) then raise exception 'Indica a morada para o envio.'; end if;
  if v_n < 1 or v_n > 15 then raise exception 'O pedido tem de ter entre 1 e 15 artigos.'; end if;
  if length(coalesce(v_address, '')) > 300 or length(coalesce(v_notes, '')) > 800 or length(v_items::text) > 20000 then raise exception 'Texto demasiado longo.'; end if;
  if (select count(*) from orders where phone = v_phone and created_at > now() - interval '1 hour') >= 3 then
    raise exception 'Já recebemos o teu pedido. Vamos contactar-te em breve.'; end if;
  if (select count(*) from orders where created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Muitos pedidos neste momento. Tenta daqui a pouco ou fala connosco por WhatsApp.'; end if;

  for v_it in select * from jsonb_array_elements(v_items) loop
    v_sub := v_sub + coalesce((v_it->>'price')::numeric, 0) * greatest(coalesce((v_it->>'qty')::int, 1), 1);
    if v_first is null then v_first := v_it->>'name'; end if;
    if v_it->>'kind' = 'consola' then
      select * into v_m from models where site_id = v_it->>'site_id';
      if (found and not exists (select 1 from units where model_id = v_m.id and status = 'available'))
         or coalesce(v_it->>'pre', '') = 'true' then
        raise exception '% % está esgotada. No site carrega em "Avisa-me quando chegar" e dizemos-te quando houver.',
          coalesce(v_it->>'name', 'A consola'), coalesce(nullif(v_it->>'color', ''), '');
      end if;
    end if;
  end loop;

  v_ref := 'ST-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  insert into orders (ref, name, phone, email, model_name, extras, total, subtotal, ship_cost, ship_method, dest, weight_g,
                      delivery, payment, address, notes, preorder, consent_at, items, source)
  values (v_ref, v_name, v_phone, v_email, coalesce(v_first, 'Pedido') || case when v_n > 1 then ' +' || (v_n - 1) else '' end,
          nullif(p->>'summary', ''), v_sub + v_shipc, v_sub, v_shipc, v_ship, v_dest, nullif(p->>'weight', '')::int,
          v_ship, case v_pay when 'transf' then 'transferencia' else v_pay end, v_address, v_notes, v_pre, now(), v_items, 'site');

  select value #>> '{}' into v_topic from settings where key = 'ntfy_topic';
  if v_topic is not null then
    begin
      perform net.http_post(url := 'https://ntfy.sh',
        body := jsonb_build_object('topic', v_topic, 'title', 'Novo pedido ' || v_ref || case when v_pre then ' (pré-reserva)' else '' end,
          'message', coalesce(v_first, '') || case when v_n > 1 then ' + ' || (v_n - 1) || ' artigo(s)' else '' end || ' · ' || (v_sub + v_shipc) || ' €',
          'tags', jsonb_build_array('shopping_cart'), 'priority', 4, 'click', 'https://console-manager.pages.dev/pedidos/'));
    exception when others then null;
    end;
  end if;
  select value into v_pg from settings where key = 'pagamento';
  return jsonb_build_object('ok', true, 'ref', v_ref, 'total', v_sub + v_shipc, 'preorder', v_pre,
    'mbway', v_pg->>'mbway', 'iban', nullif(v_pg->>'iban', ''), 'titular', v_pg->>'titular');
end $$;
grant execute on function submit_order_v2(jsonb) to anon, authenticated;
