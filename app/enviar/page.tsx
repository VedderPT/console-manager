'use client';
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useSession } from '@/lib/useSession';
import Login from '../Login';
import { eur } from '@/lib/shop';
import { itemsOf, type Item, type Order } from '@/lib/orders';
import { canalName } from '@/lib/stock';

type Linha = Item & { tipo?: string; cap?: string; sd?: string; v?: string; feito?: string[] };

/** O que há a preparar em cada linha. */
function tarefas(i: Linha): string[] {
  if (i.kind !== 'consola') return ['Na caixa'];
  const sd = i.cap || i.sd;
  return ['Testada', ...(sd ? [`Cartão ${sd === '1000' ? '1TB' : sd + 'GB'} gravado`] : []), ...(i.tipo === 'linux' ? ['Bolsa'] : []), 'Película'];
}

/** Tudo o que está pago e ainda não seguiu, com a lista do que falta em cada pedido. */
export default function PorEnviar() {
  const { session, loading } = useSession();
  const [orders, setOrders] = useState<Order[]>([]);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('orders').select('*').in('status', ['pago', 'a_configurar']).order('paid_at', { ascending: true });
    if (error) setMsg(error.message); else setOrders((data ?? []) as Order[]);
  }, []);
  useEffect(() => { if (session) load(); }, [session, load]);

  async function marcar(o: Order, k: number, t: string) {
    const items = (itemsOf(o) as Linha[]).map((i, n) => n !== k ? i : { ...i, feito: i.feito?.includes(t) ? i.feito.filter(x => x !== t) : [...(i.feito ?? []), t] });
    setOrders(orders.map(x => (x.id === o.id ? { ...x, items } : x)));
    const { error } = await supabase.from('orders').update({ items }).eq('id', o.id);
    if (error) { setMsg(error.message); load(); }
  }
  async function enviar(o: Order) {
    const maos = (o.ship_method ?? o.delivery) === 'maos_faro';
    const tracking = (codes[o.id] ?? o.tracking ?? '').replace(/\s+/g, '').toUpperCase();
    const falta = (itemsOf(o) as Linha[]).some(i => tarefas(i).some(t => !i.feito?.includes(t)));
    if (falta && !window.confirm('Ainda há pontos por marcar. Continuar?')) return;
    const { error } = await supabase.from('orders').update({ status: maos ? 'entregue' : 'enviado', shipped_at: new Date().toISOString(), tracking: tracking || null }).eq('id', o.id);
    setMsg(error ? error.message : `${o.ref} marcado como ${maos ? 'entregue' : 'enviado'}.`); load();
  }

  if (loading) return <p className="mt-16 text-center text-slate-400">A carregar…</p>;
  if (!session) return <Login />;
  return (
    <>
      <a href="/pedidos/" className="text-sm text-slate-400">← Pedidos</a>
      <h1 className="text-2xl font-bold">Por enviar{orders.length ? ` · ${orders.length}` : ''}</h1>
      {msg && <p className="mt-3 rounded-lg bg-slate-900 p-2 text-sm text-amber-200">{msg}</p>}
      {!orders.length && <p className="mt-8 text-center text-slate-400">Nada por enviar.</p>}
      <ul className="mt-4 space-y-3">
        {orders.map(o => {
          const maos = (o.ship_method ?? o.delivery) === 'maos_faro';
          return (
            <li key={o.id} className="card space-y-2">
              <div className="flex justify-between gap-2">
                <div><p className="font-semibold">{o.name}</p><p className="text-xs text-slate-500">{o.ref} · {canalName(o.source)} · {maos ? 'em mãos' : o.ship_method ?? o.delivery}</p></div>
                {o.total !== null && <b className="text-amber-300">{eur(Number(o.total))}</b>}
              </div>
              {o.address && <p className="text-sm text-slate-300">📍 {o.address}</p>}
              {o.notes && <p className="rounded-lg bg-slate-950 p-2 text-sm">💬 {o.notes}</p>}
              {(itemsOf(o) as Linha[]).map((i, k) => (
                <div key={k} className="rounded-xl bg-slate-950 p-3">
                  <p className="text-sm font-semibold">{Number(i.qty ?? 1) > 1 ? `${i.qty}× ` : ''}{i.name}{i.color ? ` · ${i.color}` : ''}{i.v ? ` · ${i.v}` : ''}</p>
                  <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                    {tarefas(i).map(t => <label key={t} className="flex items-center gap-1 text-sm text-slate-300"><input type="checkbox" checked={!!i.feito?.includes(t)} onChange={() => marcar(o, k, t)} /> {t}</label>)}
                  </div>
                </div>))}
              {!maos && <input className="input" placeholder="Código de envio" value={codes[o.id] ?? o.tracking ?? ''} onChange={e => setCodes({ ...codes, [o.id]: e.target.value })} />}
              <button className="btn w-full" onClick={() => enviar(o)}>{maos ? 'Marcar como Entregue' : 'Marcar como Enviado'}</button>
            </li>);
        })}
      </ul>
    </>
  );
}
