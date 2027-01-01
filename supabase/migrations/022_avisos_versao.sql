-- 022 · "Avisa-me quando chegar" com a VERSÃO (em vez das pré-reservas, que deixaram de existir).
-- O site passa a mandar a versão escolhida (ex. "Max 16+512GB"); o stock do aviso conta só a cor NESSA versão.
-- Antes, quem pedisse a Thor Max Preto aparecia "com stock" por haver Thor Base Preto.

alter table stock_alerts add column if not exists version text;   -- versão como aparece no site; vazio = qualquer versão

-- "Max 16+512GB" (site) e "Max 16GB+512GB" (app) dão a mesma chave: max16+512
create or replace function vkey(t text) returns text language sql immutable as $$
  select regexp_replace(regexp_replace(lower(coalesce(t, '')), '\(.*?\)', '', 'g'), 'gb|\s', '', 'g')
$$;

create or replace function alert_signup(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_site text := btrim(coalesce(p->>'site_id', ''));
  v_color text := nullif(btrim(coalesce(p->>'color', '')), '');
  v_ver text := nullif(btrim(coalesce(p->>'version', '')), '');
  v_name text := nullif(btrim(coalesce(p->>'name', '')), '');
  v_phone text := regexp_replace(coalesce(p->>'phone', ''), '[^0-9+]', '', 'g');
  v_lang text := coalesce(nullif(p->>'lang', ''), 'pt');
  v_topic text;
begin
  if coalesce(p->>'hp', '') ~* '(https?:|www\.)' then return jsonb_build_object('ok', true); end if;
  if coalesce(nullif(p->>'elapsed', '')::numeric, 0) < 1500 then raise exception 'Demasiado rápido. Tenta novamente.'; end if;
  if v_site !~ '^[a-z0-9-]{2,40}$' then raise exception 'Consola inválida.'; end if;
  if v_phone !~ '^\+?[0-9]{9,15}$' then raise exception 'Indica um telemóvel válido.'; end if;
  if length(coalesce(v_name, '')) > 60 or length(coalesce(v_color, '')) > 60 or length(coalesce(v_ver, '')) > 40 then raise exception 'Texto demasiado longo.'; end if;
  if v_lang not in ('pt', 'en', 'es', 'it', 'fr', 'nl') then v_lang := 'pt'; end if;
  if length(regexp_replace(v_phone, '[^0-9]', '', 'g')) = 9 then v_phone := '+351' || v_phone; end if;

  if exists (select 1 from stock_alerts where phone = v_phone and site_id = v_site
             and coalesce(color, '') = coalesce(v_color, '') and coalesce(version, '') = coalesce(v_ver, '')
             and notified_at is null and not cancelled) then
    return jsonb_build_object('ok', true, 'dup', true);
  end if;
  if (select count(*) from stock_alerts where phone = v_phone and created_at > now() - interval '1 day') >= 6 then
    raise exception 'Já tens vários avisos ativos. Fala connosco por WhatsApp.'; end if;
  if (select count(*) from stock_alerts where created_at > now() - interval '1 hour') >= 60 then
    raise exception 'Muitos pedidos neste momento. Tenta daqui a pouco.'; end if;

  insert into stock_alerts (site_id, color, version, name, phone, lang) values (v_site, v_color, v_ver, v_name, v_phone, v_lang);

  select value #>> '{}' into v_topic from settings where key = 'ntfy_topic';
  if v_topic is not null then
    begin
      perform net.http_post(url := 'https://ntfy.sh',
        body := jsonb_build_object('topic', v_topic, 'title', 'Avisa-me: ' || v_site || coalesce(' · ' || v_ver, '') || coalesce(' · ' || v_color, ''),
          'message', coalesce(v_name || ' · ', '') || v_phone, 'tags', jsonb_build_array('bell'), 'priority', 3,
          'click', 'https://console-manager.pages.dev/avisos/'));
    exception when others then null;
    end;
  end if;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function alert_signup(jsonb) from public;
grant execute on function alert_signup(jsonb) to anon, authenticated;

drop view if exists stock_alerts_open;
create view stock_alerts_open with (security_invoker = true) as
with a as (
  select s.*, m.id as model_id, m.name as model_name,
    (select v.id from model_versions v where v.model_id = m.id and s.version is not null
       and (vkey(v.label) = vkey(s.version)
            or (substring(vkey(s.version) from '^[a-z]+') is not null
                and substring(vkey(v.label) from '^[a-z]+') = substring(vkey(s.version) from '^[a-z]+')))
     order by (vkey(v.label) = vkey(s.version)) desc limit 1) as version_id
  from stock_alerts s left join models m on m.site_id = s.site_id
  where s.notified_at is null and not s.cancelled
)
select a.id, a.created_at, a.site_id, a.color, a.version, a.name, a.phone, a.lang, a.note, a.notified_at, a.cancelled,
  a.model_name,
  exists (select 1 from units u where u.model_id = a.model_id and u.status = 'available') as model_in_stock,
  exists (select 1 from units u join colors c on c.id = u.color_id
          where u.model_id = a.model_id and u.status = 'available'
            and (a.color is null or lower(c.name) like '%' || lower(split_part(a.color, ' ', 1)) || '%')
            and (a.version is null or a.version_id is null or u.version_id = a.version_id)) as color_in_stock
from a;

grant select on stock_alerts_open to authenticated;
notify pgrst, 'reload schema';

select count(*) as avisos_em_aberto from stock_alerts_open;
