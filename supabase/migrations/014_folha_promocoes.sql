-- Star Tech · ligação entre a app e a folha Google "StarTech 2027"
-- Colar tudo no Supabase > SQL Editor e carregar em Run. Seguro de correr mais de uma vez.
-- No fim aparece a CHAVE: copiar para a folha (menu Star Tech > Configurar ligação). Não a partilhar.

insert into settings (key, value)
values ('folha_token', to_jsonb(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')))
on conflict (key) do nothing;

-- Linhas de compra já somadas ao stock (para nunca somar duas vezes)
create table if not exists stock_receipts (
  line_id text primary key,
  created_at timestamptz not null default now()
);
alter table stock_receipts enable row level security;  -- sem políticas: só as funções abaixo lá chegam

create or replace function folha_ok(p_token text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from settings where key = 'folha_token' and value #>> '{}' = p_token) then
    raise exception 'Chave inválida';
  end if;
end $$;
revoke all on function folha_ok(text) from public, anon, authenticated;

-- Vendas pagas (e canceladas) + stock atual da app. Só leitura. Não devolve telefone, e-mail nem morada.
create or replace function folha_export(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform folha_ok(p_token);
  return jsonb_build_object(
    'orders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'ref', o.ref, 'status', o.status, 'date', coalesce(o.paid_at, o.created_at), 'name', o.name,
        'source', o.source, 'total', o.total, 'ship_cost', o.ship_cost, 'weight_g', o.weight_g, 'dest', o.dest,
        'ship', coalesce(o.ship_method, o.delivery), 'items', o.items, 'model_name', o.model_name, 'color', o.color
      ) order by coalesce(o.paid_at, o.created_at))
      from orders o
      where o.status in ('pago', 'a_configurar', 'enviado', 'entregue', 'cancelado')
        and coalesce(o.paid_at, o.created_at) >= timestamptz '2027-01-01 00:00 Europe/Lisbon'
    ), '[]'::jsonb),
    'consoles', coalesce((
      select jsonb_agg(x) from (
        select m.site_id, c.name as color, coalesce(v.label, '') as version, count(*) as qty
        from units u join models m on m.id = u.model_id join colors c on c.id = u.color_id
        left join model_versions v on v.id = u.version_id
        where u.status = 'available' and m.site_id is not null
        group by 1, 2, 3) x), '[]'::jsonb),
    'acc', coalesce((select jsonb_agg(jsonb_build_object('key', s.key, 'color', s.color, 'qty', s.qty))
      from accessory_stock s where s.key not like 'sd|%'), '[]'::jsonb)
  );
end $$;

-- Encomenda recebida: soma ao stock da app
create or replace function folha_receive(p_token text, p_lines jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  l jsonb; res jsonb := '[]'; v_m models%rowtype; v_color uuid; v_ver uuid; v_n int; v_qty int; v_unit uuid; v_key text; v_col text;
begin
  perform folha_ok(p_token);
  for l in select * from jsonb_array_elements(p_lines) loop
    begin
      if coalesce(l->>'id', '') = '' then raise exception 'linha sem identificador'; end if;
      v_qty := (l->>'qty')::int;
      if v_qty is null or v_qty < 1 or v_qty > 500 then raise exception 'quantidade inválida'; end if;
      if exists (select 1 from stock_receipts where line_id = l->>'id') then
        res := res || jsonb_build_object('id', l->>'id', 'ok', true, 'msg', 'já estava');
        continue;
      end if;
      if coalesce(l->>'site_id', '') <> '' then
        select * into v_m from models where site_id = l->>'site_id';
        if not found then raise exception 'modelo não existe na app'; end if;
        select id into v_color from colors where model_id = v_m.id and lower(name) = lower(l->>'color');
        if v_color is null then raise exception 'cor "%" não existe neste modelo na app', l->>'color'; end if;
        v_ver := null;
        if v_m.system = 'android' then
          select count(*) into v_n from model_versions where model_id = v_m.id;
          select id into v_ver from model_versions where model_id = v_m.id
            and (v_n = 1 or lower(label) = lower(coalesce(l->>'version', ''))) limit 1;
          if v_ver is null then raise exception 'indica a versão (coluna "App: versão" em Artigos)'; end if;
        end if;
        for i in 1..v_qty loop
          insert into units (model_id, color_id, version_id) values (v_m.id, v_color, v_ver) returning id into v_unit;
          insert into stock_movements (unit_id, model_id, kind, note) values (v_unit, v_m.id, 'in', 'folha: encomenda recebida');
        end loop;
      else
        v_key := l->>'key'; v_col := coalesce(l->>'color', '');
        if not exists (select 1 from accessories where key = v_key) then raise exception 'acessório não existe na app'; end if;
        if v_col = '' and exists (select 1 from accessory_stock where key = v_key and color <> '') then
          raise exception 'este acessório tem cores na app: dá entrada na app, em Acessórios';
        end if;
        insert into accessory_stock (key, color, qty) values (v_key, v_col, v_qty)
          on conflict (key, color) do update set qty = accessory_stock.qty + excluded.qty;
        insert into accessory_movements (key, color, delta, note) values (v_key, v_col, v_qty, 'folha: encomenda recebida');
      end if;
      insert into stock_receipts (line_id) values (l->>'id');
      res := res || jsonb_build_object('id', l->>'id', 'ok', true, 'msg', 'somado');
    exception when others then
      res := res || jsonb_build_object('id', l->>'id', 'ok', false, 'msg', sqlerrm);
    end;
  end loop;
  return res;
end $$;

revoke all on function folha_export(text) from public;
revoke all on function folha_receive(text, jsonb) from public;
grant execute on function folha_export(text) to anon, authenticated;
grant execute on function folha_receive(text, jsonb) to anon, authenticated;
-- Promoções para escoar stock: desconto em € por modelo (definido na app), só enquanto houver stock
create or replace function promo_off(p_site text) returns numeric
language sql security definer stable set search_path = public as $$
  select case when exists (select 1 from units u join models m on m.id = u.model_id where m.site_id = p_site and u.status = 'available')
    then coalesce((select (value->>p_site)::numeric from settings where key = 'promos'), 0) else 0 end;
$$;

create or replace function site_prices() returns jsonb
language sql security definer stable set search_path = public as $$
  select jsonb_build_object(
    'linux', coalesce((
      select jsonb_object_agg(m.site_id, p.precos) from models m
      join lateral (
        select jsonb_object_agg(regexp_replace(v.label, '\D', '', 'g'), greatest(v.price - promo_off(m.site_id), 0)) as precos
        from model_versions v where v.model_id = m.id and regexp_replace(v.label, '\D', '', 'g') in ('64', '128')
      ) p on p.precos is not null
      where m.site_id is not null and m.active and m.system = 'linux'), '{}'::jsonb),
    'android', coalesce((
      select jsonb_object_agg(m.site_id, jsonb_build_object('v', p.v)) from models m
      join lateral (
        select jsonb_agg(greatest(v.price - promo_off(m.site_id), 0) order by v.sort, v.price) as v from model_versions v where v.model_id = m.id
      ) p on p.v is not null
      where m.site_id is not null and m.active and m.system = 'android'), '{}'::jsonb),
    'acc', coalesce((select jsonb_object_agg(a.key, a.price) from accessories a where a.active and a.price is not null), '{}'::jsonb),
    'opcoes', coalesce((select jsonb_object_agg(o.code, o.price) from android_options o), '{}'::jsonb),
    'promo', coalesce((select jsonb_object_agg(m.site_id, promo_off(m.site_id)) from models m
      where m.site_id is not null and m.active and promo_off(m.site_id) > 0), '{}'::jsonb)
  );
$$;
grant execute on function site_prices() to anon, authenticated;

notify pgrst, 'reload schema';

select value #>> '{}' as "CHAVE PARA A FOLHA" from settings where key = 'folha_token';
