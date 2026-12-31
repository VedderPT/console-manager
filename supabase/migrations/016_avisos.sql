-- 016 · "Avisa-me quando chegar" no site.
-- O cliente deixa o telemóvel numa consola esgotada (ou Brevemente), sem fazer pedido.
-- A app mostra a lista em Mais > Avisos, marca quem já tem stock e abre o WhatsApp com a mensagem.

create table if not exists stock_alerts (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  site_id text not null,            -- id da consola no site (data/catalogo.json), ex. 'rp-flip3'
  color text,                       -- cor como aparece no site; vazio = qualquer cor
  name text,
  phone text not null,
  lang text not null default 'pt',
  notified_at timestamptz,          -- quando o Dário mandou a mensagem
  cancelled boolean not null default false,
  note text
);
create index if not exists stock_alerts_site_idx on stock_alerts (site_id) where notified_at is null and not cancelled;
create index if not exists stock_alerts_phone_idx on stock_alerts (phone, created_at);

alter table stock_alerts enable row level security;
drop policy if exists "dono total" on stock_alerts;
create policy "dono total" on stock_alerts for all to authenticated using (true) with check (true);

-- Chamado pelo site (anon). Valida, evita repetidos e abusos, e avisa por ntfy como os pedidos.
create or replace function alert_signup(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_site text := btrim(coalesce(p->>'site_id', ''));
  v_color text := nullif(btrim(coalesce(p->>'color', '')), '');
  v_name text := nullif(btrim(coalesce(p->>'name', '')), '');
  v_phone text := regexp_replace(coalesce(p->>'phone', ''), '[^0-9+]', '', 'g');
  v_lang text := coalesce(nullif(p->>'lang', ''), 'pt');
  v_topic text;
begin
  -- campo-armadilha: só conta se trouxer um link (o preenchimento automático do telemóvel não deve bloquear)
  if coalesce(p->>'hp', '') ~* '(https?:|www\.)' then return jsonb_build_object('ok', true); end if;
  if coalesce(nullif(p->>'elapsed', '')::numeric, 0) < 1500 then raise exception 'Demasiado rápido. Tenta novamente.'; end if;
  if v_site !~ '^[a-z0-9-]{2,40}$' then raise exception 'Consola inválida.'; end if;
  if v_phone !~ '^\+?[0-9]{9,15}$' then raise exception 'Indica um telemóvel válido.'; end if;
  if length(coalesce(v_name, '')) > 60 or length(coalesce(v_color, '')) > 60 then raise exception 'Texto demasiado longo.'; end if;
  if v_lang not in ('pt', 'en', 'es', 'it', 'fr', 'nl') then v_lang := 'pt'; end if;
  if length(regexp_replace(v_phone, '[^0-9]', '', 'g')) = 9 then v_phone := '+351' || v_phone; end if;

  -- já está na lista para esta consola e cor: não repete
  if exists (select 1 from stock_alerts where phone = v_phone and site_id = v_site
             and coalesce(color, '') = coalesce(v_color, '') and notified_at is null and not cancelled) then
    return jsonb_build_object('ok', true, 'dup', true);
  end if;
  if (select count(*) from stock_alerts where phone = v_phone and created_at > now() - interval '1 day') >= 6 then
    raise exception 'Já tens vários avisos ativos. Fala connosco por WhatsApp.'; end if;
  if (select count(*) from stock_alerts where created_at > now() - interval '1 hour') >= 60 then
    raise exception 'Muitos pedidos neste momento. Tenta daqui a pouco.'; end if;

  insert into stock_alerts (site_id, color, name, phone, lang) values (v_site, v_color, v_name, v_phone, v_lang);

  select value #>> '{}' into v_topic from settings where key = 'ntfy_topic';
  if v_topic is not null then
    begin
      perform net.http_post(url := 'https://ntfy.sh',
        body := jsonb_build_object('topic', v_topic, 'title', 'Avisa-me: ' || v_site || coalesce(' · ' || v_color, ''),
          'message', coalesce(v_name || ' · ', '') || v_phone, 'tags', jsonb_build_array('bell'), 'priority', 3,
          'click', 'https://console-manager.pages.dev/avisos/'));
    exception when others then null;
    end;
  end if;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function alert_signup(jsonb) from public;
grant execute on function alert_signup(jsonb) to anon, authenticated;

-- Para a app: cada aviso em aberto com o stock atual da consola (modelo com site_id) e da cor.
-- A cor do site e a da app podem ter nomes diferentes (ex. "Azul Gelo" / "Azul Transparente"):
-- compara pela primeira palavra; a app mostra as duas coisas para o Dário decidir.
create or replace view stock_alerts_open with (security_invoker = true) as
select a.*,
  m.name as model_name,
  exists (select 1 from units u where u.model_id = m.id and u.status = 'available') as model_in_stock,
  case when a.color is null then exists (select 1 from units u where u.model_id = m.id and u.status = 'available')
       else exists (select 1 from units u join colors c on c.id = u.color_id
                    where u.model_id = m.id and u.status = 'available'
                      and lower(c.name) like '%' || lower(split_part(a.color, ' ', 1)) || '%') end as color_in_stock
from stock_alerts a
left join models m on m.site_id = a.site_id
where a.notified_at is null and not a.cancelled;

grant select on stock_alerts_open to authenticated;

notify pgrst, 'reload schema';
