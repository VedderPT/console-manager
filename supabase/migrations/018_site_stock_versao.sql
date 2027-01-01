-- 018: site_stock passa a dizer que cores têm stock em cada versão ('v': {"Max 16GB+512GB": ["Preto"], ...}).
-- Antes só havia 'c' (cores com stock em qualquer versão): a Thor Max Preto aparecia disponível porque havia Thor Base Preto.
-- 's' e 'c' ficam iguais (o site antigo continua a funcionar). Unidades sem versão ficam na chave ''.
create or replace function site_stock() returns jsonb
language sql security definer stable set search_path = public as $$
  select jsonb_build_object(
    'consoles', coalesce((select jsonb_object_agg(m.site_id, jsonb_build_object(
        's', exists (select 1 from units u where u.model_id = m.id and u.status = 'available'),
        'c', coalesce((select jsonb_agg(distinct c.name) from units u join colors c on c.id = u.color_id where u.model_id = m.id and u.status = 'available'), '[]'::jsonb),
        'v', coalesce((select jsonb_object_agg(x.label, x.cores) from (
              select coalesce(v.label, '') as label, jsonb_agg(distinct c.name) as cores
              from units u join colors c on c.id = u.color_id left join model_versions v on v.id = u.version_id
              where u.model_id = m.id and u.status = 'available'
              group by coalesce(v.label, '')) x), '{}'::jsonb),
        'eta', m.restock_eta))
      from models m where m.site_id is not null and m.active), '{}'::jsonb),
    'acc', coalesce((select jsonb_object_agg(k.key, k.cores) from (
        select s.key, jsonb_agg(s.color) filter (where s.qty > 0) as cores from accessory_stock s join accessories a on a.key = s.key and a.active group by s.key) k), '{}'::jsonb)
  );
$$;

revoke all on function site_stock() from public;
grant execute on function site_stock() to anon, authenticated;
