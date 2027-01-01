-- 024 · Preços novos (Dário, 01/01/2027) + Retroid Pocket Flip 3 na app (sem stock, chega em março).
-- O site lê estes preços por versão (site_prices), por isso o catálogo do site foi atualizado com os mesmos valores.
do $$
declare r record; v_m uuid; v_s int; n int;
begin
  for r in select * from (values
      ('rp6', '8GB+128GB', 320), ('rp6', '12GB+128GB', 365),
      ('rp-duo', 'Padrão (8GB+128GB)', 350),
      ('odin2-portal', 'Base 8GB+128GB', 340),
      ('rp-nova', 'Padrão (8GB+128GB)', 310),
      ('thor', 'Base 8GB+128GB', 430), ('thor', 'Pro 12GB+256GB', 530), ('thor', 'Max 16GB+512GB', 615)
    ) t(site, label, price) loop
    update model_versions v set price = r.price from models m
      where m.id = v.model_id and m.site_id = r.site and v.label = r.label;
    get diagnostics n = row_count;
    if n <> 1 then raise exception 'Versão não encontrada: % / %', r.site, r.label; end if;
  end loop;

  -- Flip 3: modelo, versões e cores (sem unidades; o site mostra "Brevemente · Março" e o "Avisa-me")
  insert into models (brand, name, system, shipping_text, os_frontend, active, site_id, restock_eta)
  values ('Retroid', 'Retroid Pocket Flip 3', 'android', '5,50 | 7,50', 'ES-DE ou Cocoon', true, 'rp-flip3', 'Março')
  on conflict (name) do update set site_id = excluded.site_id, active = true, restock_eta = excluded.restock_eta
  returning id into v_m;
  select coalesce(max(sort), 0) into v_s from model_versions;
  insert into model_versions (model_id, label, price, sort) values
    (v_m, '12GB+128GB', 370, v_s + 1), (v_m, '12GB+256GB', 420, v_s + 2), (v_m, '12GB+512GB', 465, v_s + 3)
  on conflict (model_id, label) do update set price = excluded.price;
  insert into colors (model_id, name) values
    (v_m, 'Preto'), (v_m, 'Cinzento'), (v_m, 'Roxo'), (v_m, 'Amarelo'), (v_m, 'Roxo Transparente')
  on conflict (model_id, name) do nothing;
  insert into accessories (key, console_site_id, name, price, weight_g, sort)
  values ('rp-flip3|bolsa', 'rp-flip3', 'Bolsa de armazenamento · Retroid Pocket Flip 3', 15, 150, 41)
  on conflict (key) do update set price = excluded.price;
  insert into accessory_stock (key, color, qty) values ('rp-flip3|bolsa', '', 0) on conflict (key, color) do nothing;
end $$;

select m.site_id, v.label, v.price from model_versions v join models m on m.id = v.model_id
where m.site_id in ('rp6', 'rp-duo', 'odin2-portal', 'rp-nova', 'thor', 'rp-flip3') order by m.site_id, v.sort;
