'use client';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useSession } from '@/lib/useSession';
import { getPagamento, type Pagamento } from '@/lib/orders';
import Login from '../Login';

export default function Definicoes() {
  const { session, loading } = useSession();
  const [pg, setPg] = useState<Pagamento>({ mbway: '', iban: '', titular: 'Star Tech' });
  const [topic, setTopic] = useState('');
  const [msg, setMsg] = useState('');
  const [sync, setSync] = useState('');
  const [opts, setOpts] = useState<{ code: string; price: number; microsd: string | null; kind: string | null }[]>([]);
  const [op, setOp] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!session) return;
    getPagamento().then(setPg);
    supabase.from('settings').select('value').eq('key', 'ultima_sync').maybeSingle().then(r => setSync((r.data?.value as string) ?? ''));
    supabase.from('android_options').select('code,price,microsd,kind').order('sort').then(r => { setOpts(r.data ?? []); setOp(Object.fromEntries((r.data ?? []).map(o => [o.code, String(o.price)]))); });
    supabase.from('settings').select('value').eq('key', 'ntfy_topic').maybeSingle().then(r => setTopic((r.data?.value as string) ?? ''));
  }, [session]);

  async function save() {
    const a = await supabase.from('settings').upsert({ key: 'pagamento', value: pg, updated_at: new Date().toISOString() });
    const b = topic.trim() ? await supabase.from('settings').upsert({ key: 'ntfy_topic', value: topic.trim(), updated_at: new Date().toISOString() }) : { error: null };
    let c = '';
    for (const o of opts) { const n = Number(String(op[o.code] ?? '').replace(',', '.')); if (Number.isFinite(n) && n > 0 && n !== Number(o.price)) { const r = await supabase.from('android_options').update({ price: n }).eq('code', o.code); if (r.error) c = r.error.message; } }
    setMsg(a.error?.message || b.error?.message || c || 'Guardado.');
  }
  async function test() {
    if (!topic.trim()) return;
    const r = await fetch(`https://ntfy.sh/${encodeURIComponent(topic.trim())}`, { method: 'POST', body: 'Teste da Star Tech: as notificações de pedidos estão a funcionar ✅', headers: { Title: 'Star Tech', Tags: 'white_check_mark' } });
    setMsg(r.ok ? 'Notificação de teste enviada — vê o telemóvel.' : 'Falhou o envio da notificação.');
  }

  if (loading) return <p className="mt-16 text-center text-slate-400">A carregar…</p>;
  if (!session) return <Login />;
  return (
    <>
      <header><p className="text-xs uppercase tracking-widest text-amber-400">Star Tech</p><h1 className="text-2xl font-bold">Definições</h1>
        <p className="text-xs text-slate-500">Preços: editados na app (consolas: em cada modelo; acessórios: em Acessórios; opções Android: aqui). O site lê-os em direto. Última passagem da tarefa noturna: {sync ? new Date(sync).toLocaleString('pt-PT') : 'ainda não'}</p></header>
      <div className="card mt-4 space-y-2">
        <h2 className="font-semibold">Opções Android (configuração + microSD)</h2>
        {opts.map(o => <label key={o.code} className="flex items-center gap-2 text-sm"><span className="w-40 text-slate-300">{o.code} · {o.kind ?? ''} {o.microsd ?? ''}</span>
          <input className="input" inputMode="decimal" value={op[o.code] ?? ''} onChange={e => setOp({ ...op, [o.code]: e.target.value })} /><span>€</span></label>)}
      </div>
      <div className="card mt-4 space-y-2">
        <h2 className="font-semibold">Pagamento</h2>
        <p className="text-xs text-slate-400">Aparece ao cliente logo depois de fazer o pedido no site, e nas mensagens de WhatsApp.</p>
        <label className="text-sm text-slate-400">Número MB WAY</label>
        <input className="input" inputMode="tel" value={pg.mbway} onChange={e => setPg({ ...pg, mbway: e.target.value })} />
        <label className="text-sm text-slate-400">IBAN</label>
        <input className="input" value={pg.iban} onChange={e => setPg({ ...pg, iban: e.target.value.toUpperCase() })} placeholder="PT50 ..." />
        <label className="text-sm text-slate-400">Titular da conta</label>
        <input className="input" value={pg.titular} onChange={e => setPg({ ...pg, titular: e.target.value })} />
      </div>
      <div className="card mt-4 space-y-2">
        <h2 className="font-semibold">Notificações no telemóvel</h2>
        <p className="text-xs text-slate-400">Instala a app <b>ntfy</b> (Android/iPhone), subscreve este tópico e recebes um aviso a cada pedido novo.</p>
        <input className="input" value={topic} onChange={e => setTopic(e.target.value)} placeholder="tópico secreto, ex.: startech-pedidos-x7k2" />
        <button className="btn-ghost" onClick={test}>Enviar notificação de teste</button>
      </div>
      <button className="btn mt-4 w-full" onClick={save}>Guardar</button>
      {msg && <p className="mt-3 text-sm text-amber-200">{msg}</p>}
    </>
  );
}
