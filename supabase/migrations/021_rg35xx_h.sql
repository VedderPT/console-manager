-- 021 · Anbernic RG35XX H na app (ligada ao site: site_id 'rg35xx-h')
-- Linux (Stock Modded OS ou Knulli), como a RG35XX Pro. Preços da tabela de janeiro 2027: 64GB 75 €, 128GB 85 €.
-- Stock (inventário 31/12/2026): 2 Preto; bolsa incluída: 2 (BAG-030).
-- Seguro de correr mais de uma vez: só cria o stock inicial se o modelo ainda não tiver unidades.
do $$
declare v_m uuid; v_s int;
begin
  insert into models (brand, name, system, shipping_text, os_frontend, active, site_id)
  values ('Anbernic', 'Anbernic RG35XX H', 'linux', '5,50 | 7,50', 'Stock Modded OS ou Knulli', true, 'rg35xx-h')
  on conflict (name) do update set site_id = excluded.site_id, active = true
  returning id into v_m;

  select coalesce(max(sort), 0) into v_s from model_versions;
  insert into model_versions (model_id, label, price, sort) values (v_m, '64GB', 75, v_s + 1), (v_m, '128GB', 85, v_s + 2)
  on conflict (model_id, label) do update set price = excluded.price;

  insert into colors (model_id, name) values (v_m, 'Preto') on conflict (model_id, name) do nothing;

  if not exists (select 1 from units where model_id = v_m) then
    with novas as (
      insert into units (model_id, color_id, status, notes)
      select v_m, c.id, 'available', 'inventário 31/12/2026'
      from colors c cross join lateral generate_series(1, 2)
      where c.model_id = v_m and c.name = 'Preto'
      returning id
    )
    insert into stock_movements (unit_id, model_id, kind, note) select id, v_m, 'in', 'inventário 31/12/2026' from novas;
  end if;

  insert into accessories (key, console_site_id, name, price, weight_g, sort)
  values ('rg35xx-h|bolsa-incluida', 'rg35xx-h', 'Bolsa incluída · RG35XX H', null, 76, 40)
  on conflict (key) do nothing;
  insert into accessory_stock (key, color, qty) values ('rg35xx-h|bolsa-incluida', '', 2)
  on conflict (key, color) do nothing;
end $$;

select site_stock()->'consoles'->'rg35xx-h' as rg35xx_h, site_stock()->'acc'->'rg35xx-h|bolsa-incluida' as bolsa;
