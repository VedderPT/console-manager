-- 023 · Aviso automático ao Dário quando entra stock que alguém pediu no "Avisa-me".
-- Sempre que uma unidade fica disponível (nova, devolvida ou anulada), a base de dados vê se há avisos em aberto
-- que passaram a ter stock (mesma consola, versão e cor) e manda UMA notificação ntfy com a lista,
-- que abre Mais › Avisos na app. Lá, cada cliente é avisado com um toque (WhatsApp com a mensagem pronta).
-- Cada aviso só gera uma notificação (pushed_at); se o stock acabar antes de avisares, volta a poder avisar.

alter table stock_alerts add column if not exists pushed_at timestamptz;

create or replace function avisos_push(p_models uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare v_topic text; v_lines text; v_n int; v_ids uuid[];
begin
  select array_agg(o.id), count(*),
         string_agg(distinct coalesce(o.model_name, o.site_id) || coalesce(' ' || o.version, '') || coalesce(' · ' || o.color, ''), E'\n')
    into v_ids, v_n, v_lines
  from stock_alerts_open o join stock_alerts s on s.id = o.id join models m on m.site_id = o.site_id
  where o.color_in_stock and s.pushed_at is null and m.id = any(p_models);
  if coalesce(v_n, 0) = 0 then return; end if;

  update stock_alerts set pushed_at = now() where id = any(v_ids);

  select value #>> '{}' into v_topic from settings where key = 'ntfy_topic';
  if v_topic is null then return; end if;
  begin
    perform net.http_post(url := 'https://ntfy.sh',
      body := jsonb_build_object('topic', v_topic,
        'title', 'Chegou stock: ' || v_n || case when v_n = 1 then ' pessoa à espera' else ' pessoas à espera' end,
        'message', v_lines || E'\nToca para avisar por WhatsApp.',
        'tags', jsonb_build_array('bell', 'package'), 'priority', 4,
        'click', 'https://console-manager.pages.dev/avisos/'));
  exception when others then null;
  end;
end $$;
revoke all on function avisos_push(uuid[]) from public;

-- Unidades novas (entrada de encomenda, acerto de inventário, venda anulada que cria unidade)
create or replace function units_avisos_ins() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform avisos_push(array(select distinct model_id from novas where status = 'available'));
  return null;
end $$;

-- Unidades que voltam a ficar disponíveis (venda anulada, reserva cancelada)
create or replace function units_avisos_upd() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform avisos_push(array(select distinct n.model_id from novas n join antigas a on a.id = n.id
                            where n.status = 'available' and a.status is distinct from 'available'));
  return null;
end $$;

-- Se o stock de um aviso acabar antes de avisares, o aviso volta a poder gerar notificação quando chegar mais.
create or replace function units_avisos_reset() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update stock_alerts s set pushed_at = null
  from stock_alerts_open o
  where o.id = s.id and s.pushed_at is not null and not o.color_in_stock;
  return null;
end $$;

drop trigger if exists units_avisos_ins on units;
drop trigger if exists units_avisos_upd on units;
drop trigger if exists units_avisos_reset on units;
create trigger units_avisos_ins after insert on units referencing new table as novas
  for each statement execute function units_avisos_ins();
create trigger units_avisos_upd after update on units referencing old table as antigas new table as novas
  for each statement execute function units_avisos_upd();
create trigger units_avisos_reset after update on units
  for each statement execute function units_avisos_reset();

-- Avisos que já têm stock agora não geram notificação retroativa (o Dário vê-os na lista).
update stock_alerts s set pushed_at = now() from stock_alerts_open o where o.id = s.id and o.color_in_stock and s.pushed_at is null;

select tgname from pg_trigger where tgrelid = 'units'::regclass and tgname like 'units_avisos%' order by 1;
