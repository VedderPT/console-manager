-- 026 · Mangmi Air X passa a 130 € (Dário, 01/01/2027).
update model_versions v set price = 130 from models m
where m.id = v.model_id and m.site_id = 'mangmi-air-x';
select m.site_id, v.label, v.price from model_versions v join models m on m.id = v.model_id
where m.site_id = 'mangmi-air-x';
