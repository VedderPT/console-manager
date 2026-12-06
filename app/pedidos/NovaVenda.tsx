'use client';
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { eur } from '@/lib/shop';
import type { Item } from '@/lib/orders';

type M = { id: string; name: string; system: 'linux' | 'android'; site_id: string | null; bag_price: number | null };
type V = { id: string; model_id: string; label: string; price: number; sort: number };
type C = { id: string; model_id: string; name: string };
type U = { color_id: string; version_id: string | null };
type Opt = { code: string; price: number; microsd: string | null; kind: string | null; games: string | null };
type Acc = { key: string; name: string; price: number | null; active: boolean };
type AccStock = { key: string; color: string; qty: number };

const SHIPS: [string, string, number][] = [['maos_faro', 'Em mãos (Faro)', 0], ['registado', 'Correio registado', 5.5], ['expresso', 'Correio expresso', 7.5], ['cobranca', 'À cobrança', 10.9]];
const PAYS: [string, string][] = [['maos', 'Dinheiro em mãos'], ['mbway', 'MB WAY'], ['transferencia', 'Transferência'], ['cobranca', 'À cobrança']];
const sdOf = (o?: Opt) => { const t = o?.microsd ?? ''; return /1\s?TB/i.test(t) ? '1000' : (t.match(/\d+/)?.[0] ?? ''); };

/** Venda feita fora do site (em mãos, WhatsApp…): cria o pedido na app; o stock sai ao passar a Pago/Concluir. */
export default function NovaVenda({ onClose, onSaved }: { onClose: () => void; onSaved: (id: string) => void }) {
  const [models, setModels] = useState<M[]>([]);
  const [vers, setVers] = useState<V[]>([]);
  const [cols, setCols] = useState<C[]>([]);
  const [units, setUnits] = useState<U[]>([]);
  const [opts, setOpts] = useState<Opt[]>([]);
  const [accs, setAccs] = useState<Acc[]>([]);
  const [accStock, setAccStock] = useState<AccStock[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [f, setF] = useState({ name: '', phone: '', email: '', ship: 'maos_faro', pay: 'maos', address: '', notes: '', shipCost: '0', desconto: '0' });
  const [pick, setPick] = useState({ model: '', ver: '', color: '', opt: '0' });
  const [pickAcc, setPickAcc] = useState({ key: '', color: '' });
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([
      supabase.from('models').select('id,name,system,site_id,bag_price').eq('active', true).not('site_id', 'is', null).order('system').order('name'),
      supabase.from('model_versions').select('*').order('sort'),
      supabase.from('colors').select('id,model_id,name').order('name'),
      supabase.from('units').select('color_id,version_id').eq('status', 'available'),
      supabase.from('android_options').select('*').order('sort'),
      supabase.from('accessories').select('key,name,price,active').order('sort'),
      supabase.from('accessory_stock').select('key,color,qty'),
    ]).then(([m, v, c, u, o, a, s]) => {
      setModels((m.data ?? []) as M[]); setVers((v.data ?? []) as V[]); setCols((c.data ?? []) as C[]); setUnits((u.data ?? []) as U[]);
      setOpts((o.data ?? []) as Opt[]); setAccs(((a.data ?? []) as Acc[]).filter(x => x.price !== null)); setAccStock((s.data ?? []) as AccStock[]);
    });
  }, []);

  const model = models.find(m => m.id === pick.model);
  const mVers = vers.filter(v => v.model_id === pick.model);
  const mCols = cols.filter(c => c.model_id === pick.model);
  const nAvail = (colorId: string) => units.filter(u => u.color_id === colorId).length;
  const ver = mVers.find(v => v.id === pick.ver) ?? mVers[0];
  const opt = opts.find(o => o.code === pick.opt);
  const optPrice = pick.opt === 'X' ? 30 : opt ? Number(opt.price) : 0;
  const accColors = accStock.filter(s => s.key === pickAcc.key);

  function addConsole() {
    if (!model || !ver) { setMsg('Escolhe a consola e a versão.'); return; }
    const color = mCols.find(c => c.id === pick.color);
    if (!color) { setMsg('Escolhe a cor.'); return; }
    const cap = model.system === 'linux' ? ver.label.replace(/\D/g, '') : undefined;
    const optTxt = model.system === 'android' && pick.opt !== '0'
      ? (pick.opt === 'X' ? 'Opção X · só configuração' : `Opção ${pick.opt} · ${opt?.kind ?? ''} microSD ${opt?.microsd ?? ''} · ${opt?.games ?? ''}`) : '';
    const it: Item = {
      kind: 'consola', site_id: model.site_id!, name: model.name, color: color.name, qty: 1, tipo: model.system,
      price: Number(ver.price) + (model.system === 'android' ? optPrice : 0),
      desc: [model.system === 'linux' ? `${ver.label} · microSD Kioxia incluído` : ver.label, optTxt].filter(Boolean).join(' · '),
      ...(cap ? { cap } : { v: ver.label }),
      ...(model.system === 'android' && pick.opt !== '0' ? { opt: pick.opt, ...(pick.opt !== 'X' && sdOf(opt) ? { sd: sdOf(opt) } : {}) } : {}),
    };
    setItems([...items, it]); setPick({ model: '', ver: '', color: '', opt: '0' }); setMsg('');
  }
  function addAcc() {
    const a = accs.find(x => x.key === pickAcc.key); if (!a) return;
    setItems([...items, { kind: 'acessorio', key: a.key, name: a.name, color: pickAcc.color, price: Number(a.price), qty: 1 }]);
    setPickAcc({ key: '', color: '' });
  }
  const sub = useMemo(() => items.reduce((t, i) => t + Number(i.price) * Number(i.qty ?? 1), 0), [items]);
  const ship = Number(f.shipCost.replace(',', '.')) || 0;
  const desc = Number(f.desconto.replace(',', '.')) || 0;
  const total = Math.max(0, Math.round((sub + ship - desc) * 100) / 100);

  async function save() {
    setMsg('');
    if (f.name.trim().length < 2) return setMsg('Indica o nome do cliente.');
    if (!items.length) return setMsg('Junta pelo menos um artigo.');
    if (f.ship !== 'maos_faro' && f.address.trim().length < 8) return setMsg('Indica a morada para o envio.');
    setBusy(true);
    const ref = 'ST-' + crypto.randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();
    const first = items[0].name + (items.length > 1 ? ` +${items.length - 1}` : '');
    const notes = [f.notes.trim(), desc ? `Desconto: ${eur(desc)}` : ''].filter(Boolean).join(' · ') || null;
    const { data, error } = await supabase.from('orders').insert({
      ref, name: f.name.trim(), phone: f.phone.replace(/[^0-9+]/g, '') || '-', email: f.email.trim() || null,
      model_name: first, items, subtotal: sub, ship_cost: ship, total, ship_method: f.ship, delivery: f.ship,
      payment: f.pay, address: f.address.trim() || null, notes, preorder: false, consent_at: new Date().toISOString(),
      source: 'app', status: 'novo', dest: 'cont',
    }).select('id').single();
    setBusy(false);
    if (error) return setMsg(error.message);
    onSaved(data.id);
  }

  return (
    <div className="card mt-3 space-y-3 border-amber-400/60">
      <div className="flex items-center justify-between"><h2 className="text-lg font-bold">Nova venda</h2><button className="text-sm text-slate-400" onClick={onClose}>Fechar</button></div>
      <div className="grid gap-2 sm:grid-cols-2">
        <input className="input" placeholder="Nome do cliente" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} />
        <input className="input" placeholder="Telemóvel (para enviar o link)" inputMode="tel" value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} />
      </div>

      <div className="rounded-xl bg-slate-950 p-3">
        <p className="mb-2 text-sm font-semibold">Consola</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <select className="input" value={pick.model} onChange={e => setPick({ model: e.target.value, ver: '', color: '', opt: '0' })}>
            <option value="">Escolher consola…</option>
            {models.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          {model && <select className="input" value={ver?.id ?? ''} onChange={e => setPick({ ...pick, ver: e.target.value })}>
            {mVers.map(v => <option key={v.id} value={v.id}>{v.label} · {eur(Number(v.price))}</option>)}
          </select>}
          {model && <select className="input" value={pick.color} onChange={e => setPick({ ...pick, color: e.target.value })}>
            <option value="">Cor…</option>
            {mCols.map(c => <option key={c.id} value={c.id}>{c.name} ({nAvail(c.id)} em stock)</option>)}
          </select>}
          {model?.system === 'android' && <select className="input" value={pick.opt} onChange={e => setPick({ ...pick, opt: e.target.value })}>
            <option value="0">Só a consola</option>
            <option value="X">X · só configuração (+30 €)</option>
            {opts.map(o => <option key={o.code} value={o.code}>{o.code} · {o.kind} {o.microsd} (+{eur(Number(o.price))})</option>)}
          </select>}
        </div>
        {model && <button className="btn-ghost mt-2" onClick={addConsole}>+ Juntar consola</button>}
      </div>

      <div className="rounded-xl bg-slate-950 p-3">
        <p className="mb-2 text-sm font-semibold">Acessório (opcional)</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <select className="input" value={pickAcc.key} onChange={e => setPickAcc({ key: e.target.value, color: '' })}>
            <option value="">Escolher acessório…</option>
            {accs.map(a => <option key={a.key} value={a.key}>{a.name} · {eur(Number(a.price))}</option>)}
          </select>
          {accColors.some(s => s.color) && <select className="input" value={pickAcc.color} onChange={e => setPickAcc({ ...pickAcc, color: e.target.value })}>
            <option value="">Cor…</option>
            {accColors.map(s => <option key={s.color} value={s.color}>{s.color} ({s.qty})</option>)}
          </select>}
        </div>
        {pickAcc.key && <button className="btn-ghost mt-2" onClick={addAcc}>+ Juntar acessório</button>}
      </div>

      {items.length > 0 && <ul className="space-y-1 text-sm">
        {items.map((i, k) => <li key={k} className="flex justify-between gap-2"><span><b>{i.name}</b>{i.color ? ` · ${i.color}` : ''}{i.desc ? <span className="block text-xs text-slate-400">{i.desc}</span> : null}</span>
          <span className="whitespace-nowrap">{eur(Number(i.price))} <button className="ml-2 text-red-400" onClick={() => setItems(items.filter((_, j) => j !== k))}>✕</button></span></li>)}
        <p className="text-xs text-slate-500">Nas Linux, a bolsa e o microSD Kioxia saem do stock com a consola; nas Android, o microSD Samsung da opção escolhida.</p>
      </ul>}

      <div className="grid gap-2 sm:grid-cols-2">
        <select className="input" value={f.ship} onChange={e => { const s = SHIPS.find(x => x[0] === e.target.value)!; setF({ ...f, ship: s[0], shipCost: String(s[2]).replace('.', ','), pay: s[0] === 'cobranca' ? 'cobranca' : f.pay }); }}>
          {SHIPS.map(([id, l]) => <option key={id} value={id}>{l}</option>)}
        </select>
        <select className="input" value={f.pay} onChange={e => setF({ ...f, pay: e.target.value })}>
          {PAYS.map(([id, l]) => <option key={id} value={id}>{l}</option>)}
        </select>
        {f.ship !== 'maos_faro' && <input className="input sm:col-span-2" placeholder="Morada, código postal e localidade" value={f.address} onChange={e => setF({ ...f, address: e.target.value })} />}
        <label className="text-sm text-slate-400">Portes (€)<input className="input" inputMode="decimal" value={f.shipCost} onChange={e => setF({ ...f, shipCost: e.target.value })} /></label>
        <label className="text-sm text-slate-400">Desconto (€)<input className="input" inputMode="decimal" value={f.desconto} onChange={e => setF({ ...f, desconto: e.target.value })} /></label>
        <textarea className="input sm:col-span-2" rows={2} placeholder="Notas (jogos pedidos, combinado…)" value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} />
      </div>
      <div className="flex items-center justify-between">
        <p className="text-lg">Total <b className="text-amber-300">{eur(total)}</b></p>
        <button className="btn" disabled={busy} onClick={save}>Criar pedido</button>
      </div>
      {msg && <p className="text-sm text-amber-200">{msg}</p>}
      <p className="text-xs text-slate-500">Depois de criado: «WhatsApp · confirmar» envia ao cliente o link para confirmar e pagar. Em mãos e já pago: «Concluir» — o stock sai logo da app e do site.</p>
    </div>);
}
