'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useSession } from '@/lib/useSession';
import { eur } from '@/lib/shop';
import { colorHex } from '@/lib/colors';
import Login from '../Login';

type Acc = { key: string; console_site_id: string | null; name: string; price: number | null; weight_g: number | null; active: boolean; sort: number };
type Stock = { id: string; key: string; color: string; qty: number };

export default function Acessorios() {
  const { session, loading } = useSession();
  const [acc, setAcc] = useState<Acc[]>([]);
  const [stock, setStock] = useState<Stock[]>([]);
  const [q, setQ] = useState('');
  const [f, setF] = useState<'todos' | 'venda' | 'bolsas' | 'microsd' | 'zero'>('venda');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    const [a, s] = await Promise.all([
      supabase.from('accessories').select('*').order('sort'),
      supabase.from('accessory_stock').select('*').order('color'),
    ]);
    if (a.error) { setMsg(a.error.message.includes('accessories') ? 'Falta aplicar a migração 007 no Supabase.' : a.error.message); return; }
    setAcc(a.data as Acc[]); setStock((s.data ?? []) as Stock[]);
  }, []);
  useEffect(() => { if (session) load(); }, [session, load]);

  const byKey = useMemo(() => { const m = new Map<string, Stock[]>(); stock.forEach(s => m.set(s.key, [...(m.get(s.key) ?? []), s])); return m; }, [stock]);
  const total = (k: string) => (byKey.get(k) ?? []).reduce((t, s) => t + s.qty, 0);

  async function adjust(k: string, color: string, d: number) {
    setBusy(k + color); setMsg('');
    const { error } = await supabase.rpc('accessory_adjust', { p_key: k, p_color: color, p_delta: d, p_note: d > 0 ? 'entrada' : 'saída manual' });
    if (error) setMsg(error.message); await load(); setBusy('');
  }
  async function addColor(k: string) {
    const c = window.prompt('Nome da cor nova (igual ao site, ex.: Preto):'); if (!c?.trim()) return;
    await adjust(k, c.trim(), 0);
  }
  async function toggle(a: Acc) { await supabase.from('accessories').update({ active: !a.active }).eq('key', a.key); load(); }
  async function setPrice(a: Acc) {
    const v = window.prompt(`Preço de «${a.name}» (€). Vazio = incluída na consola:`, a.price != null ? String(a.price) : ''); if (v === null) return;
    const n = v.trim() ? Number(v.replace(',', '.')) : null;
    if (n !== null && (!Number.isFinite(n) || n < 0)) { setMsg('Preço inválido.'); return; }
    const { error } = await supabase.from('accessories').update({ price: n }).eq('key', a.key);
    setMsg(error ? error.message : 'Preço guardado — o site mostra-o já.'); load();
  }

  if (loading) return <p className="mt-16 text-center text-slate-400">A carregar…</p>;
  if (!session) return <Login />;
  const s = q.toLowerCase();
  const shown = acc.filter(a => a.name.toLowerCase().includes(s)).filter(a =>
    f === 'todos' ? true : f === 'bolsas' ? a.key.includes('bolsa') : f === 'microsd' ? a.key.startsWith('microsd|') : f === 'zero' ? total(a.key) === 0 : !a.key.endsWith('|bolsa-incluida') && !a.key.startsWith('microsd|'));
  const units = acc.filter(a => !a.key.endsWith('|bolsa-incluida') && !a.key.startsWith('microsd|')).reduce((t, a) => t + total(a.key), 0);
  const value = acc.reduce((t, a) => t + (a.price ? Number(a.price) * total(a.key) : 0), 0);

  return (
    <>
      <header>
        <p className="text-xs uppercase tracking-widest text-amber-400">Star Tech</p>
        <h1 className="text-2xl font-bold">Acessórios</h1>
        <p className="text-sm text-slate-400">{units} unidades à venda · {eur(value)} em stock · o site só mostra se há ou não há (nunca quantidades)</p>
        <p className="text-xs text-slate-500">Stock e preços editam-se aqui; o site atualiza logo. Os microSD não aparecem no site: saem do stock com cada consola vendida.</p>
      </header>
      <input className="input mt-3" placeholder="Pesquisar…" value={q} onChange={e => setQ(e.target.value)} />
      <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
        {([['venda', 'À venda'], ['bolsas', 'Bolsas'], ['microsd', 'MicroSD'], ['zero', 'Esgotados'], ['todos', 'Todos']] as const).map(([id, l]) => (
          <button key={id} onClick={() => setF(id)} className={`chip whitespace-nowrap ${f === id ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-200'}`}>{l}</button>))}
      </div>
      {msg && <p className="mt-3 text-sm text-amber-200">{msg}</p>}
      <ul className="mt-4 space-y-2">
        {shown.map(a => {
          const rows = byKey.get(a.key) ?? []; const n = total(a.key);
          return (
            <li key={a.key} className={`card ${a.active ? '' : 'opacity-50'}`}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold leading-tight">{a.name}</p>
                  <p className="text-xs text-slate-400">{a.price !== null ? eur(Number(a.price)) : 'incluída na consola'}{a.weight_g ? ` · ${a.weight_g} g na caixa` : ''}</p>
                </div>
                <span className={`chip ${n > 0 ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-400'}`}>{n}</span>
              </div>
              <div className="mt-2 space-y-1.5">
                {rows.map(r => (
                  <div key={r.id} className="flex items-center gap-2 text-sm">
                    {r.color ? <span className="inline-block h-3.5 w-3.5 rounded-full ring-1 ring-slate-500" style={{ background: colorHex(r.color) }} /> : null}
                    <span className="flex-1">{r.color || 'Sem cor'}</span>
                    <button className="btn-ghost !px-3 !py-1" disabled={busy === a.key + r.color || r.qty === 0} onClick={() => adjust(a.key, r.color, -1)}>−</button>
                    <b className="w-6 text-center">{r.qty}</b>
                    <button className="btn-ghost !px-3 !py-1" disabled={busy === a.key + r.color} onClick={() => adjust(a.key, r.color, 1)}>+</button>
                  </div>))}
              </div>
              <div className="mt-2 flex gap-3 text-xs">
                <button className="text-amber-300" onClick={() => addColor(a.key)}>+ cor</button>
                <button className="text-amber-300" onClick={() => setPrice(a)}>€ preço</button>
                {!a.key.startsWith('microsd|') && <button className="text-slate-400" onClick={() => toggle(a)}>{a.active ? 'Esconder do site' : 'Mostrar no site'}</button>}
              </div>
            </li>);
        })}
      </ul>
    </>
  );
}
