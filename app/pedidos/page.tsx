'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useSession } from '@/lib/useSession';
import { intlPhone, waLink, eur } from '@/lib/shop';
import { STATUS, NEXT, SHIP, PAY, DEST, SITE, orderLink, cttLink, statusOf, itemsOf, getPagamento, getLojaPin, lojaLink, matchColor, type Order, type Pagamento } from '@/lib/orders';
import Login from '../Login';
import ShipCopy from './ShipCopy';

const TABS = [
  ['novos', 'Novos', (o: Order) => o.status === 'novo'],
  ['propostas', 'Propostas', (o: Order) => o.status === 'proposta'],
  ['curso', 'Em curso', (o: Order) => ['contactado', 'confirmado', 'pago', 'a_configurar'].includes(o.status)],
  ['enviados', 'Enviados', (o: Order) => ['enviado', 'entregue'].includes(o.status)],
  ['cancelados', 'Cancelados', (o: Order) => o.status === 'cancelado'],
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

  async function patch(o: Order, v: Partial<Order>, ok?: string) {
    setBusy(o.id); setMsg('');
    const { error } = await supabase.from('orders').update(v).eq('id', o.id);
    setMsg(error ? error.message : ok ?? ''); await load(); setBusy('');
  }
  const setStatus = (o: Order, s: string) => patch(o, { status: s, ...(s === 'pago' && !o.paid_at ? { paid_at: new Date().toISOString() } : {}), ...(s === 'enviado' && !o.shipped_at ? { shipped_at: new Date().toISOString() } : {}) });
  async function remove(o: Order) {
    if (!window.confirm(`Apagar o pedido ${o.ref} de ${o.name}? Não dá para desfazer.`)) return;
    const { error } = await supabase.from('orders').delete().eq('id', o.id);
    if (error) setMsg(error.message); else await load();
  }

  /** Tira do stock as consolas (unidade da cor certa) e os acessórios do pedido. */
  async function baixaStock(o: Order) {
    if (!window.confirm(`Dar baixa do stock dos artigos do pedido ${o.ref}?`)) return;
    setBusy(o.id); const res: string[] = [];
    for (const it of itemsOf(o)) {
      const qty = Math.max(1, Number(it.qty ?? 1));
      try {
        if (it.kind === 'consola' && it.site_id) {
          const { data: m } = await supabase.from('models').select('id').eq('site_id', it.site_id).maybeSingle();
          if (!m) { res.push(`⚠ ${it.name}: modelo não ligado ao site`); continue; }
          const { data: cs } = await supabase.from('colors').select('id,name').eq('model_id', m.id);
          const c = matchColor(it.color, cs ?? []);
          if (!c) { res.push(`⚠ ${it.name}: cor "${it.color}" não encontrada`); continue; }
          for (let i = 0; i < qty; i++) { const { error } = await supabase.rpc('sell_unit', { p_color: c.id, p_channel: 'whatsapp', p_version: null }); if (error) throw error; }
          res.push(`✓ ${it.name} ${c.name}`);
        } else if (it.kind === 'acessorio' && it.key) {
          const { error } = await supabase.rpc('accessory_adjust', { p_key: it.key, p_color: it.color ?? '', p_delta: -qty, p_note: `pedido ${o.ref}` });
          if (error) throw error; res.push(`✓ ${it.name}${it.color ? ' ' + it.color : ''}`);
        }
      } catch (e) { res.push(`⚠ ${it.name}: ${(e as Error).message}`); }
    }
    const ok = !res.some(r => r.startsWith('⚠'));
    await supabase.from('orders').update({ stock_done: ok || window.confirm('Houve avisos. Marcar mesmo assim como baixa feita?') }).eq('id', o.id);
    setMsg(res.join(' · ')); await load(); setBusy('');
  }

  function wa(o: Order, kind: 'confirmar' | 'pago' | 'enviado' | 'proposta') {
    const first = o.name === 'Cliente' ? '' : o.name.split(' ')[0];
    const its = itemsOf(o).map(i => `${i.qty && i.qty > 1 ? i.qty + '× ' : ''}${i.name}${i.color ? ' ' + i.color : ''}`).join(', ');
    const link = orderLink(o);
    const pay = [pg.mbway && `MB WAY para ${pg.mbway}`, pg.iban && `transferência para ${pg.iban}${pg.titular ? ' (' + pg.titular + ')' : ''}`].filter(Boolean).join(' ou ');
    const t = {
      confirmar: o.ship_method === 'cobranca'
        ? `Olá ${first}! Recebemos o teu pedido ${o.ref}: ${its}. Total ${eur(Number(o.total ?? 0))}. Como escolheste envio à cobrança, só os portes (${eur(Number(o.ship_cost ?? 0))}) são pagos já${pay ? ', por ' + pay : ''}; o resto pagas ao receber.${link ? ` Podes ver e confirmar o pedido aqui: ${link}` : ''} Obrigado! Star Tech`
        : `Olá ${first}! Recebemos o teu pedido ${o.ref}: ${its}. Total ${eur(Number(o.total ?? 0))} (portes incluídos). Para confirmar, podes pagar por ${pay || 'MB WAY ou transferência'}, com a referência ${o.ref}.${link ? ` Resumo e dados de pagamento: ${link}` : ''} Obrigado! Star Tech`,
      proposta: `Olá${first ? ' ' + first : ''}! Preparei a tua proposta ${o.ref} na Star Tech: ${its}. Total ${eur(Number(o.total ?? 0))}${o.ship_cost === null ? ' (sem portes)' : ''}. Vê aqui se está tudo bem — podes mudar o que quiseres, pôr a tua morada — e confirma: ${link} Obrigado! Star Tech`,
      pago: `Olá ${first}! Pagamento do pedido ${o.ref} recebido, obrigado! Vamos preparar e testar tudo e avisamos quando seguir.`,
      enviado: `Olá ${first}! O teu pedido ${o.ref} já seguiu${o.ship_method ? ' por ' + (SHIP[o.ship_method] ?? o.ship_method).toLowerCase() : ''}.${o.tracking ? ` Código CTT: ${o.tracking} (${cttLink(o.tracking)}).` : ''} Podes acompanhar em ${orderLink(o) || SITE + '/#seguir'}. Boas jogatanas! Star Tech`,
    }[kind];
    window.open(o.phone ? waLink(t, intlPhone(o.phone)) : `https://wa.me/?text=${encodeURIComponent(t)}`, '_blank');
  }

  if (loading) return <p className="mt-16 text-center text-slate-400">A carregar…</p>;
  if (!session) return <Login />;
  const f = TABS.find(t => t[0] === tab)![2];
  const s = q.trim().toLowerCase();
  const shown = orders.filter(f).filter(o => !s || [o.ref, o.name, o.phone, o.model_name, o.email ?? ''].some(x => x.toLowerCase().includes(s)));

  return (
    <>
      <header className="flex items-end justify-between">
        <div><p className="text-xs uppercase tracking-widest text-amber-400">Star Tech</p><h1 className="text-2xl font-bold">Pedidos</h1></div>
        <a className={`btn mr-auto ml-3 self-center ${pin ? '' : 'pointer-events-none opacity-50'}`} href={pin ? lojaLink(pin) : undefined} target="_blank" rel="noreferrer" title={pin ? 'Montar um pedido no site e enviar ao cliente para confirmar' : 'Falta correr a migração 012 no Supabase'}>➕ Nova proposta</a>
        <div className="text-right text-xs text-slate-400">Este mês<br /><b className="text-base text-emerald-400">{eur(Math.round(month.total * 100) / 100)}</b> · {month.n} pedido(s)</div>
      </header>
      <input className="input mt-3" placeholder="Pesquisar nome, referência, telemóvel…" value={q} onChange={e => setQ(e.target.value)} />
      <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
        {TABS.map(([id, label]) => (
          <button key={id} onClick={() => setTab(id)} className={`chip whitespace-nowrap ${tab === id ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-200'}`}>{label}{counts[id] ? ` · ${counts[id]}` : ''}</button>))}
      </div>
      {msg && <p className="mt-3 rounded-lg bg-slate-900 p-2 text-sm text-amber-200">{msg}</p>}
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
                  <p className="truncate text-sm text-slate-300">{its.map(i => i.name).join(' + ')}</p>
                  <p className="text-xs text-slate-500">{o.ref} · {when} · {o.source === 'site' ? 'site' : o.source === 'proposta' ? 'proposta' : 'loja'}</p>
                </div>
                <div className="text-right"><span className={`chip ${st.tone}`}>{st.label}</span>{o.total !== null && <p className="mt-1 font-bold text-amber-300">{eur(Number(o.total))}</p>}</div>
              </button>
              {isOpen && (
                <div className="mt-3 space-y-3 border-t border-slate-800 pt-3">
                  <ul className="space-y-1 text-sm">
                    {its.map((i, k) => <li key={k} className="flex justify-between gap-2"><span>{i.qty && i.qty > 1 ? `${i.qty}× ` : ''}<b>{i.name}</b>{i.color ? ` · ${i.color}` : ''}{i.desc ? <span className="block whitespace-pre-line text-xs text-slate-400">{i.desc.split(/\n(?=Jogos extra:|Jogos à escolha)/)[0]}</span> : null}{i.desc && /\n(Jogos extra:|Jogos à escolha)/.test(i.desc) ? <span className="mt-1 block whitespace-pre-line rounded-md border border-amber-400/40 bg-amber-400/10 px-2 py-1 text-xs text-amber-200">🎮 {i.desc.slice(i.desc.search(/\n(Jogos extra:|Jogos à escolha)/) + 1)}</span> : null}</span><span className="whitespace-nowrap text-slate-300">{eur(Number(i.price) * Number(i.qty ?? 1))}</span></li>)}
                    {o.ship_cost !== null && <li className="flex justify-between text-slate-400"><span>Portes · {SHIP[o.ship_method ?? o.delivery] ?? o.delivery}{o.dest ? ` · ${DEST[o.dest] ?? o.dest}` : ''}{o.weight_g ? ` · ≈${o.weight_g} g` : ''}</span><span>{eur(Number(o.ship_cost))}</span></li>}
                  </ul>
                  <div className="text-sm">
                    <p><b>{o.name}</b> · <a className="underline" href={`tel:${o.phone}`}>{o.phone}</a>{o.email ? <> · <a className="underline" href={`mailto:${o.email}?subject=${encodeURIComponent('Pedido ' + o.ref + ' · Star Tech')}`}>{o.email}</a></> : null}</p>
                    {o.address && <p className="text-slate-300">📍 {o.address}</p>}
                    <p className="text-slate-300">💳 {PAY[o.payment ?? ''] ?? o.payment ?? '—'}{o.paid_at ? ` · pago a ${new Date(o.paid_at).toLocaleDateString('pt-PT')}` : ''}</p>
                    {o.confirmed_at && <p className="text-emerald-300">✓ Confirmado pelo cliente no site a {new Date(o.confirmed_at).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' })}</p>}
                    {orderLink(o) && <p className="text-xs text-slate-400">🔗 <a className="underline" href={orderLink(o)} target="_blank" rel="noreferrer">Página do pedido para o cliente</a></p>}
                    {o.notes && <p className="mt-1 rounded-lg bg-slate-950 p-2 text-slate-300">💬 {o.notes}</p>}
                  </div>
                  <ShipCopy o={o} />
                  <div className="flex flex-wrap gap-2">
                    {pin && o.public_token && <a className="btn-ghost" href={lojaLink(pin, o.public_token)} target="_blank" rel="noreferrer">✏️ Alterar no site</a>}
                    {o.status === 'proposta' && <button className="btn" onClick={() => wa(o, 'proposta')}>WhatsApp · enviar proposta</button>}
                    {o.status === 'proposta' && orderLink(o) && <button className="btn-ghost" onClick={() => { navigator.clipboard.writeText(orderLink(o)).then(() => setMsg('Link da proposta copiado.')); }}>Copiar link</button>}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button className="btn" onClick={() => wa(o, 'confirmar')}>WhatsApp · confirmar</button>
                    <button className="btn-ghost" onClick={() => wa(o, 'pago')}>· pago</button>
                    <button className="btn-ghost" onClick={() => wa(o, 'enviado')}>· enviado</button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select className="input !w-auto" value={o.status} disabled={busy === o.id} onChange={e => setStatus(o, e.target.value)}>
                      {STATUS.map(s2 => <option key={s2.id} value={s2.id}>{s2.label}</option>)}
                    </select>
                    {NEXT[o.status] && <button className="btn" disabled={busy === o.id} onClick={() => setStatus(o, NEXT[o.status])}>→ {statusOf(NEXT[o.status]).label}</button>}
                  </div>
                  <TrackBox o={o} save={(t: string) => patch(o, { tracking: t || null }, 'Código CTT guardado.')} />
                  <NotesBox o={o} save={(t: string) => patch(o, { internal_notes: t || null }, 'Nota guardada.')} />
                  <div className="flex flex-wrap items-center gap-2">
                    {o.stock_done ? <span className="chip bg-emerald-900 text-emerald-300">✓ stock atualizado</span>
                      : <button className="btn-ghost" disabled={busy === o.id} onClick={() => baixaStock(o)}>📦 Dar baixa do stock</button>}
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
      <button className="btn-ghost" onClick={() => save(t.trim())}>Guardar</button>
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
