'use client';
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useSession } from '@/lib/useSession';
import { eur } from '@/lib/shop';
import { itemsOf, type Order } from '@/lib/orders';
import Login from '../Login';
import { aReceber, liquido, platMeta } from '@/lib/stock';

type Sold = { id: string; sold_at: string | null; sold_channel: string | null; models: { name: string } | null; model_versions: { price: number } | null };

const PAGOS = ['pago', 'a_configurar', 'enviado', 'entregue'];
const ABERTOS = ['novo', 'contactado', 'confirmado'];
const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const CANAL: Record<string, string> = { olx: 'OLX', wallapop: 'Wallapop', vinted: 'Vinted', marketplace: 'Marketplace', whatsapp: 'WhatsApp', site: 'Site', loja: 'Loja (antiga)', maos: 'Em mãos', proposta: 'Proposta' };
const ym = (d: string) => d.slice(0, 7);
const net = (o: Order) => Number(o.subtotal ?? o.total ?? 0);

function Bars({ rows, fmt }: { rows: [string, number][]; fmt: (n: number) => string }) {
  const max = Math.max(1, ...rows.map(r => r[1]));
  return (
    <ul className="space-y-1.5">
      {rows.map(([l, v]) => (
        <li key={l} className="flex items-center gap-2 text-sm">
          <span className="w-28 shrink-0 truncate text-slate-300">{l}</span>
          <span className="h-3 rounded-full bg-gradient-to-r from-amber-500 to-amber-300" style={{ width: `${Math.max(2, (v / max) * 100)}%` }} />
          <span className="ml-auto shrink-0 pl-2 tabular-nums text-slate-200">{fmt(v)}</span>
        </li>))}
    </ul>);
}

export default function Estatisticas() {
  const { session, loading } = useSession();
  const [orders, setOrders] = useState<Order[]>([]);
  const [sold, setSold] = useState<Sold[]>([]);
  const [ano, setAno] = useState(new Date().getFullYear());

  useEffect(() => {
    if (!session) return;
    supabase.from('orders').select('*').order('created_at').then(r => setOrders((r.data ?? []) as Order[]));
    supabase.from('units').select('id, sold_at, sold_channel, models(name), model_versions(price)').eq('status', 'sold')
      .then(r => setSold((r.data ?? []) as unknown as Sold[]));
  }, [session]);

  const S = useMemo(() => {
    const pagos = orders.filter(o => PAGOS.includes(o.status));
    const doAno = pagos.filter(o => (o.paid_at ?? o.created_at).startsWith(String(ano)));
    const meses: [string, number][] = MES.map((m, i) => [m, doAno.filter(o => +(o.paid_at ?? o.created_at).slice(5, 7) === i + 1).reduce((t, o) => t + net(o), 0)]);
    const total = pagos.reduce((t, o) => t + net(o), 0);
    const totalAno = doAno.reduce((t, o) => t + net(o), 0);
    const porReceber = orders.filter(o => ABERTOS.includes(o.status)).reduce((t, o) => t + Number(o.total ?? 0), 0);
    const portes = pagos.reduce((t, o) => t + Number(o.ship_cost ?? 0), 0);
    const prod = new Map<string, number>();
    pagos.forEach(o => itemsOf(o).filter(i => i.kind === 'consola').forEach(i => prod.set(i.name, (prod.get(i.name) ?? 0) + (i.qty ?? 1))));
    sold.forEach(u => { if (u.models?.name && u.sold_channel !== 'whatsapp') prod.set(u.models.name, (prod.get(u.models.name) ?? 0) + 1); });
    const top = [...prod.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
    const acc = new Map<string, number>();
    pagos.forEach(o => itemsOf(o).filter(i => i.kind === 'acessorio').forEach(i => acc.set(i.name, (acc.get(i.name) ?? 0) + (i.qty ?? 1))));
    const canais = new Map<string, number>();
    orders.forEach(o => canais.set(o.source, (canais.get(o.source) ?? 0) + 1));
    sold.forEach(u => { if (u.sold_channel && u.sold_channel !== 'whatsapp') canais.set(u.sold_channel, (canais.get(u.sold_channel) ?? 0) + 1); });
    const cli = new Map<string, { n: number; v: number; nome: string; ult: string }>();
    pagos.forEach(o => { const k = o.phone.replace(/\D/g, '').slice(-9) || (o.name.startsWith('Cliente ') ? o.ref : o.name.toLowerCase()); const c = cli.get(k) ?? { n: 0, v: 0, nome: o.name, ult: o.created_at }; c.n++; c.v += net(o); c.ult = o.created_at; cli.set(k, c); });
    const repetem = [...cli.values()].filter(c => c.n > 1).sort((a, b) => b.v - a.v);
    const topCli = [...cli.values()].sort((a, b) => b.v - a.v).slice(0, 5);
    const fora = sold.reduce((t, u) => t + Number(u.model_versions?.price ?? 0), 0);
    const anos = [...new Set([...pagos.map(o => +(o.paid_at ?? o.created_at).slice(0, 4)), new Date().getFullYear()])].sort();
    const mesAtual = ym(new Date().toISOString());
    const mes = pagos.filter(o => ym(o.paid_at ?? o.created_at) === mesAtual).reduce((t, o) => t + net(o), 0);
    const cancel = orders.filter(o => o.status === 'cancelado').length;
    const ticket = pagos.length ? total / pagos.length : 0;
    // quanto ficou por canal no ano escolhido: venda − taxa da plataforma − portes
    const porCanal = new Map<string, { n: number; venda: number; taxa: number; portes: number; fica: number; lucro: number; comLucro: number }>();
    doAno.forEach(o => {
      const c = porCanal.get(o.source) ?? { n: 0, venda: 0, taxa: 0, portes: 0, fica: 0, lucro: 0, comLucro: 0 };
      c.n++; c.venda += Number(o.total ?? 0); c.taxa += platMeta(o).fee ?? 0; c.portes += Number(o.ship_cost ?? 0); c.fica += liquido(o);
      const L = (o as Order & { profit?: number | null }).profit; if (L != null) { c.lucro += Number(L); c.comLucro++; }
      porCanal.set(o.source, c);
    });
    const receber = orders.filter(aReceber);
    return { porCanal: [...porCanal.entries()].sort((a, b) => b[1].fica - a[1].fica), receber: { n: receber.length, v: receber.reduce((t, o) => t + liquido(o), 0) }, pagos, meses, total, totalAno, porReceber, portes, top, acc: [...acc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8), canais: [...canais.entries()].sort((a, b) => b[1] - a[1]), repetem, topCli, cli: cli.size, fora, anos, mes, cancel, ticket };
  }, [orders, sold, ano]);

  if (loading) return <p className="mt-16 text-center text-slate-400">A carregar…</p>;
  if (!session) return <Login />;
  const K = ({ l, v, s }: { l: string; v: string; s?: string }) => <div className="card"><p className="text-xs text-slate-400">{l}</p><p className="text-xl font-bold">{v}</p>{s && <p className="text-xs text-slate-500">{s}</p>}</div>;

  return (
    <>
      <header>
        <p className="text-xs uppercase tracking-widest text-amber-400">Star Tech</p>
        <h1 className="text-2xl font-bold">Estatísticas</h1>
        <p className="text-sm text-slate-400">Faturação = pedidos pagos (sem portes). Vendas por OLX/Vinted contam pelo preço da versão.</p>
      </header>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <K l="Este mês" v={eur(S.mes)} />
        <K l={`Em ${ano}`} v={eur(S.totalAno)} />
        {S.porCanal.some(([, c]) => c.comLucro) && <K l={`Lucro em ${ano}`} v={eur(Math.round(S.porCanal.reduce((t, [, c]) => t + c.lucro, 0) * 100) / 100)} s={`${S.porCanal.reduce((t, [, c]) => t + c.comLucro, 0)} vendas com lucro calculado na folha`} />}
        <K l="Total (pedidos)" v={eur(S.total)} s={`${S.pagos.length} pedidos pagos · média ${eur(S.ticket)}`} />
        <K l="Por receber" v={eur(S.porReceber)} s="novos, contactados e confirmados" />
        <K l="A receber (Vinted/Wallapop)" v={eur(Math.round(S.receber.v * 100) / 100)} s={`${S.receber.n} venda(s) ainda não concluída(s)`} />
        <K l="Vendas fora do site" v={eur(S.fora)} s={`${sold.length} unidades marcadas como vendidas`} />
        <K l="Clientes" v={String(S.cli)} s={`${S.repetem.length} voltaram a comprar · ${S.cancel} cancelados`} />
      </div>

      <section className="card mt-4">
        <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">Faturação por mês</h2>
          <select className="input !w-auto !py-1" value={ano} onChange={e => setAno(+e.target.value)}>{S.anos.map(a => <option key={a}>{a}</option>)}</select></div>
        <Bars rows={S.meses} fmt={eur} />
        <p className="mt-2 text-xs text-slate-500">Portes cobrados (total): {eur(S.portes)}</p>
      </section>

      <section className="card mt-3"><h2 className="mb-1 font-semibold">Quanto ficou por canal · {ano}</h2>
        <p className="mb-3 text-xs text-slate-500">Venda − taxa da plataforma − portes pagos{S.porCanal.some(([, c]) => c.comLucro) ? '. Lucro = depois do custo dos artigos (vem da folha).' : ''}</p>
        {S.porCanal.length ? <>
          <Bars rows={S.porCanal.map(([k, c]) => [CANAL[k] ?? k, Math.round(c.fica * 100) / 100] as [string, number])} fmt={eur} />
          <ul className="mt-3 space-y-1 text-xs text-slate-400">{S.porCanal.map(([k, c]) => <li key={k} className="flex flex-wrap justify-between gap-x-2"><span className="text-slate-300">{CANAL[k] ?? k} · {c.n} venda{c.n > 1 ? 's' : ''}</span>
            <span>venda {eur(Math.round(c.venda * 100) / 100)}{c.taxa ? ` − taxas ${eur(Math.round(c.taxa * 100) / 100)}` : ''}{c.portes ? ` − portes ${eur(Math.round(c.portes * 100) / 100)}` : ''} = <b className="text-slate-200">{eur(Math.round(c.fica * 100) / 100)}</b>{c.comLucro ? <> · lucro <b className="text-emerald-400">{eur(Math.round(c.lucro * 100) / 100)}</b>{c.comLucro < c.n ? ` (${c.comLucro}/${c.n})` : ''}</> : null}</span></li>)}</ul>
        </> : <p className="text-sm text-slate-400">Sem vendas em {ano}.</p>}</section>

      <section className="card mt-3"><h2 className="mb-3 font-semibold">Consolas mais vendidas</h2>
        {S.top.length ? <Bars rows={S.top} fmt={n => `${n}×`} /> : <p className="text-sm text-slate-400">Ainda sem vendas registadas.</p>}</section>

      {S.acc.length > 0 && <section className="card mt-3"><h2 className="mb-3 font-semibold">Acessórios mais vendidos</h2><Bars rows={S.acc} fmt={n => `${n}×`} /></section>}

      <section className="card mt-3"><h2 className="mb-3 font-semibold">De onde vêm as vendas</h2>
        {S.canais.length ? <Bars rows={S.canais.map(([k, v]) => [CANAL[k] ?? k, v] as [string, number])} fmt={n => String(n)} /> : <p className="text-sm text-slate-400">Sem dados.</p>}</section>

      <section className="card mt-3"><h2 className="mb-2 font-semibold">Melhores clientes</h2>
        {S.topCli.length ? <ul className="space-y-1 text-sm">{S.topCli.map(c => <li key={c.nome + c.ult} className="flex justify-between"><span>{c.nome} <span className="text-slate-500">· {c.n} pedido{c.n > 1 ? 's' : ''}</span></span><b>{eur(c.v)}</b></li>)}</ul>
          : <p className="text-sm text-slate-400">Ainda sem pedidos pagos.</p>}</section>
    </>
  );
}
