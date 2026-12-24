'use client';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { eur } from '@/lib/shop';
import type { Item } from '@/lib/orders';
import { CANAIS, baixaItems } from '@/lib/stock';

type M = { id: string; name: string; system: 'linux' | 'android'; site_id: string };
type V = { id: string; model_id: string; label: string };
type C = { id: string; model_id: string; name: string };
type Acc = { key: string; name: string };
type AccStock = { key: string; color: string; qty: number };
type ConsoleLine = { model: string; color: string; ver: string; sd: string; bag: boolean; qty: number };
type AccLine = { key: string; color: string; qty: number };

const SD_LINUX: [string, string][] = [['64', '64GB Kioxia'], ['128', '128GB Kioxia'], ['128p', '128GB PNY Elite'], ['', 'Sem cartão']];
const SD_ANDROID: [string, string][] = [['', 'Sem cartão'], ['128', '128GB Samsung'], ['256', '256GB Samsung'], ['512', '512GB Samsung'], ['1000', '1TB Samsung']];
const EMPTY: ConsoleLine = { model: '', color: '', ver: '', sd: '', bag: false, qty: 1 };
const num = (s: string) => Number(s.replace(/\s|€/g, '').replace(',', '.'));
const hoje = () => new Date().toLocaleDateString('sv-SE');

/** Venda já feita fora do site (Vinted, Wallapop, em mãos…): fica logo paga, sai do stock e passa para a folha. */
export default function NovaVenda({ onClose, onSaved }: { onClose: () => void; onSaved: (id: string, msg: string) => void }) {
  const [models, setModels] = useState<M[]>([]);
  const [vers, setVers] = useState<V[]>([]);
  const [cols, setCols] = useState<C[]>([]);
  const [units, setUnits] = useState<{ color_id: string }[]>([]);
  const [accs, setAccs] = useState<Acc[]>([]);
  const [accStock, setAccStock] = useState<AccStock[]>([]);
  const [f, setF] = useState({ canal: 'vinted', name: '', date: hoje(), total: '', portes: '0', tracking: '', notes: '' });
  const [lines, setLines] = useState<ConsoleLine[]>([{ ...EMPTY }]);
  const [extras, setExtras] = useState<AccLine[]>([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([
      supabase.from('models').select('id,name,system,site_id').not('site_id', 'is', null).order('name'),
      supabase.from('model_versions').select('id,model_id,label').order('sort'),
      supabase.from('colors').select('id,model_id,name').order('name'),
      supabase.from('units').select('color_id').eq('status', 'available'),
      supabase.from('accessories').select('key,name').order('sort'),
      supabase.from('accessory_stock').select('key,color,qty'),
    ]).then(([m, v, c, u, a, s]) => {
      setModels((m.data ?? []) as M[]); setVers((v.data ?? []) as V[]); setCols((c.data ?? []) as C[]);
      setUnits((u.data ?? []) as { color_id: string }[]);
      setAccs(((a.data ?? []) as Acc[]).filter(x => !x.key.startsWith('sd|') && !x.key.endsWith('|bolsa-incluida')));
      setAccStock((s.data ?? []) as AccStock[]);
    });
  }, []);

  const setLine = (i: number, v: Partial<ConsoleLine>) => setLines(lines.map((l, k) => (k === i ? { ...l, ...v } : l)));
  const setExtra = (i: number, v: Partial<AccLine>) => setExtras(extras.map((l, k) => (k === i ? { ...l, ...v } : l)));
  const colorsOf = (key: string) => accStock.filter(s => s.key === key && s.color);

  async function save() {
    setMsg('');
    const total = num(f.total), portes = num(f.portes || '0');
    const used = lines.filter(l => l.model);
    const acc = extras.filter(e => e.key);
    if (!used.length && !acc.length) return setMsg('Junta pelo menos um artigo.');
    if (!(total > 0)) return setMsg('Indica o valor total que recebeste.');
    if (Number.isNaN(portes)) return setMsg('Os portes têm de ser um número.');
    const items: (Item & Record<string, unknown>)[] = [];
    for (const l of used) {
      const m = models.find(x => x.id === l.model)!;
      const color = cols.find(c => c.id === l.color);
      if (!color) return setMsg(`Escolhe a cor de ${m.name}.`);
      const mv = vers.filter(v => v.model_id === m.id);
      const ver = m.system === 'android' ? (mv.length === 1 ? mv[0] : mv.find(v => v.id === l.ver)) : undefined;
      if (m.system === 'android' && mv.length > 1 && !ver) return setMsg(`Escolhe a versão de ${m.name}.`);
      items.push({
        kind: 'consola', site_id: m.site_id, name: m.name, color: color.name, price: 0, qty: l.qty, tipo: m.system,
        ...(m.system === 'linux'
          ? { sdk: l.sd, ...(l.sd ? { cap: l.sd.replace('p', '') } : {}) }
          : { ...(ver && mv.length > 1 ? { v: ver.label } : {}), ...(l.sd ? { sd: l.sd } : {}) }),
      });
      const bag = accs.find(a => a.key === `${m.site_id}|bolsa`);
      if (m.system === 'android' && l.bag && bag) items.push({ kind: 'acessorio', key: bag.key, name: bag.name, color: '', price: 0, qty: l.qty, of: m.site_id });
    }
    for (const e of acc) {
      const a = accs.find(x => x.key === e.key)!;
      if (colorsOf(e.key).length && !e.color) return setMsg(`Escolhe a cor de ${a.name}.`);
      items.push({ kind: 'acessorio', key: a.key, name: a.name, color: e.color, price: 0, qty: e.qty });
    }
    setBusy(true);
    const ref = 'ST-' + crypto.randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();
    const canalLabel = CANAIS.find(c => c[0] === f.canal)![1];
    const nome = f.name.trim() || `Cliente ${canalLabel}`;
    // meio-dia: a data não muda de dia com o fuso
    const when = f.date === hoje() ? new Date().toISOString() : new Date(`${f.date}T12:00:00`).toISOString();
    const delivery = f.canal === 'maos' ? 'maos_faro' : 'registado';
    const n = items.filter(i => i.kind === 'consola').reduce((t, i) => t + Number(i.qty ?? 1), 0);
    const { data, error } = await supabase.from('orders').insert({
      ref, name: nome, phone: '', model_name: items[0].name + (n > 1 ? ` +${n - 1}` : ''), items,
      total, subtotal: total, ship_cost: portes, ship_method: delivery, delivery, notes: f.notes.trim() || null,
      tracking: f.tracking.replace(/\s+/g, '').toUpperCase() || null, preorder: false, consent_at: when, created_at: when,
      paid_at: when, status: 'pago', source: f.canal, dest: 'cont',
    }).select('id').single();
    if (error) { setBusy(false); return setMsg(error.message); }
    const r = await baixaItems(items, ref);
    await supabase.from('orders').update({ stock_done: r.ok }).eq('id', data.id);
    setBusy(false);
    onSaved(data.id, (r.ok ? '✓ Venda registada. Stock: ' : '⚠ Venda registada, mas confirma o stock: ') + r.log.join(' · '));
  }

  const select = 'input';
  return (
    <div className="card mt-3 space-y-3 border-amber-400/60">
      <div className="flex items-center justify-between"><h2 className="text-lg font-bold">Registar venda</h2><button className="text-sm text-slate-400" onClick={onClose}>Fechar</button></div>
      <div className="flex flex-wrap gap-2">
        {CANAIS.map(([id, label]) => <button key={id} onClick={() => setF({ ...f, canal: id })} className={`chip ${f.canal === id ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-200'}`}>{label}</button>)}
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <input className="input" placeholder="Nome ou utilizador (opcional)" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} />
        <input className="input" type="date" value={f.date} max={hoje()} onChange={e => setF({ ...f, date: e.target.value })} />
      </div>

      {lines.map((l, i) => {
        const m = models.find(x => x.id === l.model);
        const mv = vers.filter(v => v.model_id === l.model);
        const bag = m && accs.some(a => a.key === `${m.site_id}|bolsa`);
        return (
          <div key={i} className="space-y-2 rounded-xl bg-slate-950 p-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold">Consola {lines.length > 1 ? i + 1 : ''}</p>
              <span className="flex gap-3 text-xs">
                {m && <button className="text-amber-400" onClick={() => setLines([...lines.slice(0, i + 1), { ...l }, ...lines.slice(i + 1)])}>Duplicar</button>}
                {lines.length > 1 && <button className="text-red-400" onClick={() => setLines(lines.filter((_, k) => k !== i))}>Remover</button>}
              </span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <select className={select} aria-label="Consola" value={l.model} onChange={e => { const x = models.find(q => q.id === e.target.value); setLine(i, { model: e.target.value, color: '', ver: '', sd: x?.system === 'linux' ? '128' : '', bag: false }); }}>
                <option value="">Escolher consola…</option>
                {models.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
              {m && <select className={select} aria-label="Cor" value={l.color} onChange={e => setLine(i, { color: e.target.value })}>
                <option value="">Cor…</option>
                {cols.filter(c => c.model_id === m.id).map(c => <option key={c.id} value={c.id}>{c.name} ({units.filter(u => u.color_id === c.id).length} em stock)</option>)}
              </select>}
              {m?.system === 'android' && mv.length > 1 && <select className={select} aria-label="Versão" value={l.ver} onChange={e => setLine(i, { ver: e.target.value })}>
                <option value="">Versão…</option>
                {mv.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}
              </select>}
              {m && <select className={select} aria-label="Cartão microSD" value={l.sd} onChange={e => setLine(i, { sd: e.target.value })}>
                {(m.system === 'linux' ? SD_LINUX : SD_ANDROID).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>}
              {m && <label className="flex items-center gap-2 text-sm text-slate-400">Qtd.
                <input className="input" type="number" min={1} max={50} value={l.qty} onChange={e => setLine(i, { qty: Math.max(1, Math.round(Number(e.target.value)) || 1) })} /></label>}
              {m && (m.system === 'linux'
                ? <p className="self-center text-xs text-slate-500">Bolsa incluída.</p>
                : bag && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={l.bag} onChange={e => setLine(i, { bag: e.target.checked })} /> Com bolsa</label>)}
            </div>
          </div>);
      })}
      <div className="flex flex-wrap gap-2">
        <button className="btn-ghost" onClick={() => setLines([...lines, { ...EMPTY }])}>+ Outra consola</button>
        <button className="btn-ghost" onClick={() => setExtras([...extras, { key: '', color: '', qty: 1 }])}>+ Acessório</button>
      </div>

      {extras.map((e, i) => (
        <div key={i} className="grid gap-2 rounded-xl bg-slate-950 p-3 sm:grid-cols-[1fr_auto_6rem_auto]">
          <select className={select} aria-label="Acessório" value={e.key} onChange={ev => setExtra(i, { key: ev.target.value, color: '' })}>
            <option value="">Escolher acessório…</option>
            {accs.map(a => <option key={a.key} value={a.key}>{a.name}</option>)}
          </select>
          {colorsOf(e.key).length ? <select className={select} aria-label="Cor do acessório" value={e.color} onChange={ev => setExtra(i, { color: ev.target.value })}>
            <option value="">Cor…</option>
            {colorsOf(e.key).map(s => <option key={s.color} value={s.color}>{s.color} ({s.qty})</option>)}
          </select> : <span />}
          <input className="input" type="number" min={1} aria-label="Quantidade" value={e.qty} onChange={ev => setExtra(i, { qty: Math.max(1, Math.round(Number(ev.target.value)) || 1) })} />
          <button className="text-xs text-red-400" onClick={() => setExtras(extras.filter((_, k) => k !== i))}>Remover</button>
        </div>))}

      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-sm text-slate-400">Total recebido (€)<input className="input" inputMode="decimal" value={f.total} onChange={e => setF({ ...f, total: e.target.value })} /></label>
        <label className="text-sm text-slate-400">Portes que pagaste (€)<input className="input" inputMode="decimal" value={f.portes} onChange={e => setF({ ...f, portes: e.target.value })} /></label>
        <input className="input" placeholder="Código de envio (opcional)" value={f.tracking} onChange={e => setF({ ...f, tracking: e.target.value })} />
        <input className="input" placeholder="Notas (opcional)" value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} />
      </div>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-slate-400">{num(f.total) > 0 ? <>Recebido <b className="text-amber-300">{eur(num(f.total))}</b></> : 'Fica logo como paga e sai do stock.'}</p>
        <button className="btn" disabled={busy} onClick={save}>{busy ? 'A registar…' : 'Registar venda'}</button>
      </div>
      {msg && <p className="text-sm text-amber-200">{msg}</p>}
    </div>);
}
