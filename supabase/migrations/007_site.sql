-- 007 · Site oficial (vedderpt.github.io) ligado à app
-- Pedidos com carrinho (várias consolas + acessórios), stock de acessórios, seguimento público e disponibilidade para o site.
-- O site nunca recebe quantidades: só "há / não há".

-- 1) Ligação modelo da app <-> id do site
alter table models add column if not exists site_id text;
create unique index if not exists models_site_id_key on models (site_id) where site_id is not null;
update models m set site_id = v.sid from (values
 ('R36S','r36s'),
 ('R36H','r36h'),
 ('Miyoo Mini Plus','miyoo-mini-plus'),
 ('Anbernic RG35XX Plus','rg35xx-plus'),
 ('Anbernic RG35XX PRO','rg35xx-pro'),
 ('TrimUI Brick','trimui-brick'),
 ('Anbernic RG CUBEXX','rg-cubexx'),
 ('TrimUI Smart PRO','trimui-smart-pro'),
 ('Anbernic RG40XX H','rg40xx-h'),
 ('Anbernic RG40XX V','rg40xx-v'),
 ('Anbernic RG35XX SP','rg35xx-sp'),
 ('Anbernic RG SP','rg-sp'),
 ('Anbernic RG DS Plus','rg-ds-plus'),
 ('Mangmi Air X','mangmi-air-x'),
 ('Anbernic RG Cube','rg-cube'),
 ('Anbernic RG406H','rg406h'),
 ('Anbernic RG406V','rg406v'),
 ('Anbernic RG476H','rg476h'),
 ('Anbernic RG556','rg556'),
 ('Anbernic RG Slide','rg-slide'),
 ('Retroid Pocket Mini V1','rp-mini'),
 ('Retroid Pocket 4 PRO','rp4-pro'),
 ('Retroid Pocket 5','rp5'),
 ('Retroid Pocket Flip 2','rp-flip2'),
 ('Anbernic RG557','rg557'),
 ('Retroid Pocket Nova','rp-nova'),
 ('Retroid Pocket 6','rp6'),
 ('Retroid Pocket Duo','rp-duo'),
 ('Ayn Odin 2 Portal','odin2-portal'),
 ('Ayn Thor','thor'),
 ('Ayn Odin 3','odin3'),
 ('Ayn Odin 3 Portal','odin3-portal')
) as v(n, sid) where m.name = v.n and m.site_id is null;

-- 2) Acessórios (bolsas, capas, grips...) com stock por cor
create table if not exists accessories (
  key text primary key,                 -- '<consola do site>|<acessório>' ou 'avulso|<id>'
  console_site_id text,
  name text not null,
  price numeric(8,2),
  weight_g int,
  active boolean not null default true,
  sort int not null default 0
);
create table if not exists accessory_stock (
  id uuid primary key default gen_random_uuid(),
  key text not null references accessories(key) on delete cascade,
  color text not null default '',
  qty int not null default 0 check (qty >= 0),
  unique (key, color)
);
create table if not exists accessory_movements (
  id uuid primary key default gen_random_uuid(),
  key text not null,
  color text not null default '',
  delta int not null,
  note text,
  created_at timestamptz not null default now()
);
alter table accessories enable row level security;
alter table accessory_stock enable row level security;
alter table accessory_movements enable row level security;
drop policy if exists "dono total" on accessories;
drop policy if exists "dono total" on accessory_stock;
drop policy if exists "dono total" on accessory_movements;
create policy "dono total" on accessories for all to authenticated using (true) with check (true);
create policy "dono total" on accessory_stock for all to authenticated using (true) with check (true);
create policy "dono total" on accessory_movements for all to authenticated using (true) with check (true);

create or replace function accessory_adjust(p_key text, p_color text, p_delta int, p_note text default null) returns int
language plpgsql security invoker as $$
declare n int;
begin
  insert into accessory_stock (key, color, qty) values (p_key, coalesce(p_color, ''), 0) on conflict (key, color) do nothing;
  update accessory_stock set qty = qty + p_delta where key = p_key and color = coalesce(p_color, '') and qty + p_delta >= 0 returning qty into n;
  if n is null then raise exception 'Stock insuficiente'; end if;
  insert into accessory_movements (key, color, delta, note) values (p_key, coalesce(p_color, ''), p_delta, p_note);
  return n;
end $$;

insert into accessories (key, console_site_id, name, price, weight_g, sort) values
 ('r36s|capa','r36s','Capa de silicone · R36S',5,55,1),
 ('r36s|bolsa-incluida','r36s','Bolsa incluída · R36S',null,76,2),
 ('r36h|bolsa-incluida','r36h','Bolsa incluída · R36H',null,76,3),
 ('miyoo-mini-plus|bolsa-incluida','miyoo-mini-plus','Bolsa incluída · Miyoo Mini Plus',null,54,4),
 ('rg35xx-plus|bolsa-incluida','rg35xx-plus','Bolsa incluída · RG35XX Plus',null,76,5),
 ('rg35xx-pro|bolsa-incluida','rg35xx-pro','Bolsa incluída · RG35XX Pro',null,90,6),
 ('trimui-brick|bolsa-incluida','trimui-brick','Bolsa incluída · TrimUI Brick',null,62,7),
 ('rg-cubexx|bolsa-incluida','rg-cubexx','Bolsa incluída · RG CubeXX',null,112,8),
 ('trimui-smart-pro|capa','trimui-smart-pro','Capa de silicone · TrimUI Smart Pro',5,60,9),
 ('trimui-smart-pro|bolsa-incluida','trimui-smart-pro','Bolsa incluída · TrimUI Smart Pro',null,111,10),
 ('rg40xx-h|bolsa-incluida','rg40xx-h','Bolsa incluída · RG40XX H',null,73,11),
 ('rg40xx-v|bolsa-incluida','rg40xx-v','Bolsa incluída · RG40XX V',null,130,12),
 ('rg35xx-sp|bolsa-incluida','rg35xx-sp','Bolsa incluída · RG35XX SP',null,68,13),
 ('rg-sp|bolsa-incluida','rg-sp','Bolsa incluída · RG SP',null,35,14),
 ('rg-ds-plus|bolsa-incluida','rg-ds-plus','Bolsa incluída · RG DS Plus',null,110,15),
 ('miyoo-flip|bolsa-incluida','miyoo-flip','Bolsa incluída · Miyoo Flip',null,100,16),
 ('mangmi-air-x|bolsa','mangmi-air-x','Bolsa de armazenamento · Mangmi Air X',15,157,17),
 ('rg-cube|bolsa','rg-cube','Bolsa de armazenamento · RG CUBE',10,137,18),
 ('rg406h|bolsa','rg406h','Bolsa de armazenamento · RG406H',10,100,19),
 ('rg406v|bolsa','rg406v','Bolsa de armazenamento · RG406V',10,140,20),
 ('rg476h|bolsa','rg476h','Bolsa de armazenamento · RG476H',15,143,21),
 ('rg556|bolsa','rg556','Bolsa de armazenamento · RG556',10,245,22),
 ('rg-slide|bolsa','rg-slide','Bolsa de armazenamento · RG Slide',10,88,23),
 ('rp-mini|bolsa','rp-mini','Bolsa de armazenamento · Retroid Pocket Mini V1',12,150,24),
 ('rp4-pro|bolsa','rp4-pro','Bolsa de armazenamento · Retroid Pocket 4 Pro',10,138,25),
 ('rp5|bolsa','rp5','Bolsa de armazenamento · Retroid Pocket 5',12,143,26),
 ('rp5|backplate','rp5','Tampa traseira transparente · Retroid Pocket 5',15,35,27),
 ('rp5|grip','rp5','Grip TPU · Retroid Pocket 5',20,100,28),
 ('rp5|shell','rp5','Capa protetora (shell) · Retroid Pocket 5',15,56,29),
 ('rp-flip2|bolsa','rp-flip2','Bolsa de armazenamento · Retroid Pocket Flip 2',12,120,30),
 ('rg557|bolsa','rg557','Bolsa de armazenamento · RG557',12,182,31),
 ('rp-nova|bolsa','rp-nova','Bolsa de armazenamento · Retroid Pocket Nova',15,139,32),
 ('rp6|bolsa','rp6','Bolsa de armazenamento · Retroid Pocket 6',15,136,33),
 ('rp6|grip','rp6','Grip TPU · Retroid Pocket 6',20,35,34),
 ('rp-duo|bolsa','rp-duo','Bolsa de armazenamento · Retroid Pocket Duo',15,150,35),
 ('odin2-portal|bolsa','odin2-portal','Bolsa de armazenamento · AYN Odin 2 Portal',20,273,36),
 ('odin2-portal|grip','odin2-portal','Grip TPU · AYN Odin 2 Portal',20,150,37),
 ('odin2-portal|botoes','odin2-portal','Botões ABXY + capas de joystick · AYN Odin 2 Portal',10,21,38),
 ('thor|bolsa','thor','Bolsa de armazenamento · AYN Thor',20,145,39),
 ('odin3|bolsa','odin3','Bolsa de armazenamento · AYN Odin 3',20,150,40),
 ('odin3-portal|bolsa','odin3-portal','Bolsa de armazenamento · AYN Odin 3 Portal',20,150,41),
 ('avulso|rp-classic',null,'Bolsa Retroid Pocket Classic',12,114,42),
 ('avulso|rg35xx',null,'Bolsa Anbernic RG35XX',10,130,43),
 ('avulso|rg477m',null,'Bolsa Anbernic RG477M',15,130,44)
on conflict (key) do nothing;
insert into accessory_stock (key, color, qty) values
 ('r36s|capa','Preto',1),
 ('r36s|capa','Roxo',3),
 ('r36s|capa','Creme',3),
 ('r36s|capa','Verde',3),
 ('r36s|capa','Amarelo',0),
 ('r36s|capa','Rosa',0),
 ('r36s|capa','Branco',0),
 ('r36s|capa','Vermelho',0),
 ('r36s|bolsa-incluida','',4),
 ('r36h|bolsa-incluida','',5),
 ('miyoo-mini-plus|bolsa-incluida','',6),
 ('rg35xx-plus|bolsa-incluida','',0),
 ('rg35xx-pro|bolsa-incluida','',7),
 ('trimui-brick|bolsa-incluida','',6),
 ('rg-cubexx|bolsa-incluida','',5),
 ('trimui-smart-pro|capa','Preto',4),
 ('trimui-smart-pro|capa','Roxo',3),
 ('trimui-smart-pro|capa','Creme',3),
 ('trimui-smart-pro|capa','Verde',0),
 ('trimui-smart-pro|bolsa-incluida','',2),
 ('rg40xx-h|bolsa-incluida','',3),
 ('rg40xx-v|bolsa-incluida','',12),
 ('rg35xx-sp|bolsa-incluida','',1),
 ('rg-sp|bolsa-incluida','',12),
 ('rg-ds-plus|bolsa-incluida','',5),
 ('miyoo-flip|bolsa-incluida','',5),
 ('mangmi-air-x|bolsa','',5),
 ('rg-cube|bolsa','',1),
 ('rg406h|bolsa','',11),
 ('rg406v|bolsa','',2),
 ('rg476h|bolsa','',5),
 ('rg556|bolsa','',7),
 ('rg-slide|bolsa','',6),
 ('rp-mini|bolsa','',0),
 ('rp4-pro|bolsa','',3),
 ('rp5|bolsa','',6),
 ('rp5|backplate','',8),
 ('rp5|grip','Preto',3),
 ('rp5|grip','Branco',2),
 ('rp5|grip','Roxo',3),
 ('rp5|shell','',3),
 ('rp-flip2|bolsa','',7),
 ('rg557|bolsa','',1),
 ('rp-nova|bolsa','',5),
 ('rp6|bolsa','',1),
 ('rp6|grip','Preto',3),
 ('rp6|grip','Branco',3),
 ('rp6|grip','Roxo',1),
 ('rp-duo|bolsa','',0),
 ('odin2-portal|bolsa','',3),
 ('odin2-portal|grip','Preto',2),
 ('odin2-portal|grip','Branco',2),
 ('odin2-portal|grip','Roxo',1),
 ('odin2-portal|botoes','Preto',1),
 ('odin2-portal|botoes','Branco',3),
 ('odin2-portal|botoes','Cinza',3),
 ('thor|bolsa','',2),
 ('odin3|bolsa','',0),
 ('odin3-portal|bolsa','',0),
 ('avulso|rp-classic','',2),
 ('avulso|rg35xx','',2),
 ('avulso|rg477m','',1)
on conflict (key, color) do nothing;

-- 3) Pedidos v2
alter table orders add column if not exists items jsonb;
alter table orders add column if not exists subtotal numeric(8,2);
alter table orders add column if not exists ship_method text;
alter table orders add column if not exists ship_cost numeric(8,2);
alter table orders add column if not exists dest text;
alter table orders add column if not exists weight_g int;
alter table orders add column if not exists tracking text;
alter table orders add column if not exists paid_at timestamptz;
alter table orders add column if not exists shipped_at timestamptz;
alter table orders add column if not exists stock_done boolean not null default false;
alter table orders add column if not exists source text not null default 'loja';
alter table orders add column if not exists internal_notes text;
alter table orders drop constraint if exists orders_status_check;
alter table orders add constraint orders_status_check check (status in ('novo','contactado','confirmado','pago','a_configurar','enviado','entregue','cancelado'));
alter table orders drop constraint if exists orders_delivery_check;
alter table orders add constraint orders_delivery_check check (delivery in ('maos_faro','registado','expresso','cobranca'));

-- dados de pagamento mostrados ao cliente depois do pedido (editáveis na app > Definições)
insert into settings (key, value) values ('pagamento', '{"mbway":"912713922","iban":"","titular":"Star Tech"}'::jsonb)
  on conflict (key) do nothing;

create or replace function submit_order_v2(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_name text := btrim(coalesce(p->>'name', ''));
  v_phone text := regexp_replace(coalesce(p->>'phone', ''), '[^0-9+]', '', 'g');
  v_email text := nullif(btrim(coalesce(p->>'email', '')), '');
  v_address text := nullif(btrim(coalesce(p->>'address', '')), '');
  v_notes text := nullif(btrim(coalesce(p->>'notes', '')), '');
  v_ship text := coalesce(p->>'ship', '');
  v_pay text := nullif(btrim(coalesce(p->>'payment', '')), '');
  v_dest text := coalesce(nullif(p->>'dest', ''), 'cont');
  v_items jsonb := coalesce(p->'items', '[]'::jsonb);
  v_n int := jsonb_array_length(coalesce(p->'items', '[]'::jsonb));
  v_sub numeric := 0; v_shipc numeric := coalesce(nullif(p->>'ship_cost', '')::numeric, 0);
  v_it jsonb; v_ref text; v_topic text; v_first text; v_pg jsonb; v_m models%rowtype; v_pre boolean := false;
begin
  if coalesce(p->>'hp', '') <> '' then return jsonb_build_object('ok', true, 'ref', 'ST-000000', 'total', 0); end if;
  if coalesce(nullif(p->>'elapsed', '')::numeric, 0) < 3000 then raise exception 'Demasiado rápido. Tenta novamente.'; end if;
  if length(v_name) < 2 or length(v_name) > 80 then raise exception 'Indica o teu nome.'; end if;
  if v_phone !~ '^\+?[0-9]{9,15}$' then raise exception 'Indica um telemóvel válido.'; end if;
  if v_email is not null and (length(v_email) > 120 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then raise exception 'O e-mail não parece válido.'; end if;
  if v_ship not in ('registado', 'expresso', 'cobranca', 'maos_faro') then raise exception 'Escolhe a forma de envio.'; end if;
  if v_pay is not null and v_pay not in ('mbway', 'transf', 'cobranca') then raise exception 'Forma de pagamento inválida.'; end if;
  if v_ship <> 'maos_faro' and (v_address is null or length(v_address) < 8) then raise exception 'Indica a morada para o envio.'; end if;
  if v_n < 1 or v_n > 15 then raise exception 'O pedido tem de ter entre 1 e 15 artigos.'; end if;
  if length(coalesce(v_address, '')) > 300 or length(coalesce(v_notes, '')) > 800 or length(v_items::text) > 20000 then raise exception 'Texto demasiado longo.'; end if;
  if (select count(*) from orders where phone = v_phone and created_at > now() - interval '1 hour') >= 3 then
    raise exception 'Já recebemos o teu pedido. Vamos contactar-te em breve.'; end if;
  if (select count(*) from orders where created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Muitos pedidos neste momento. Tenta daqui a pouco ou fala connosco por WhatsApp.'; end if;

  for v_it in select * from jsonb_array_elements(v_items) loop
    v_sub := v_sub + coalesce((v_it->>'price')::numeric, 0) * greatest(coalesce((v_it->>'qty')::int, 1), 1);
    if v_first is null then v_first := v_it->>'name'; end if;
    if v_it->>'kind' = 'consola' then
      select * into v_m from models where site_id = v_it->>'site_id';
      if found and not exists (select 1 from units where model_id = v_m.id and status = 'available') then v_pre := true; end if;
    end if;
  end loop;

  v_ref := 'ST-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  insert into orders (ref, name, phone, email, model_name, extras, total, subtotal, ship_cost, ship_method, dest, weight_g,
                      delivery, payment, address, notes, preorder, consent_at, items, source)
  values (v_ref, v_name, v_phone, v_email, coalesce(v_first, 'Pedido') || case when v_n > 1 then ' +' || (v_n - 1) else '' end,
          nullif(p->>'summary', ''), v_sub + v_shipc, v_sub, v_shipc, v_ship, v_dest, nullif(p->>'weight', '')::int,
          v_ship, case v_pay when 'transf' then 'transferencia' else v_pay end, v_address, v_notes, v_pre, now(), v_items, 'site');

  select value #>> '{}' into v_topic from settings where key = 'ntfy_topic';
  if v_topic is not null then
    begin
      perform net.http_post(url := 'https://ntfy.sh',
        body := jsonb_build_object('topic', v_topic, 'title', 'Novo pedido ' || v_ref || case when v_pre then ' (pré-reserva)' else '' end,
          'message', coalesce(v_first, '') || case when v_n > 1 then ' + ' || (v_n - 1) || ' artigo(s)' else '' end || ' · ' || (v_sub + v_shipc) || ' €',
          'tags', jsonb_build_array('shopping_cart'), 'priority', 4, 'click', 'https://console-manager.pages.dev/pedidos/'));
    exception when others then null;
    end;
  end if;
  select value into v_pg from settings where key = 'pagamento';
  return jsonb_build_object('ok', true, 'ref', v_ref, 'total', v_sub + v_shipc, 'preorder', v_pre,
    'mbway', v_pg->>'mbway', 'iban', nullif(v_pg->>'iban', ''), 'titular', v_pg->>'titular');
end $$;

-- 4) Seguimento público: só com referência + últimos 4 dígitos do telemóvel; sem dados pessoais
create or replace function order_track(p_ref text, p_phone4 text) returns jsonb
language sql security definer stable set search_path = public as $$
  select case when o.id is null then jsonb_build_object('ok', false) else jsonb_build_object(
    'ok', true, 'ref', o.ref, 'status', o.status, 'created_at', o.created_at, 'paid_at', o.paid_at, 'shipped_at', o.shipped_at,
    'tracking', o.tracking, 'ship_method', o.ship_method, 'total', o.total,
    'items', coalesce((select jsonb_agg(jsonb_build_object('name', i->>'name', 'desc', i->>'desc', 'qty', i->>'qty')) from jsonb_array_elements(o.items) i), '[]'::jsonb)) end
  from (select 1) x left join orders o on upper(o.ref) = upper(btrim(p_ref)) and right(regexp_replace(o.phone, '[^0-9]', '', 'g'), 4) = right(regexp_replace(coalesce(p_phone4, ''), '[^0-9]', '', 'g'), 4)
  limit 1;
$$;

-- 5) Disponibilidade para o site (sem quantidades)
create or replace function site_stock() returns jsonb
language sql security definer stable set search_path = public as $$
  select jsonb_build_object(
    'consoles', coalesce((select jsonb_object_agg(m.site_id, jsonb_build_object(
        's', exists (select 1 from units u where u.model_id = m.id and u.status = 'available'),
        'c', coalesce((select jsonb_agg(distinct c.name) from units u join colors c on c.id = u.color_id where u.model_id = m.id and u.status = 'available'), '[]'::jsonb),
        'eta', m.restock_eta))
      from models m where m.site_id is not null and m.active), '{}'::jsonb),
    'acc', coalesce((select jsonb_object_agg(k.key, k.cores) from (
        select s.key, jsonb_agg(s.color) filter (where s.qty > 0) as cores from accessory_stock s join accessories a on a.key = s.key and a.active group by s.key) k), '{}'::jsonb)
  );
$$;

revoke all on function submit_order_v2(jsonb) from public;
revoke all on function order_track(text, text) from public;
revoke all on function site_stock() from public;
grant execute on function submit_order_v2(jsonb) to anon, authenticated;
grant execute on function order_track(text, text) to anon, authenticated;
grant execute on function site_stock() to anon, authenticated;

-- 6) Lista de pedidos atualiza sozinha na app (tempo real)
do $$ begin
  alter publication supabase_realtime add table orders;
exception when others then null;
end $$;

notify pgrst, 'reload schema';
