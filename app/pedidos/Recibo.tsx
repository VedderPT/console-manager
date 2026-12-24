'use client';
import type { CSSProperties, ReactNode } from 'react';
import { eur } from '@/lib/shop';
import { shipName, PAY, SITE, type Item, type Order } from '@/lib/orders';
import { accImg, androidSplit, consoleImg, optionOf, sdSprite, type Catalog } from '@/lib/catalog';
import { infoOf } from './ItemCard';
import { isCanal } from '@/lib/stock';
import { valorCobranca } from './ShipCopy';

type ItemX = Item & { sdx?: number; tipo?: string; cap?: string; opt?: string; sd?: string; of?: string; pp?: { base?: number; opt?: number } };
type Row = { img?: string; sprite?: CSSProperties | null; badge?: string; title: ReactNode; sub?: ReactNode; price: string; strong?: boolean };

const isCobranca = (o: Order) => o.ship_method === 'cobranca' || o.payment === 'cobranca';
const fdate = (d?: string | null) => (d ? new Date(d).toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit' }) : '');

function Thumb({ r, big }: { r: Row; big?: boolean }) {
  const cls = big ? 'h-[54px] w-[76px] rounded-[10px]' : 'h-[33px] w-[44px] rounded-md';
  if (r.sprite) return <span role="img" aria-label="microSD" className={`${cls} shrink-0 bg-white bg-no-repeat`} style={r.sprite} />;
  if (r.img) return <img src={r.img} alt="" className={`${cls} shrink-0 bg-slate-200 object-contain p-0.5`} />;
  return <span className={`${cls} flex shrink-0 items-center justify-center bg-amber-950 text-xs font-bold text-amber-400`}>{r.badge ?? '•'}</span>;
}

/** Pedido em formato de recibo: cada consola com o que leva por baixo, tudo com o seu preço. */
export default function Recibo({ o, items, cat }: { o: Order; items: Item[]; cat: Catalog | null }) {
  const its = items as ItemX[];
  // vendas fora do site só têm o total: não mostrar preços a zero
  const fora = isCanal(o.source);
  const money = (n: number) => (fora && !n ? '' : eur(n));
  const consolas = its.filter(i => i.kind === 'consola');
  const used = new Set<number>();
  const childOf = (c: ItemX) => its.map((a, k) => [a, k] as const).filter(([a, k]) => a.kind === 'acessorio' && !used.has(k) && (a.of === c.site_id || (!a.of && a.key?.startsWith(`${c.site_id}|`))));

  const groups = consolas.map(c => {
    const f = infoOf(c); const qty = Math.max(1, Number(c.qty ?? 1)); const price = Number(c.price) * qty;
    const head: Row = { img: consoleImg(cat, c.site_id, c.color), title: <>{qty > 1 ? `${qty}× ` : ''}{c.name}</>, sub: [f.cor, f.linux ? f.sistema : f.versao].filter(Boolean).join(' · '), price: money(price), strong: true };
    const rows: Row[] = [];
    if (f.linux) {
      if (c.sdx) head.price = eur((Number(c.price) - Number(c.sdx)) * qty);
      if (f.sd) { const pny = /pny/i.test(f.sd); const nm = /kioxia|pny/i.test(f.sd) ? f.sd : `Kioxia ${f.sd}`; const cap = String(f.sd).replace(/\D/g, ''); const sk = (c as ItemX & { sdk?: string }).sdk || (pny ? 'pny-128' : ['64', '128'].includes(cap) ? `kioxia-${cap}` : ''); rows.push({ sprite: sk ? null : sdSprite(f.sd, false), img: sk ? `${SITE}/img/sd-${sk}.webp` : undefined, title: `microSD ${nm} · com jogos`, price: c.sdx ? `+${eur(Number(c.sdx))}` : 'incluído' }); }
      else if (fora) rows.push({ badge: '—', title: 'Sem cartão', price: '' });
      if (f.jogos.length) rows.push({ badge: String(f.jogos.length), title: f.jogosTitulo || 'Jogos extra', sub: <span className="text-amber-300">{f.jogos.join(' · ')}</span>, price: 'incluído' });
    } else if (c.opt || (f.opcao && !/^Só a consola/i.test(f.opcao))) {
      const sp = androidSplit(cat, Number(c.price), c.opt, c.pp); const op = optionOf(cat, c.opt);
      head.price = eur(sp.base * qty);
      const cap = op?.cap ?? (c.sd ? Number(c.sd) : undefined);
      const oid = c.opt || f.opcao.split(/\s/)[0]; const onome = op?.nome ?? f.opcao.replace(/^\S+\s*[—-]\s*/, '');
      rows.push({ sprite: cap ? sdSprite(cap, true) : null, badge: '⚙', title: `Opção ${oid}${onome ? ' · ' + onome : ''}`, sub: cap ? `microSD ${cap >= 1000 ? '1 TB' : cap + ' GB'} com jogos` : 'Configuração sem cartão', price: eur(sp.opt * qty) });
      if (f.jogos.length) rows.push({ badge: String(f.jogos.length), title: f.jogosTitulo || 'Jogos à escolha', sub: <span className="text-amber-300">{f.jogos.join(' · ')}</span>, price: 'incluído' });
    }
    else if (fora && c.sd) rows.push({ sprite: sdSprite(c.sd, true), badge: 'SD', title: `microSD ${Number(c.sd) >= 1000 ? '1 TB' : c.sd + ' GB'} Samsung`, price: '' });
    for (const [a, k] of childOf(c)) {
      used.add(k); const aq = Math.max(1, Number(a.qty ?? 1));
      rows.push({ img: accImg(cat, a.key, a.color), badge: '🎒', title: `${aq > 1 ? aq + '× ' : ''}${a.name.replace(/\s·\s.*$/, '')}${a.color ? ' · ' + a.color : ''}`, price: Number(a.price) ? eur(Number(a.price) * aq) : fora ? '' : 'incluído' });
    }
    return { head, rows, extra: f.linux ? 'Bolsa + película incluídas' : f.outros.filter(x => !/^Incluído/.test(x)).join(' · ') };
  });
  const soltos = its.map((a, k) => [a, k] as const).filter(([a, k]) => a.kind === 'acessorio' && !used.has(k));

  const sub = its.reduce((t, i) => t + Number(i.price) * Math.max(1, Number(i.qty ?? 1)), 0);
  const n = its.filter(i => Number(i.price) > 0).length;
  const ship = o.ship_cost === null ? null : Number(o.ship_cost);
  const total = Number(o.total ?? sub + (ship ?? 0));
  const cob = isCobranca(o);
  const maos = (o.ship_method ?? o.delivery) === 'maos_faro';

  const line = (r: Row, k: number) => (
    <div key={k} className="flex items-center gap-2.5">
      <Thumb r={r} />
      <div className="min-w-0 flex-1 text-[13px] leading-snug">{r.title}{r.sub ? <div className="text-xs text-slate-400">{r.sub}</div> : null}</div>
      <span className={`whitespace-nowrap text-[13px] ${r.price === 'incluído' ? 'text-xs text-slate-400' : 'font-semibold'}`}>{r.price}</span>
    </div>);

  return (
    <div className="space-y-3">
      <p className="text-[11px] uppercase tracking-widest text-slate-400">Artigos</p>
      {groups.map((g, k) => (
        <div key={k} className={`space-y-2 ${k ? 'border-t border-slate-800 pt-3' : ''}`}>
          <div className="flex items-center gap-2.5">
            <Thumb r={g.head} big />
            <div className="min-w-0 flex-1"><p className="font-bold leading-tight">{g.head.title}</p><p className="text-xs text-slate-300">{g.head.sub}</p></div>
            <b className="whitespace-nowrap">{g.head.price}</b>
          </div>
          {(g.rows.length > 0 || g.extra) && (
            <div className="ml-5 space-y-2 border-l-2 border-slate-800 pl-3">
              {g.rows.map(line)}
              {g.extra && <p className="text-xs text-slate-400">{g.extra}</p>}
            </div>)}
        </div>))}
      {soltos.length > 0 && (
        <div className={`space-y-2 ${groups.length ? 'border-t border-slate-800 pt-3' : ''}`}>
          {soltos.map(([a], k) => line({ img: accImg(cat, a.key, a.color), badge: '🎒', title: `${Number(a.qty ?? 1) > 1 ? a.qty + '× ' : ''}${a.name}${a.color ? ' · ' + a.color : ''}`, price: money(Number(a.price) * Math.max(1, Number(a.qty ?? 1))) }, k))}
        </div>)}

      <div className="space-y-1.5 border-t border-slate-800 pt-3 text-[13px]">
        {!fora && <><div className="flex justify-between text-slate-300"><span>Subtotal ({n} {n === 1 ? 'artigo' : 'artigos'})</span><span>{eur(sub)}</span></div>
        <div className="flex justify-between text-slate-300"><span>Portes · {shipName(o)}</span><span>{ship === null ? 'a definir' : eur(ship)}</span></div></>}
        <div className="flex justify-between text-lg font-extrabold text-amber-400"><span>Total</span><span>{eur(total)}</span></div>
        {cob ? (
          <div className="mt-2 space-y-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 p-2.5">
            <p className="text-xs font-semibold uppercase tracking-wide text-sky-300">Envio à cobrança</p>
            <div className="flex justify-between"><span>1. Portes, pagos antes{o.paid_at ? ` · ${fdate(o.paid_at)}` : ''}</span>
              <span className={o.paid_at ? 'text-emerald-400' : 'text-amber-300'}>{eur(ship ?? 0)} {o.paid_at ? '✓' : '· por pagar'}</span></div>
            <div className="flex justify-between font-bold"><span>2. A cobrar pelos CTT na entrega</span><span className="text-sky-200">{eur(valorCobranca(o))}</span></div>
            <p className="text-xs text-slate-400">"Pago" na app = portes recebidos. O resto chega pelos CTT.</p>
          </div>
        ) : (
          <div className={`flex justify-between text-xs ${o.paid_at ? 'text-emerald-400' : 'text-slate-400'}`}>
            <span>{PAY[o.payment ?? ''] ?? o.payment ?? 'Pagamento por escolher'}{o.payment === 'maos' || (maos && !o.payment) ? ' · paga na entrega em Faro' : ''}</span>
            <span>{o.paid_at ? `pago a ${fdate(o.paid_at)} ✓` : 'por pagar'}</span>
          </div>)}
      </div>
    </div>);
}

/** Passos do pedido; na entrega em mãos não há "Enviado". */
export function Progresso({ o }: { o: Order }) {
  if (['proposta', 'cancelado'].includes(o.status)) return null;
  const maos = (o.ship_method ?? o.delivery) === 'maos_faro';
  const passos: [string, string][] = [['novo', 'Novo'], ['confirmado', 'Confirm.'], ['pago', isCobranca(o) ? 'Portes' : 'Pago'], ['a_configurar', 'A preparar'], ...(maos ? [] : [['enviado', 'Enviado'] as [string, string]]), ['entregue', 'Entregue']];
  const ordem = ['novo', 'contactado', 'confirmado', 'pago', 'a_configurar', 'enviado', 'entregue'];
  const atual = ordem.indexOf(o.status);
  return (
    <ol aria-label="Progresso do pedido" className="grid gap-1 text-center text-[10px] text-slate-400" style={{ gridTemplateColumns: `repeat(${passos.length}, minmax(0, 1fr))` }}>
      {passos.map(([id, label]) => {
        const i = ordem.indexOf(id); const feito = i < atual || (i === atual && id === 'entregue'); const aqui = i === atual || (id === 'confirmado' && o.status === 'contactado');
        return <li key={id} className={aqui ? 'font-semibold text-slate-100' : ''}><div className={`mb-1 h-1 rounded ${id === 'entregue' && (feito || aqui) ? 'bg-emerald-400' : aqui ? 'bg-teal-400' : feito || i < atual ? 'bg-amber-400' : 'bg-slate-700'}`} />{label}</li>;
      })}
    </ol>);
}
