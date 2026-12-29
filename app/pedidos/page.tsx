'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useSession } from '@/lib/useSession';
import { intlPhone, openWa, eur } from '@/lib/shop';
import { STATUS, NEXT, shipName, waEs, SITE, orderLink, cttLink, statusOf, itemsOf, getPagamento, getLojaPin, lojaLink, type Order, type Pagamento } from '@/lib/orders';
import Login from '../Login';
import { itemShort } from './ItemCard';
import Recibo, { Progresso } from './Recibo';
import { useCatalog } from '@/lib/catalog';
import ShipCopy from './ShipCopy';
import NovaVenda from './NovaVenda';
import { STOCK_OUT, aReceber, baixaItems, canalName, devolveItems, isCanal, liquido, platMeta } from '@/lib/stock';

const TABS = [
  ['novos', 'Novos', (o: Order) => o.status === 'novo'],
  ['propostas', 'Propostas', (o: Order) => o.status === 'proposta'],
  ['curso', 'Em curso', (o: Order) => ['contactado', 'confirmado', 'pago', 'a_configurar'].includes(o.status)],
  ['enviados', 'Enviados', (o: Order) => o.status === 'enviado'],
  ['entregues', 'Entregues', (o: Order) => o.status === 'entregue'],
  ['cancelados', 'Cancelados', (o: Order) => o.status === 'cancelado'],
  ['receber', 'A receber', (o: Order) => aReceber(o)],
  ['todos', 'Todos', () => true],
] as const;

export default function Pedidos() {
  const { session, loading } = useSession();
  const [orders, setOrders] = useState<Order[]>([]);
  const [tab, setTab] = useState<string>('novos');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [pg, setPg] = useState<Pagamento>({ mbway: '', iban: '', titular: 'Star Tech' });
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState('');
  const [pin, setPin] = useState('');
  const [nova, setNova] = useState(false);
  const [editar, setEditar] = useState('');
  const cat = useCatalog();

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('orders').select('*').order('created_at', { ascending: false }).limit(300);
    if (error) setMsg(error.message); else setOrders(data as Order[]);
  }, []);
  useEffect(() => { if (session) { load(); getPagamento().then(setPg); getLojaPin().then(setPin); } }, [session, load]);
  useEffect(() => {
    if (!session) return;
    const ch = supabase.channel('orders').on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => load()).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [session, load]);

  const counts = useMemo(() => Object.fromEntries(TABS.map(([id, , f]) => [id, orders.filter(f).length])), [orders]);
  const month = useMemo(() => {
    const d = new Date(); const ini = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
    const L = orders.filter(o => new Date(o.created_at).getTime() >= ini && !['cancelado', 'novo', 'contactado', 'proposta'].includes(o.status));
    return { n: L.length, total: L.reduce((t, o) => t + Number(o.total ?? 0), 0) };
  }, [orders]);

  const porEnviar = orders.filter(o => ['pago', 'a_configurar'].includes(o.status)).length;

  async function patch(o: Order, v: Partial<Order>, ok?: string) {
    setBusy(o.id); setMsg('');
    const { error } = await supabase.from('orders').update(v).eq('id', o.id);
    setMsg(error ? error.message : ok ?? ''); await load(); setBusy('');
  }
  /** Muda o estado; ao passar de por pagar para pago (ou mais à frente) tira logo o stock. */
  async function setStatus(o: Order, s: string) {
    if (s === 'cancelado') return anular(o);
    const now = new Date().toISOString();
    await patch(o, { status: s, ...(s === 'pago' && !o.paid_at ? { paid_at: now } : {}), ...(s === 'enviado' && !o.shipped_at ? { shipped_at: now } : {}) });
    if (!o.stock_done && !STOCK_OUT.includes(o.status) && STOCK_OUT.includes(s)) await stockOut(o);
  }
  async function anular(o: Order) {
    if (!window.confirm(`Anular ${o.ref} de ${o.name}?${o.stock_done ? ' Os artigos voltam ao stock.' : ''}`)) return;
    setBusy(o.id);
    const r = o.stock_done ? await devolveItems(itemsOf(o), o.ref) : null;
    await patch(o, { status: 'cancelado', stock_done: false }, r ? `Venda anulada. Stock: ${r.log.join(' · ')}` : 'Venda anulada.');
  }
  async function remove(o: Order) {
    if (o.stock_done) { window.alert('Este pedido já saiu do stock. Carrega primeiro em "Anular venda" (devolve o stock e avisa a folha).'); return; }
    if (!window.confirm(`Apagar o pedido ${o.ref} de ${o.name}? Não dá para desfazer.`)) return;
    const { error } = await supabase.from('orders').delete().eq('id', o.id);
    if (error) setMsg(error.message); else await load();
  }

  async function stockOut(o: Order) {
    setBusy(o.id);
    const r = await baixaItems(itemsOf(o), o.ref);
    const feito = r.ok || window.confirm(`${r.log.join('\n')}\n\nHouve avisos. Marcar mesmo assim como baixa feita?`);
    await supabase.from('orders').update({ stock_done: feito }).eq('id', o.id);
    setMsg('📦 Stock: ' + r.log.join(' · ')); await load(); setBusy('');
  }
  const baixaStock = (o: Order) => { if (window.confirm(`Dar baixa do stock dos artigos do pedido ${o.ref}?`)) stockOut(o); };

  function wa(o: Order, kind: 'confirmar' | 'pago' | 'enviado' | 'proposta') {
    const first = o.name === 'Cliente' ? '' : o.name.split(' ')[0];
    const its = itemsOf(o).map(i => `${i.qty && i.qty > 1 ? i.qty + '× ' : ''}${i.name}${i.color ? ' ' + i.color : ''}`).join(', ');
    const link = orderLink(o);
    const pay = [pg.mbway && `MB WAY para ${pg.mbway}`, pg.iban && `transferência para ${pg.iban}${pg.titular ? ' (' + pg.titular + ')' : ''}`].filter(Boolean).join(' ou ');
    const t = (o.dest === 'es' ? waEs(o, pg, eur) : {
      confirmar: o.ship_method === 'cobranca'
        ? `Olá ${first}! Recebemos o teu pedido ${o.ref}: ${its}. Total ${eur(Number(o.total ?? 0))}. Como escolheste envio à cobrança, só os portes (${eur(Number(o.ship_cost ?? 0))}) são pagos já${pay ? ', por ' + pay : ''}; o resto pagas ao receber.${link ? ` Podes ver e confirmar o pedido aqui: ${link}` : ''} Obrigado! Star Tech`
        : `Olá ${first}! Recebemos o teu pedido ${o.ref}: ${its}. Total ${eur(Number(o.total ?? 0))} (portes incluídos). Para confirmar, podes pagar por ${pay || 'MB WAY ou transferência'}, com a referência ${o.ref}.${link ? ` Resumo e dados de pagamento: ${link}` : ''} Obrigado! Star Tech`,
      proposta: `Olá${first ? ' ' + first : ''}! Preparei a tua proposta ${o.ref} na Star Tech: ${its}. Total ${eur(Number(o.total ?? 0))}${o.ship_cost === null ? ' (sem portes)' : ''}. Vê aqui se está tudo bem — podes mudar o que quiseres, pôr a tua morada — e confirma: ${link} Obrigado! Star Tech`,
      pago: `Olá ${first}! Pagamento do pedido ${o.ref} recebido, obrigado! Vamos preparar e testar tudo e avisamos quando seguir.`,
      enviado: `Olá ${first}! O teu pedido ${o.ref} já seguiu${o.ship_method ? ' por ' + shipName(o).toLowerCase() : ''}.${o.tracking ? `\n\nCódigo CTT: ${o.tracking}\n${cttLink(o.tracking)}\nNo site dos CTT, marca "Não sou um robô" e carrega em "Procurar".\n\n` : ' '}Podes acompanhar em ${orderLink(o) || SITE + '/#seguir'}. Boas jogatanas! Star Tech`,
    })[kind];
    openWa(t, o.phone ? intlPhone(o.phone) : '');
  }

  if (loading) return <p className="mt-16 text-center text-slate-400">A carregar…</p>;
  if (!session) return <Login />;
  const f = TABS.find(t => t[0] === tab)![2];
  const s = q.trim().toLowerCase();
  const shown = orders.filter(f).filter(o => !s || [o.ref, o.name, o.phone, o.model_name, o.email ?? '', platMeta(o).user ?? '', platMeta(o).pref ?? ''].some(x => x.toLowerCase().includes(s)));

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-y-2">
        <div><p className="text-xs uppercase tracking-widest text-amber-400">Star Tech</p><h1 className="text-2xl font-bold">Pedidos</h1></div>
        <a className={`btn mr-2 ml-3 self-center ${pin ? '' : 'pointer-events-none opacity-50'}`} href={pin ? lojaLink(pin) : undefined} target="_blank" rel="noreferrer" title={pin ? 'Montar um pedido no site e enviar ao cliente para confirmar' : 'Falta correr a migração 012 no Supabase'}>➕ Nova proposta</a>
        <button className="btn mr-2 self-center" onClick={() => setNova(true)}>➕ Venda Vinted / Wallapop</button>
        <a className="btn-ghost mr-2 self-center" href="/enviar/">📮 Por enviar{porEnviar ? ` · ${porEnviar}` : ''}</a>
        <div className="ml-auto text-right text-xs text-slate-400">Este mês<br /><b className="text-base text-emerald-400">{eur(Math.round(month.total * 100) / 100)}</b> · {month.n} pedido(s)
          {(() => { const r = orders.filter(aReceber); return r.length ? <><br /><button className="underline decoration-dotted" onClick={() => setTab('receber')} title="Vendas Vinted/Wallapop ainda não concluídas: a plataforma só liberta o dinheiro no fim">A receber <b className="text-amber-300">{eur(Math.round(r.reduce((t, o) => t + liquido(o), 0) * 100) / 100)}</b> · {r.length}</button></> : null; })()}</div>
      </header>
      {nova && <NovaVenda onClose={() => setNova(false)} onSaved={async (id: string, m: string) => { setNova(false); await load(); setTab('todos'); setOpen(id); setMsg(m); }} />}
      <input className="input mt-3" placeholder="Pesquisar nome, referência, telemóvel…" value={q} onChange={e => setQ(e.target.value)} />
      <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
        {TABS.map(([id, label]) => (
          <button key={id} onClick={() => setTab(id)} className={`chip whitespace-nowrap ${tab === id ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-200'}`}>{label}{counts[id] ? ` · ${counts[id]}` : ''}</button>))}
      </div>
      {msg && <p className="mt-3 whitespace-pre-line rounded-lg bg-slate-900 p-2 text-sm text-amber-200">{msg}</p>}
      {shown.length === 0 && <p className="mt-8 text-center text-slate-400">Sem pedidos aqui.</p>}
      <ul className="mt-4 space-y-3">
        {shown.map(o => {
          const st = statusOf(o.status); const isOpen = open === o.id; const its = itemsOf(o);
          const when = new Date(o.created_at).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' });
          return (
            <li key={o.id} className={`card ${o.status === 'novo' ? 'border-amber-400/60' : ''}`}>
              <button className="flex w-full items-start justify-between gap-2 text-left" onClick={() => setOpen(isOpen ? null : o.id)}>
                <div className="min-w-0">
                  <p className="font-semibold leading-tight">{o.preorder && <span className="chip mr-1 bg-amber-400 text-slate-950">pré-reserva</span>}{o.name}</p>
                  <p className="text-sm text-slate-300">{its.filter(i => i.kind === 'consola').map(itemShort).join(' + ') || its.map(i => i.name).join(' + ')}</p>
                  <p className="text-xs text-slate-500">{o.ref} · {when} · {canalName(o.source)}{platMeta(o).user && platMeta(o).user !== o.name ? ` · ${platMeta(o).user}` : ''}</p>
                </div>
                <div className="text-right"><span className={`chip ${st.tone}`}>{st.label}</span>{o.total !== null && <p className="mt-1 font-bold text-amber-300">{eur(Number(o.total))}</p>}</div>
              </button>
              {isOpen && (
                <div className="mt-3 space-y-3 border-t border-slate-800 pt-3">
                  {editar === o.id && <NovaVenda edit={o} onClose={() => setEditar('')} onSaved={async (_: string, m: string) => { setEditar(''); await load(); setMsg(m); }} />}
                  <Progresso o={o} />
                  <Recibo o={o} items={its} cat={cat} />
                  <div className="space-y-1 rounded-lg bg-slate-950 p-3 text-sm">
                    <p><b>{o.name}</b>{o.phone ? <> · <a className="underline" href={`tel:${o.phone}`}>{o.phone}</a></> : null}{o.email ? <> · <a className="underline" href={`mailto:${o.email}?subject=${encodeURIComponent('Pedido ' + o.ref + ' · Star Tech')}`}>{o.email}</a></> : null}</p>
                    {isCanal(o.source) ? <p className="text-slate-300">Venda {canalName(o.source)}{platMeta(o).user ? ` · ${platMeta(o).user}` : ''}{platMeta(o).pref ? ` · nº ${platMeta(o).pref}` : ''}<br /><span className="text-xs text-slate-400">Venda {eur(Number(o.total ?? 0))}{platMeta(o).fee ? ` − taxa ${eur(platMeta(o).fee!)}` : ''}{Number(o.ship_cost ?? 0) > 0 ? ` − portes ${eur(Number(o.ship_cost))}` : ''} · ficaste com <b className="text-amber-300">{eur(liquido(o))}</b></span></p> : (o.ship_method ?? o.delivery) === 'maos_faro' ? <p className="text-slate-300">🤝 Entrega em mãos em Faro (combinar dia e local)</p> : o.address && <p className="text-slate-300">📍 {o.address}</p>}
                    {o.profit != null && <p className="text-xs text-slate-400">💰 Lucro <b className={Number(o.profit) >= 0 ? 'text-emerald-400' : 'text-red-400'}>{eur(Number(o.profit))}</b>{Number(o.total) > 0 ? ` · margem ${Math.round(Number(o.profit) / Number(o.total) * 100)}%` : ''}{o.cost != null ? ` · custo dos artigos ${eur(Number(o.cost))}` : ''} <span className="text-slate-600">(da folha)</span></p>}
                    {o.confirmed_at && <p className="text-emerald-300">✓ Confirmado pelo cliente no site a {new Date(o.confirmed_at).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' })}</p>}
                    {!isCanal(o.source) && orderLink(o) && <p className="text-xs text-slate-400">🔗 <a className="underline" href={orderLink(o)} target="_blank" rel="noreferrer">Página do pedido para o cliente</a></p>}
                    {o.notes && <p className="mt-1 rounded-lg bg-slate-900 p-2 text-slate-300">💬 {o.notes}</p>}
                    {(o.ship_method ?? o.delivery) !== 'maos_faro' && <div className="pt-2"><TrackBox o={o} save={(t: string) => patch(o, { tracking: t || null }, 'Código CTT guardado.')} /></div>}
                  </div>
                  {NEXT[o.status] && <button className={`w-full rounded-xl py-3 font-bold ${NEXT[o.status] === 'entregue' ? 'bg-emerald-400 text-emerald-950' : 'bg-amber-400 text-slate-950'}`} disabled={busy === o.id} onClick={() => setStatus(o, (o.ship_method ?? o.delivery) === 'maos_faro' && NEXT[o.status] === 'enviado' ? 'entregue' : NEXT[o.status])}>{NEXT[o.status] === 'entregue' || ((o.ship_method ?? o.delivery) === 'maos_faro' && NEXT[o.status] === 'enviado') ? 'Marcar como Entregue' : `→ ${statusOf(NEXT[o.status]).label}`}</button>}
                  <ShipCopy o={o} />
                  <div className="flex flex-wrap gap-2">
                    {pin && o.public_token && !isCanal(o.source) && <a className="btn-ghost" href={lojaLink(pin, o.public_token)} target="_blank" rel="noreferrer">✏️ Alterar no site</a>}
                    {o.status === 'proposta' && <button className="btn" onClick={() => wa(o, 'proposta')}>WhatsApp · enviar proposta</button>}
                    {o.status === 'proposta' && orderLink(o) && <button className="btn-ghost" onClick={() => { navigator.clipboard.writeText(orderLink(o)).then(() => setMsg('Link da proposta copiado.')); }}>Copiar link</button>}
                  </div>
                  {!isCanal(o.source) && <div className="flex flex-wrap gap-2">
                    <button className="btn" onClick={() => wa(o, 'confirmar')}>WhatsApp · confirmar</button>
                    <button className="btn-ghost" onClick={() => wa(o, 'pago')}>· pago</button>
                    <button className="btn-ghost" onClick={() => wa(o, 'enviado')}>· enviado</button>
                  </div>}
                  <div className="flex flex-wrap items-center gap-2">
                    <select className="input !w-auto" value={o.status} disabled={busy === o.id} onChange={e => setStatus(o, e.target.value)}>
                      {STATUS.map(s2 => <option key={s2.id} value={s2.id}>{s2.label}</option>)}
                    </select>
                  </div>
                  <NotesBox o={o} save={(t: string) => patch(o, { internal_notes: t || null }, 'Nota guardada.')} />
                  <div className="flex flex-wrap items-center gap-2">
                    {o.stock_done ? <span className="chip bg-emerald-900 text-emerald-300">✓ stock atualizado</span>
                      : <button className="btn-ghost" disabled={busy === o.id} onClick={() => baixaStock(o)}>📦 Dar baixa do stock</button>}
                    {o.status !== 'cancelado' && <button className="btn-ghost" onClick={() => setEditar(editar === o.id ? '' : o.id)}>✎ Editar</button>}
                    {o.status !== 'cancelado' && <button className="btn-ghost text-red-300" disabled={busy === o.id} onClick={() => anular(o)}>Anular venda</button>}
                    <button className="ml-auto text-xs text-red-400" onClick={() => remove(o)}>Apagar</button>
                  </div>
                </div>)}
            </li>);
        })}
      </ul>
    </>
  );
}

function TrackBox({ o, save }: { o: Order; save: (t: string) => void }) {
  const [t, setT] = useState(o.tracking ?? '');
  return (
    <div className="flex gap-2">
      <input className="input" placeholder="Código CTT (ex.: LA123456789PT)" value={t} onChange={e => setT(e.target.value.toUpperCase())} />
      <button className="btn-ghost" onClick={() => save(t.replace(/\s+/g, ''))}>Guardar</button>
      {o.tracking && <a className="btn-ghost" href={cttLink(o.tracking)} target="_blank" rel="noreferrer">CTT ↗</a>}
    </div>);
}
function NotesBox({ o, save }: { o: Order; save: (t: string) => void }) {
  const [t, setT] = useState(o.internal_notes ?? '');
  return (
    <details>
      <summary className="cursor-pointer text-sm text-slate-400">Notas internas {o.internal_notes ? '•' : ''}</summary>
      <textarea className="input mt-2" rows={3} value={t} onChange={e => setT(e.target.value)} placeholder="Só tu vês isto." />
      <button className="btn-ghost mt-2" onClick={() => save(t.trim())}>Guardar nota</button>
    </details>);
}
