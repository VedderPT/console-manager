-- Star Tech · lucro real de cada venda, calculado na folha "StarTech 2027" e devolvido à app
-- Colar tudo no Supabase > SQL Editor e carregar em Run. Seguro de correr mais de uma vez.
-- Usa a mesma chave da folha (settings.folha_token) que a migração 014.

-- 1) Onde a app guarda o que a folha calcula (custo dos artigos ao custo médio, embalagem, outros custos)
alter table orders add column if not exists cost numeric(8,2);
alter table orders add column if not exists profit numeric(8,2);
alter table orders add column if not exists profit_at timestamptz;

-- 2) A folha passa a receber também a taxa da plataforma, o utilizador e o nº da venda Vinted/Wallapop
--    (guardados pela app em orders.extras como {"plat":{"user","pref","fee"}})
create or replace function folha_export(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform folha_ok(p_token);
  return jsonb_build_object(
    'orders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'ref', o.ref, 'status', o.status, 'date', coalesce(o.paid_at, o.created_at), 'name', o.name,
        'source', o.source, 'total', o.total, 'ship_cost', o.ship_cost, 'weight_g', o.weight_g, 'dest', o.dest,
        'ship', coalesce(o.ship_method, o.delivery), 'items', o.items, 'model_name', o.model_name, 'color', o.color,
        'fee', case when left(coalesce(o.extras, ''), 1) = '{' then nullif((o.extras::jsonb #>> '{plat,fee}'), '')::numeric end,
        'user', case when left(coalesce(o.extras, ''), 1) = '{' then o.extras::jsonb #>> '{plat,user}' end,
        'pref', case when left(coalesce(o.extras, ''), 1) = '{' then o.extras::jsonb #>> '{plat,pref}' end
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

-- 3) A folha devolve o custo e o lucro de cada venda da app (por referência ST-…)
create or replace function folha_lucros(p_token text, p_rows jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare r jsonb; n int := 0;
begin
  perform folha_ok(p_token);
  for r in select * from jsonb_array_elements(p_rows) loop
    update orders set
      cost = nullif(r->>'cost', '')::numeric,
      profit = nullif(r->>'profit', '')::numeric,
      profit_at = now()
    where ref = r->>'ref'
      and (cost is distinct from nullif(r->>'cost', '')::numeric or profit is distinct from nullif(r->>'profit', '')::numeric);
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;

revoke all on function folha_export(text) from public;
revoke all on function folha_lucros(text, jsonb) from public;
grant execute on function folha_export(text) to anon, authenticated;
grant execute on function folha_lucros(text, jsonb) to anon, authenticated;

notify pgrst, 'reload schema';
select 'ok: lucro da folha ligado' as resultado;
