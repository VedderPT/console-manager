import { supabase } from './supabase';

export type Item = { kind: 'consola' | 'acessorio'; site_id?: string; key?: string; name: string; desc?: string; color?: string; price: number; qty?: number };
export type Order = {
  id: string; ref: string; created_at: string; status: string; name: string; phone: string; email: string | null;
  model_name: string; version_label: string | null; color: string | null; option_code: string | null; extras: string | null; cost?: number | null; profit?: number | null;
  total: number | null; subtotal: number | null; ship_cost: number | null; ship_method: string | null; dest: string | null; weight_g: number | null;
  preorder: boolean; delivery: string; payment: string | null; address: string | null; notes: string | null; internal_notes: string | null;
  items: Item[] | null; tracking: string | null; paid_at: string | null; shipped_at: string | null; stock_done: boolean; source: string;
  public_token?: string | null; confirmed_at?: string | null;
};

export const STATUS: { id: string; label: string; tone: string }[] = [
  { id: 'proposta', label: 'Proposta', tone: 'bg-sky-400 text-slate-950' },
  { id: 'novo', label: 'Novo', tone: 'bg-amber-400 text-slate-950' },
  { id: 'contactado', label: 'Contactado', tone: 'bg-slate-600 text-white' },
  { id: 'confirmado', label: 'Confirmado', tone: 'bg-blue-500 text-white' },
  { id: 'pago', label: 'Pago', tone: 'bg-emerald-500 text-slate-950' },
  { id: 'a_configurar', label: 'A preparar', tone: 'bg-violet-500 text-white' },
  { id: 'enviado', label: 'Enviado', tone: 'bg-teal-500 text-slate-950' },
  { id: 'entregue', label: 'Entregue', tone: 'bg-emerald-800 text-emerald-100' },
  { id: 'cancelado', label: 'Cancelado', tone: 'bg-red-500/80 text-white' },
];
export const statusOf = (id: string) => STATUS.find(s => s.id === id) ?? STATUS[1];
export const NEXT: Record<string, string> = { novo: 'confirmado', contactado: 'confirmado', confirmado: 'pago', pago: 'a_configurar', a_configurar: 'enviado', enviado: 'entregue' };
export const SHIP: Record<string, string> = { maos_faro: 'Em mãos (Faro)', registado: 'Correio registado', expresso: 'Correio expresso', cobranca: 'À cobrança' };
export const PAY: Record<string, string> = { mbway: 'MB WAY', transferencia: 'Transferência', maos: 'Dinheiro em mãos', cobranca: 'À cobrança' };
export const DEST: Record<string, string> = { cont: 'Continente', acores: 'Açores', madeira: 'Madeira', es: 'Espanha continental' };
/** Nome da forma de envio (Espanha tem um só envio, com portes fixos). */
export const shipName = (o: { ship_method: string | null; delivery: string; dest: string | null }) =>
  o.dest === 'es' ? 'Correio para Espanha' : SHIP[o.ship_method ?? o.delivery] ?? o.delivery;
export const SITE = 'https://startechpt.github.io';
/** Página pública do pedido no site (resumo, pagamento e botão "Confirmar" para o cliente). */
export const orderLink = (o: { public_token?: string | null; dest?: string | null }) => (o.public_token ? `${SITE}/${o.dest === 'es' ? '?lang=es' : ''}#p/${o.public_token}` : '');
/** Chave do "modo loja" do site (settings.loja_pin, migração 012). */
export async function getLojaPin(): Promise<string> {
  const { data } = await supabase.from('settings').select('value').eq('key', 'loja_pin').maybeSingle();
  return typeof data?.value === 'string' ? data.value : '';
}
/** Abre o site em modo loja: nova proposta, ou o pedido para alterar. */
export const lojaLink = (pin: string, token?: string | null) => `${SITE}/#loja/${encodeURIComponent(pin)}/${token ? 'e/' + token : 'nova'}`;
export const cttLink = (code: string) => `https://www.ctt.pt/feapl_2/app/open/objectSearch/objectSearch.jspx?objects=${encodeURIComponent(code.replace(/\s+/g, ''))}`;

/** Lista de artigos (pedidos do site têm items; os antigos da /loja têm modelo + extras). */
export function itemsOf(o: Order): Item[] {
  if (o.items && o.items.length) return o.items;
  return [{ kind: 'consola', name: o.model_name, desc: [o.version_label, o.color && `Cor ${o.color}`, o.option_code && `Opção ${o.option_code}`, o.extras].filter(Boolean).join(' · '), price: Number(o.total ?? 0) }];
}

export type Pagamento = { mbway: string; iban: string; titular: string };
export async function getPagamento(): Promise<Pagamento> {
  const { data } = await supabase.from('settings').select('value').eq('key', 'pagamento').maybeSingle();
  return { mbway: '', iban: '', titular: 'Star Tech', ...(data?.value as Partial<Pagamento> ?? {}) };
}

// "Branco Transparente (Crystal)" na app = "Crystal" no site
const base = (s: string) => /\bcrystal\b/i.test(s) ? 'crystal' : s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/transparente|crystal|full|c\/.*$|\(.*?\)/g, ' ').replace(/cinza\b/g, 'cinzento').replace(/\s+/g, ' ').trim().split(' ')[0];
/** Cor do site → cor da app (mesma cor base, ignora "transparente", "full"...). */
export function matchColor(site: string | undefined, appColors: { id: string; name: string }[]) {
  if (!site) return null;
  const exact = appColors.find(c => c.name.toLowerCase() === site.toLowerCase());
  return exact ?? appColors.find(c => base(c.name) === base(site)) ?? null;
}

/** Cores e acessórios em espanhol, para as mensagens a clientes de Espanha. */
const ES: [RegExp, string][] = [
  [/Bolsa de armazenamento/g, 'Funda de almacenamiento'], [/Botões ABXY \+ capas de joystick/g, 'Botones ABXY + tapas de joystick'],
  [/Capa de silicone/g, 'Funda de silicona'], [/Capa protetora \(shell\)/g, 'Carcasa protectora'], [/Tampa traseira transparente/g, 'Tapa trasera transparente'], [/Grip TPU/g, 'Grip de TPU'], [/^Bolsa /, 'Funda '],
  [/\bPreto\b/g, 'Negro'], [/\bBranco\b/g, 'Blanco'], [/\bCinzento\b/g, 'Gris'], [/\bRoxo\b/g, 'Morado'], [/\bAmarelo\b/g, 'Amarillo'], [/\bVermelho\b/g, 'Rojo'], [/\bLaranja\b/g, 'Naranja'],
  [/\bPrata\b/g, 'Plata'], [/\bGelo\b/g, 'Hielo'], [/\bIndigo\b/g, 'Índigo'], [/\bCreme\b/g, 'Crema'], [/\bCrystal\b/g, 'Cristal'], [/c\/ ?Joystick/g, 'con joystick'],
];
export const toEs = (s: string) => ES.reduce((t, [a, b]) => t.replace(a, b), s);

/** Mensagens WhatsApp em espanhol (pedidos com destino Espanha: só transferência, sem envio à cobrança). */
export function waEs(o: Order, pg: Pagamento, eur: (n: number) => string) {
  const first = o.name === 'Cliente' ? '' : ' ' + o.name.split(' ')[0];
  const its = itemsOf(o).map(i => `${i.qty && i.qty > 1 ? i.qty + '× ' : ''}${toEs(i.name)}${i.color ? ' ' + toEs(i.color) : ''}`).join(', ');
  const link = orderLink(o); const total = eur(Number(o.total ?? 0));
  const pay = pg.iban ? `transferencia bancaria al IBAN ${pg.iban}${pg.titular ? ' (' + pg.titular + ')' : ''}` : 'transferencia bancaria';
  return {
    confirmar: `¡Hola${first}! Hemos recibido tu pedido ${o.ref}: ${its}. Total ${total}${o.ship_cost === null ? ' (sin gastos de envío)' : ' (gastos de envío incluidos)'}. Para confirmar, puedes pagar por ${pay}, indicando la referencia ${o.ref}.${link ? ` Resumen y datos de pago: ${link}` : ''} ¡Gracias! Star Tech`,
    proposta: `¡Hola${first}! He preparado tu propuesta ${o.ref} en Star Tech: ${its}. Total ${total}${o.ship_cost === null ? ' (sin gastos de envío)' : ''}. Mira aquí si está todo bien (puedes cambiar lo que quieras y poner tu dirección) y confirma: ${link} ¡Gracias! Star Tech`,
    pago: `¡Hola${first}! Hemos recibido el pago del pedido ${o.ref}, ¡gracias! Vamos a prepararlo y probarlo todo, y te avisamos cuando salga.`,
    enviado: `¡Hola${first}! Tu pedido ${o.ref} ya está en camino por correo.${o.tracking ? `\n\nCódigo de seguimiento CTT: ${o.tracking}\n${cttLink(o.tracking)}\nEn la web de CTT, marca «No soy un robot» y pulsa «Procurar» (buscar).\n\n` : ' '}Puedes seguirlo en ${link || SITE + '/?lang=es#seguir'}. ¡A disfrutar! Star Tech`,
  };
}
