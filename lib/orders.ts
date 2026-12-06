import { supabase } from './supabase';

export type Item = {
  kind: 'consola' | 'acessorio'; site_id?: string; key?: string; name: string; desc?: string; color?: string; price: number; qty?: number;
  /** Linux: '64' | '128' (cartão Kioxia incluído). Android: rótulo da versão (ex.: '8GB+128GB'). */
  cap?: string; v?: string;
  /** Android: código da opção (X, A–H) e cartão Samsung (128/256/512/1000) */
  opt?: string; sd?: string; tipo?: 'linux' | 'android';
};
export type Order = {
  id: string; ref: string; created_at: string; status: string; name: string; phone: string; email: string | null;
  model_name: string; version_label: string | null; color: string | null; option_code: string | null; extras: string | null;
  total: number | null; subtotal: number | null; ship_cost: number | null; ship_method: string | null; dest: string | null; weight_g: number | null;
  preorder: boolean; delivery: string; payment: string | null; address: string | null; notes: string | null; internal_notes: string | null;
  items: Item[] | null; tracking: string | null; paid_at: string | null; shipped_at: string | null; stock_done: boolean; source: string;
  public_token: string; confirmed_at: string | null; stock_log: string | null;
};

export const STATUS: { id: string; label: string; tone: string }[] = [
  { id: 'novo', label: 'Novo', tone: 'bg-amber-400 text-slate-950' },
  { id: 'contactado', label: 'Contactado', tone: 'bg-slate-600 text-white' },
  { id: 'confirmado', label: 'Confirmado', tone: 'bg-blue-500 text-white' },
  { id: 'pago', label: 'Pago', tone: 'bg-emerald-500 text-slate-950' },
  { id: 'a_configurar', label: 'A configurar', tone: 'bg-violet-500 text-white' },
  { id: 'enviado', label: 'Enviado', tone: 'bg-teal-500 text-slate-950' },
  { id: 'entregue', label: 'Entregue', tone: 'bg-slate-700 text-slate-200' },
  { id: 'cancelado', label: 'Cancelado', tone: 'bg-red-500/80 text-white' },
];
export const statusOf = (id: string) => STATUS.find(s => s.id === id) ?? STATUS[0];
export const NEXT: Record<string, string> = { novo: 'confirmado', contactado: 'confirmado', confirmado: 'pago', pago: 'a_configurar', a_configurar: 'enviado', enviado: 'entregue' };
export const SHIP: Record<string, string> = { maos_faro: 'Em mãos (Faro)', registado: 'Correio registado', expresso: 'Correio expresso', cobranca: 'À cobrança' };
export const PAY: Record<string, string> = { mbway: 'MB WAY', transferencia: 'Transferência', maos: 'Dinheiro em mãos', cobranca: 'À cobrança' };
export const DEST: Record<string, string> = { cont: 'Continente', acores: 'Açores', madeira: 'Madeira' };
export const SITE = 'https://startechpt.github.io';
/** Link que o cliente abre para ver, confirmar e pagar o pedido. */
export const orderLink = (o: Pick<Order, 'public_token'>) => `${SITE}/#p/${o.public_token}`;
export const cttLink = (code: string) => `https://www.ctt.pt/feapl_2/app/open/objectSearch/objectSearch.jspx?objects=${encodeURIComponent(code)}`;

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

const base = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/transparente|crystal|full|c\/.*$|\(.*?\)/g, ' ').replace(/cinza\b/g, 'cinzento').replace(/\s+/g, ' ').trim().split(' ')[0];
/** Cor do site → cor da app (mesma cor base, ignora "transparente", "full"...). */
export function matchColor(site: string | undefined, appColors: { id: string; name: string }[]) {
  if (!site) return null;
  const exact = appColors.find(c => c.name.toLowerCase() === site.toLowerCase());
  return exact ?? appColors.find(c => base(c.name) === base(site)) ?? null;
}

/** Estados a partir dos quais a venda está fechada e o stock tem de sair. */
export const STOCK_OUT = ['pago', 'a_configurar', 'enviado', 'entregue'];

const sdCap = (t: string | undefined) => {
  const m = String(t ?? '').match(/(1\s?TB|512|256|128|64)\s?GB?/i);
  if (!m) return null; return /TB/i.test(m[1]) ? '1000' : m[1];
};

/**
 * Tira do stock tudo o que o pedido leva: a consola (unidade da cor certa), a bolsa incluída e o microSD
 * (Kioxia nas Linux; Samsung nas opções Android com cartão), mais os acessórios. Não pergunta nada.
 * Devolve as linhas do registo; as que começam por ⚠ falharam (ex.: sem stock dessa cor).
 */
export async function applyStock(o: Order): Promise<{ ok: boolean; log: string[] }> {
  const log: string[] = [];
  const out = async (key: string, color: string, qty: number, label: string) => {
    const { error } = await supabase.rpc('accessory_adjust', { p_key: key, p_color: color, p_delta: -qty, p_note: `pedido ${o.ref}` });
    log.push(error ? `⚠ ${label}: ${error.message}` : `✓ ${label}`);
  };
  const ch = o.source === 'site' ? 'whatsapp' : null;
  for (const it of itemsOf(o)) {
    const qty = Math.max(1, Number(it.qty ?? 1));
    try {
      if (it.kind === 'consola' && it.site_id) {
        const { data: m } = await supabase.from('models').select('id,system').eq('site_id', it.site_id).maybeSingle();
        if (!m) { log.push(`⚠ ${it.name}: modelo não ligado ao site`); continue; }
        const { data: cs } = await supabase.from('colors').select('id,name').eq('model_id', m.id);
        const c = matchColor(it.color, cs ?? []);
        let ver: string | null = null;
        if (m.system === 'android' && it.v) {
          const { data: vs } = await supabase.from('model_versions').select('id,label').eq('model_id', m.id);
          ver = (vs ?? []).find(v => v.label.toLowerCase() === it.v!.toLowerCase())?.id ?? null;
        }
        if (!c) log.push(`⚠ ${it.name}: cor "${it.color ?? ''}" não encontrada`);
        else for (let i = 0; i < qty; i++) {
          let { error } = await supabase.rpc('sell_unit', { p_color: c.id, p_channel: ch, p_version: ver });
          if (error && ver) ({ error } = await supabase.rpc('sell_unit', { p_color: c.id, p_channel: ch, p_version: null }));
          log.push(error ? `⚠ ${it.name} ${c.name}: ${error.message}` : `✓ ${it.name} ${c.name}`);
        }
        const linux = (it.tipo ?? m.system) === 'linux';
        if (linux) {
          await out(`${it.site_id}|bolsa-incluida`, '', qty, `Bolsa incluída · ${it.name}`);
          const cap = it.cap ?? sdCap(it.desc) ?? '';
          if (cap) await out(`microsd|kioxia-${cap}`, '', qty, `MicroSD Kioxia ${cap}GB`);
          else log.push(`⚠ ${it.name}: capacidade do microSD desconhecida`);
        } else {
          const sd = it.sd ?? (it.opt && it.opt !== 'X' ? sdCap(it.desc) : null);
          if (sd) await out(`microsd|samsung-${sd}`, '', qty, `MicroSD Samsung ${sd === '1000' ? '1TB' : sd + 'GB'}`);
        }
      } else if (it.kind === 'acessorio' && it.key) {
        await out(it.key, it.color ?? '', qty, `${it.name}${it.color ? ' ' + it.color : ''}`);
      }
    } catch (e) { log.push(`⚠ ${it.name}: ${(e as Error).message}`); }
  }
  const ok = !log.some(r => r.startsWith('⚠'));
  await supabase.from('orders').update({ stock_done: true, stock_log: log.join('\n') }).eq('id', o.id);
  return { ok, log };
}
