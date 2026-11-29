-- 008 · Sincronização diária Catálogo (Excel) -> app
-- A tarefa noturna no PC chama sync_catalog com a chave guardada em settings.sync_token (e no ficheiro _site\sync_token.txt do PC).
-- Só mexe em preços e pesos. Nunca em stock.

create or replace function sync_catalog(p_token text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_tok text; n_lin int := 0; n_and int := 0; n_bag int := 0; n_acc int := 0; n_opt int := 0; x jsonb; k text; i int;
begin
  select value #>> '{}' into v_tok from settings where key = 'sync_token';
  if v_tok is null or p_token is distinct from v_tok then raise exception 'Chave inválida'; end if;

  -- Linux: versões "64GB" / "128GB"
  for x in select * from jsonb_array_elements(coalesce(p->'linux', '[]')) loop
    for k in select jsonb_object_keys(x->'precos') loop
      update model_versions v set price = (x->'precos'->>k)::numeric
        from models m where m.id = v.model_id and m.site_id = x->>'id'
        and regexp_replace(v.label, '\D', '', 'g') = k and v.price is distinct from (x->'precos'->>k)::numeric;
      get diagnostics i = row_count; n_lin := n_lin + i;
    end loop;
  end loop;

  -- Android: variantes pela ordem (só se o número de versões for igual)
  for x in select * from jsonb_array_elements(coalesce(p->'android', '[]')) loop
    with vv as (select v.id, row_number() over (order by v.sort, v.price) - 1 as ix, count(*) over () as n
                from model_versions v join models m on m.id = v.model_id where m.site_id = x->>'id')
    update model_versions t set price = (x->'variantes'->>vv.ix::int)::numeric
      from vv where t.id = vv.id and vv.n = jsonb_array_length(x->'variantes')
      and t.price is distinct from (x->'variantes'->>vv.ix::int)::numeric;
    get diagnostics i = row_count; n_and := n_and + i;
    if x ? 'bolsa' then
      update models set bag_price = nullif(x->>'bolsa', '')::numeric where site_id = x->>'id' and bag_price is distinct from nullif(x->>'bolsa', '')::numeric;
      get diagnostics i = row_count; n_bag := n_bag + i;
    end if;
  end loop;

  -- Acessórios (preço e peso)
  for x in select * from jsonb_array_elements(coalesce(p->'acc', '[]')) loop
    update accessories set price = nullif(x->>'price', '')::numeric, weight_g = nullif(x->>'g', '')::int
      where key = x->>'key' and (price is distinct from nullif(x->>'price', '')::numeric or weight_g is distinct from nullif(x->>'g', '')::int);
    get diagnostics i = row_count; n_acc := n_acc + i;
  end loop;

  -- Opções Android (A, B, C...)
  for x in select * from jsonb_array_elements(coalesce(p->'opcoes', '[]')) loop
    update android_options set price = (x->>'p')::numeric where code = x->>'id' and price is distinct from (x->>'p')::numeric;
    get diagnostics i = row_count; n_opt := n_opt + i;
  end loop;

  insert into settings (key, value) values ('ultima_sync', to_jsonb(now()::text))
    on conflict (key) do update set value = excluded.value;
  return jsonb_build_object('ok', true, 'linux', n_lin, 'android', n_and, 'bolsas', n_bag, 'acessorios', n_acc, 'opcoes', n_opt);
end $$;

revoke all on function sync_catalog(text, jsonb) from public;
grant execute on function sync_catalog(text, jsonb) to anon, authenticated;
