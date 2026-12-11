-- 011 · Miyoo Flip na app (ligada ao site: site_id 'miyoo-flip')
-- Stock inicial (11/12/2026): 3 Amarelo + 2 Cinzento. Preços como no catálogo: 64GB 80 €, 128GB 90 €.
-- Seguro de correr mais de uma vez: só cria o stock inicial se o modelo ainda não tiver unidades.
do $$
declare v_m uuid; v_s int;
begin
  insert into models (brand, name, system, shipping_text, os_frontend, games_64, games_128, active, site_id)
  values ('Miyoo', 'Miyoo Flip', 'linux', '5,50 | 7,50', 'SpruceOS', '3912', '7844', true, 'miyoo-flip')
  on conflict (name) do update set site_id = excluded.site_id, active = true
  returning id into v_m;

  select coalesce(max(sort), 0) into v_s from model_versions;
  insert into model_versions (model_id, label, price, sort) values
    (v_m, '64GB', 80, v_s + 1), (v_m, '128GB', 90, v_s + 2)
  on conflict (model_id, label) do nothing;

  insert into colors (model_id, name) values (v_m, 'Amarelo'), (v_m, 'Cinzento')
  on conflict (model_id, name) do nothing;

  if not exists (select 1 from units where model_id = v_m) then
    with novas as (
      insert into units (model_id, color_id, status, notes)
      select v_m, c.id, 'available', 'stock inicial 11/12'
      from colors c cross join lateral generate_series(1, case c.name when 'Amarelo' then 3 else 2 end)
      where c.model_id = v_m and c.name in ('Amarelo', 'Cinzento')
      returning id
    )
    insert into stock_movements (unit_id, model_id, kind, note) select id, v_m, 'in', 'stock inicial 11/12' from novas;
  end if;

  -- bolsa incluída da Miyoo Flip já existe nos acessórios (007); nada a fazer
end $$;

select c.name as cor, count(*) as disponiveis
from units u join colors c on c.id = u.color_id join models m on m.id = u.model_id
where m.site_id = 'miyoo-flip' and u.status = 'available' group by c.name order by c.name;
