import { supabase } from './supabase';
import { matchColor, type Item } from './orders';

/** Estados a partir dos quais a venda está fechada e o stock tem de sair. */
export const STOCK_OUT = ['pago', 'a_configurar', 'enviado', 'entregue'];

/** Canais de venda fora do site. */
export const CANAIS: [string, string][] = [['vinted', 'Vinted'], ['wallapop', 'Wallapop'], ['olx', 'OLX'], ['marketplace', 'Marketplace'], ['whatsapp', 'WhatsApp'], ['maos', 'Em mãos']];
export const canalName = (s: string) => CANAIS.find(c => c[0] === s)?.[1] ?? (s === 'site' ? 'site' : s === 'proposta' ? 'proposta' : 'loja');
export const isCanal = (s: string) => CANAIS.some(c => c[0] === s);

/** Dados da plataforma numa venda Vinted/Wallapop/…: guardados em orders.extras como JSON (coluna antiga, livre nestas vendas; não exige migração). */
export type PlatMeta = { user?: string; pref?: string; fee?: number };
export function platMeta(o: { source: string; extras: string | null }): PlatMeta {
  if (!isCanal(o.source) || !o.extras || o.extras[0] !== '{') return {};
  try { const j = JSON.parse(o.extras); return (j && j.plat) || {}; } catch { return {}; }
}
export const platExtras = (m: PlatMeta) => {
  const c: PlatMeta = {};
  if (m.user?.trim()) c.user = m.user.trim();
  if (m.pref?.trim()) c.pref = m.pref.trim();
  if (m.fee && m.fee > 0) c.fee = Math.round(m.fee * 100) / 100;
  return Object.keys(c).length ? JSON.stringify({ plat: c }) : null;
};
/** O que fica para a loja: preço − taxa da plataforma − portes pagos. */
export const liquido = (o: { source: string; extras: string | null; total: number | null; ship_cost: number | null }) =>
  Math.round((Number(o.total ?? 0) - (platMeta(o).fee ?? 0) - Number(o.ship_cost ?? 0)) * 100) / 100;

type Extra = { tipo?: string; v?: string };
/**
 * Tira do stock as consolas (unidade da cor e versão certas), a bolsa incluída das Linux e os acessórios.
 * Os cartões microSD só têm "disponível/esgotado" na app, por isso não descontam aqui (contam na folha).
 */
export async function baixaItems(items: Item[], ref: string): Promise<{ ok: boolean; log: string[] }> {
  const log: string[] = [];
  // 'whatsapp' = saiu por um pedido da app (as estatísticas contam-no pelo pedido, não duas vezes)
  const channel = 'whatsapp';
  for (const raw of items) {
    const it = raw as Item & Extra;
    const qty = Math.max(1, Number(it.qty ?? 1));
    try {
      if (it.kind === 'consola' && it.site_id) {
        const { data: m } = await supabase.from('models').select('id,system').eq('site_id', it.site_id).maybeSingle();
        if (!m) { log.push(`⚠ ${it.name}: modelo não ligado ao site`); continue; }
        const { data: cs } = await supabase.from('colors').select('id,name').eq('model_id', m.id);
        const c = matchColor(it.color, cs ?? []);
        if (!c) { log.push(`⚠ ${it.name}: cor "${it.color ?? ''}" não encontrada`); continue; }
        let ver: string | null = null;
        if (m.system === 'android' && it.v) {
          const { data: vs } = await supabase.from('model_versions').select('id,label').eq('model_id', m.id);
          ver = (vs ?? []).find(v => v.label.toLowerCase() === it.v!.toLowerCase())?.id ?? null;
        }
        for (let i = 0; i < qty; i++) {
          let { error } = await supabase.rpc('sell_unit', { p_color: c.id, p_channel: channel, p_version: ver });
          // unidades antigas sem versão registada
          if (error && ver) ({ error } = await supabase.rpc('sell_unit', { p_color: c.id, p_channel: channel, p_version: null }));
          if (error) throw error;
        }
        log.push(`✓ ${qty > 1 ? qty + '× ' : ''}${it.name} ${c.name}`);
        if ((it.tipo ?? m.system) === 'linux') {
          // a bolsa vai incluída: desconta se houver (sem aviso se não estiver registada)
          await supabase.rpc('accessory_adjust', { p_key: `${it.site_id}|bolsa-incluida`, p_color: '', p_delta: -qty, p_note: `pedido ${ref}` });
        }
      } else if (it.kind === 'acessorio' && it.key) {
        const { error } = await supabase.rpc('accessory_adjust', { p_key: it.key, p_color: it.color ?? '', p_delta: -qty, p_note: `pedido ${ref}` });
        if (error) throw error;
        log.push(`✓ ${it.name}${it.color ? ' ' + it.color : ''}`);
      }
    } catch (e) { log.push(`⚠ ${it.name}: ${(e as Error).message}`); }
  }
  return { ok: !log.some(r => r.startsWith('⚠')), log };
}

/** O contrário da baixa: usado ao anular ou editar uma venda. */
export async function devolveItems(items: Item[], ref: string): Promise<{ ok: boolean; log: string[] }> {
  const log: string[] = [];
  for (const raw of items) {
    const it = raw as Item & Extra;
    const qty = Math.max(1, Number(it.qty ?? 1));
    try {
      if (it.kind === 'consola' && it.site_id) {
        const { data: m } = await supabase.from('models').select('id,system').eq('site_id', it.site_id).maybeSingle();
        if (!m) continue;
        const { data: cs } = await supabase.from('colors').select('id,name').eq('model_id', m.id);
        const c = matchColor(it.color, cs ?? []);
        if (!c) continue;
        let ver: string | null = null;
        if (m.system === 'android' && it.v) {
          const { data: vs } = await supabase.from('model_versions').select('id,label').eq('model_id', m.id);
          ver = (vs ?? []).find(v => v.label.toLowerCase() === it.v!.toLowerCase())?.id ?? null;
        }
        const sold = () => supabase.from('units').select('id').eq('color_id', c.id).eq('status', 'sold').order('sold_at', { ascending: false }).limit(qty);
        let { data: us } = ver ? await sold().eq('version_id', ver) : await sold();
        if (ver && (us ?? []).length < qty) ({ data: us } = await sold());
        const ids = (us ?? []).map(u => u.id);
        if (ids.length) {
          const { error } = await supabase.from('units').update({ status: 'available', sold_at: null, sold_channel: null }).in('id', ids);
          if (error) throw error;
        }
        log.push(ids.length === qty ? `↩ ${it.name} ${c.name}` : `⚠ ${it.name} ${c.name}: só ${ids.length} de ${qty} devolvidas`);
        if ((it.tipo ?? m.system) === 'linux') await supabase.rpc('accessory_adjust', { p_key: `${it.site_id}|bolsa-incluida`, p_color: '', p_delta: qty, p_note: `anulação ${ref}` });
      } else if (it.kind === 'acessorio' && it.key) {
        const { error } = await supabase.rpc('accessory_adjust', { p_key: it.key, p_color: it.color ?? '', p_delta: qty, p_note: `anulação ${ref}` });
        if (error) throw error;
        log.push(`↩ ${it.name}${it.color ? ' ' + it.color : ''}`);
      }
    } catch (e) { log.push(`⚠ ${it.name}: ${(e as Error).message}`); }
  }
  return { ok: !log.some(r => r.startsWith('⚠')), log };
}
