-- 025 · +5 € em cada versão (64GB e 128GB) da RG40XX H, RG40XX V, TrimUI Smart Pro e RG DS Plus (Dário, 01/01/2027).
update model_versions v set price = v.price + 5 from models m
where m.id = v.model_id and m.site_id in ('rg40xx-h', 'rg40xx-v', 'trimui-smart-pro', 'rg-ds-plus') and v.label in ('64GB', '128GB');
select m.site_id, v.label, v.price from model_versions v join models m on m.id = v.model_id
where m.site_id in ('rg40xx-h', 'rg40xx-v', 'trimui-smart-pro', 'rg-ds-plus') order by 1, 3;
