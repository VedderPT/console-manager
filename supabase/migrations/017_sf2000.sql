-- 017 · SF2000 na app (ligada ao site: site_id 'sf2000')
-- Vendida tal como vem de fábrica (sistema e jogos originais). Preço 30 €.
-- Stock inicial (inventário 31/12/2026): 2 Amarelo + 2 Azul.
-- Seguro de correr mais de uma vez: só cria o stock inicial se o modelo ainda não tiver unidades.
do $$
declare v_m uuid; v_s int;
begin
  insert into models (brand, name, system, shipping_text, os_frontend, active, site_id)
  values ('Data Frog', 'SF2000', 'linux', '5,50 | 7,50', 'Original de fábrica', true, 'sf2000')
  on conflict (name) do update set site_id = excluded.site_id, active = true
  returning id into v_m;

  select coalesce(max(sort), 0) into v_s from model_versions;
  insert into model_versions (model_id, label, price, sort) values (v_m, 'Original', 30, v_s + 1)
  on conflict (model_id, label) do update set price = excluded.price;

  insert into colors (model_id, name) values (v_m, 'Amarelo'), (v_m, 'Azul')
  on conflict (model_id, name) do nothing;

  if not exists (select 1 from units where model_id = v_m) then
    with novas as (
      insert into units (model_id, color_id, version_id, status, notes)
      select v_m, c.id, (select id from model_versions where model_id = v_m and label = 'Original'), 'available', 'inventário 31/12/2026'
      from colors c cross join lateral generate_series(1, 2)
      where c.model_id = v_m and c.name in ('Amarelo', 'Azul')
      returning id
    )
    insert into stock_movements (unit_id, model_id, kind, note) select id, v_m, 'in', 'inventário 31/12/2026' from novas;
  end if;
end $$;

select c.name as cor, count(*) as disponiveis
from units u join colors c on c.id = u.color_id join models m on m.id = u.model_id
where m.site_id = 'sf2000' and u.status = 'available' group by c.name order by c.name;
