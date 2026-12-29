'use client';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { eur } from '@/lib/shop';
import { itemsOf, matchColor, type Item, type Order } from '@/lib/orders';
import { CANAIS, anunciosPorOcultar, baixaItems, devolveItems, isCanal, platExtras, platMeta } from '@/lib/stock';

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
export default function NovaVenda({ onClose, onSaved, edit }: { onClose: () => void; onSaved: (id: string, msg: string) => void; edit?: Order }) {
  const doSite = !!edit && !isCanal(edit.source);
  const [ready, setReady] = useState(!edit);
  const [models, setModels] = useState<M[]>([]);
  const [vers, setVers] = useState<V[]>([]);
  const [cols, setCols] = useState<C[]>([]);
  const [units, setUnits] = useState<{ color_id: string }[]>([]);
  const [accs, setAccs] = useState<Acc[]>([]);
  const [accStock, setAccStock] = useState<AccStock[]>([]);
  const [f, setF] = useState({ canal: 'vinted', name: '', user: '', pref: '', fee: '0', estado: 'pago', date: hoje(), total: '', portes: '0', tracking: '', notes: '' });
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
      if (edit) preencher((m.data ?? []) as M[], (v.data ?? []) as V[], (c.data ?? []) as C[]);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Editar: põe no formulário o que a venda já tem. */
  function preencher(ms: M[], vs: V[], cs: C[]) {
    const items = itemsOf(edit!) as (Item & Record<string, string>)[];
    const usadas = new Set<Item>();
    setLines(items.filter(i => i.kind === 'consola').map(i => {
      const m = ms.find(x => x.site_id === i.site_id);
      const color = m && matchColor(i.color, cs.filter(c => c.model_id === m.id));
      const bag = items.find(a => a.kind === 'acessorio' && a.key === `${i.site_id}|bolsa` && !usadas.has(a));
      if (bag) usadas.add(bag);
      return {
        model: m?.id ?? '', color: color?.id ?? '', qty: Number(i.qty ?? 1), bag: !!bag,
        ver: vs.find(v => v.model_id === m?.id && v.label.toLowerCase() === String(i.v ?? '').toLowerCase())?.id ?? '',
        sd: m?.system === 'linux' ? String(i.sdk ?? i.cap ?? '') : String(i.sd ?? ''),
      };
    }));
    setExtras(items.filter(i => i.kind === 'acessorio' && i.key && !usadas.has(i)).map(i => ({ key: i.key!, color: i.color ?? '', qty: Number(i.qty ?? 1) })));
    const virgula = (n: number | null) => String(n ?? 0).replace('.', ',');
    const pm = platMeta(edit!);
    setF({ canal: edit!.source, name: doSite ? edit!.name : (edit!.name === pm.user || edit!.name.startsWith('Cliente ') ? '' : edit!.name), user: pm.user ?? '', pref: pm.pref ?? '', fee: virgula(pm.fee ?? 0), estado: edit!.status, date: (edit!.paid_at ?? edit!.created_at).slice(0, 10), total: virgula(edit!.total), portes: virgula(edit!.ship_cost), tracking: edit!.tracking ?? '', notes: edit!.notes ?? '' });
    setReady(true);
  }

  /** Mantém o que não mudou (preço e descrição) para os recibos dos pedidos do site continuarem certos. */
  function comOriginais(novos: (Item & Record<string, unknown>)[]) {
    if (!edit) return novos;
    const antigos = itemsOf(edit) as (Item & Record<string, unknown>)[];
    const livres = new Set(antigos);
    return novos.map(n => {
      const mesmo = (o: Record<string, unknown>) => o.kind === n.kind && (n.kind === 'consola' ? o.site_id === n.site_id : o.key === n.key);
      const o = [...livres].find(mesmo) ?? (n.kind === 'consola' ? [...livres].find(x => x.kind === 'consola') : undefined);
      if (!o) return n;
      livres.delete(o);
      const igual = mesmo(o) && String(o.color ?? '').toLowerCase() === String(n.color ?? '').toLowerCase()
        && String(o.sdk ?? o.cap ?? '') === String(n.sdk ?? n.cap ?? '') && String(o.sd ?? '') === String(n.sd ?? '') && (!n.v || o.v === n.v);
      return igual ? { ...o, qty: n.qty } : { ...n, price: Number(o.price ?? 0) };
    });
  }

  const setLine = (i: number, v: Partial<ConsoleLine>) => setLines(lines.map((l, k) => (k === i ? { ...l, ...v } : l)));
  const setExtra = (i: number, v: Partial<AccLine>) => setExtras(extras.map((l, k) => (k === i ? { ...l, ...v } : l)));
  const colorsOf = (key: string) => accStock.filter(s => s.key === key && s.color);

  async function save() {
    setMsg('');
    const total = num(f.total), portes = num(f.portes || '0'), fee = num(f.fee || '0');
    const used = lines.filter(l => l.model);
    const acc = extras.filter(e => e.key);
    if (!used.length && !acc.length) return setMsg('Junta pelo menos um artigo.');
    if (!(total > 0)) return setMsg('Indica o valor total que recebeste.');
    if (used.length !== lines.filter(l => l.model || l.color).length) return setMsg('Há uma consola por escolher.');
    if (Number.isNaN(portes)) return setMsg('Os portes têm de ser um número.');
    if (Number.isNaN(fee) || fee < 0) return setMsg('A taxa da plataforma tem de ser um número.');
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
    if (edit) return guardarEdicao(comOriginais(items), total, portes, fee);
    const ref = 'ST-' + crypto.randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();
    const canalLabel = CANAIS.find(c => c[0] === f.canal)![1];
    const user = f.user.trim().replace(/^@?/, f.user.trim() ? '@' : '');
    const nome = f.name.trim() || user || `Cliente ${canalLabel}`;
    const estado = ['pago', 'enviado', 'entregue'].includes(f.estado) ? f.estado : 'pago';
    // meio-dia: a data não muda de dia com o fuso
    const when = f.date === hoje() ? new Date().toISOString() : new Date(`${f.date}T12:00:00`).toISOString();
    const delivery = f.canal === 'maos' ? 'maos_faro' : 'registado';
    const n = items.filter(i => i.kind === 'consola').reduce((t, i) => t + Number(i.qty ?? 1), 0);
    const { data, error } = await supabase.from('orders').insert({
      ref, name: nome, phone: '', model_name: items[0].name + (n > 1 ? ` +${n - 1}` : ''), items,
      total, subtotal: total, ship_cost: portes, ship_method: delivery, delivery, notes: f.notes.trim() || null,
      tracking: f.tracking.replace(/\s+/g, '').toUpperCase() || null, preorder: false, consent_at: when, created_at: when,
      paid_at: when, status: estado, ...(estado !== 'pago' ? { shipped_at: when } : {}), source: f.canal, dest: 'cont',
      extras: platExtras({ user, pref: f.pref, fee }),
    }).select('id').single();
    if (error) { setBusy(false); return setMsg(error.message); }
    const r = await baixaItems(items, ref);
    await supabase.from('orders').update({ stock_done: r.ok }).eq('id', data.id);
    const ocultar = await anunciosPorOcultar([...new Set(items.filter(i => i.kind === 'consola' && i.site_id).map(i => String(i.site_id)))]).catch(() => [] as string[]);
    setBusy(false);
    onSaved(data.id, (r.ok ? '✓ Venda registada. Stock: ' : '⚠ Venda registada, mas confirma o stock: ') + r.log.join(' · ')
      + (ocultar.length ? `\n\n📢 Oculta já estes anúncios (ficaram sem stock): ${ocultar.join(' · ')}. Depois marca-os como ocultados em Mais › Anúncios.` : ''));
  }

  async function guardarEdicao(items: (Item & Record<string, unknown>)[], total: number, portes: number, fee: number) {
    const o = edit!;
    const log: string[] = [];
    // primeiro devolve o que estava, depois tira o novo
    if (o.stock_done) log.push(...(await devolveItems(itemsOf(o), o.ref)).log);
    const n = items.filter(i => i.kind === 'consola').reduce((t, i) => t + Number(i.qty ?? 1), 0);
    const { error } = await supabase.from('orders').update({
      name: f.name.trim() || (f.user.trim() ? f.user.trim().replace(/^@?/, '@') : o.name), source: f.canal,
      ...(doSite ? {} : { extras: platExtras({ user: f.user.trim() ? f.user.trim().replace(/^@?/, '@') : '', pref: f.pref, fee }) }), items, model_name: items[0].name + (n > 1 ? ` +${n - 1}` : ''),
      total, subtotal: doSite ? Math.round((total - portes) * 100) / 100 : total, ship_cost: portes,
      notes: f.notes.trim() || null, tracking: f.tracking.replace(/\s+/g, '').toUpperCase() || null,
    }).eq('id', o.id);
    if (error) {
      if (o.stock_done) await baixaItems(itemsOf(o), o.ref);
      setBusy(false); return setMsg(error.message);
    }
    let ok = true;
    if (o.stock_done) {
      const r = await baixaItems(items, o.ref);
      ok = r.ok; log.push(...r.log);
      await supabase.from('orders').update({ stock_done: ok }).eq('id', o.id);
    }
    setBusy(false);
    onSaved(o.id, (ok ? '✓ Venda alterada.' : '⚠ Venda alterada, mas confirma o stock.') + (log.length ? ' Stock: ' + log.join(' · ') : ''));
  }

  const select = 'input';
  return (
    <div className="card mt-3 space-y-3 border-amber-400/60">
      <div className="flex items-center justify-between"><h2 className="text-lg font-bold">{edit ? `Editar ${edit.ref}` : 'Registar venda'}</h2><button className="text-sm text-slate-400" onClick={onClose}>Fechar</button></div>
      {!doSite && <div className="space-y-2">
        <div className="grid grid-cols-2 gap-2">
          {CANAIS.filter(c => c[0] === 'vinted' || c[0] === 'wallapop').map(([id, label]) => <button key={id} onClick={() => setF({ ...f, canal: id, portes: f.portes || '0' })} className={`rounded-xl py-3 text-base font-bold ${f.canal === id ? (id === 'vinted' ? 'bg-teal-400 text-slate-950' : 'bg-emerald-400 text-slate-950') : 'bg-slate-800 text-slate-200'}`}>{label}</button>)}
        </div>
        <div className="flex flex-wrap gap-2">
          {CANAIS.filter(c => c[0] !== 'vinted' && c[0] !== 'wallapop').map(([id, label]) => <button key={id} onClick={() => setF({ ...f, canal: id })} className={`chip ${f.canal === id ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-200'}`}>{label}</button>)}
        </div>
      </div>}
      <div className="grid gap-2 sm:grid-cols-2">
        {!doSite && <input className="input" placeholder={`Utilizador ${CANAIS.find(c => c[0] === f.canal)?.[1] ?? ''} (ex.: @joao_92)`} value={f.user} onChange={e => setF({ ...f, user: e.target.value })} />}
        <input className="input" placeholder={doSite ? 'Nome' : 'Nome real (opcional)'} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} />
        {!doSite && f.canal !== 'maos' && <input className="input" placeholder="Nº da venda/transação (opcional)" value={f.pref} onChange={e => setF({ ...f, pref: e.target.value })} />}
        {!edit && <input className="input" type="date" value={f.date} max={hoje()} onChange={e => setF({ ...f, date: e.target.value })} />}
      </div>
      {!edit && <div className="flex flex-wrap items-center gap-2 text-sm"><span className="text-slate-400">Estado:</span>
        {([['pago', f.canal === 'maos' ? 'Por entregar' : 'Por enviar'], ['enviado', 'Já enviada'], ['entregue', 'Concluída']] as const).map(([id, label]) => <button key={id} onClick={() => setF({ ...f, estado: id })} className={`chip ${f.estado === id ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-200'}`}>{label}</button>)}
      </div>}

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
        <label className="text-sm text-slate-400">{doSite ? 'Total do pedido (€)' : 'Preço de venda (€)'}<input className="input" inputMode="decimal" value={f.total} onChange={e => setF({ ...f, total: e.target.value })} /></label>
        {!doSite && <label className="text-sm text-slate-400">Taxa/comissão da plataforma (€)<input className="input" inputMode="decimal" value={f.fee} onChange={e => setF({ ...f, fee: e.target.value })} /></label>}
        <label className="text-sm text-slate-400">{doSite ? 'Portes (€)' : 'Portes que pagaste tu (€) · 0 se foi o comprador'}<input className="input" inputMode="decimal" value={f.portes} onChange={e => setF({ ...f, portes: e.target.value })} /></label>
        <input className="input" placeholder="Código de envio (opcional)" value={f.tracking} onChange={e => setF({ ...f, tracking: e.target.value })} />
        <input className="input" placeholder="Notas (opcional)" value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} />
      </div>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-slate-400">{num(f.total) > 0
          ? (doSite ? <>Total <b className="text-amber-300">{eur(num(f.total))}</b></>
            : <>Venda {eur(num(f.total))}{num(f.fee || '0') > 0 ? <> − taxa {eur(num(f.fee))}</> : null}{num(f.portes || '0') > 0 ? <> − portes {eur(num(f.portes))}</> : null} · ficas com <b className="text-amber-300">{eur(Math.round((num(f.total) - (num(f.fee || '0') || 0) - (num(f.portes || '0') || 0)) * 100) / 100)}</b></>)
          : edit ? '' : 'Fica logo registada e sai do stock.'}</p>
        <button className="btn" disabled={busy || !ready} onClick={save}>{busy ? 'A guardar…' : edit ? 'Guardar alterações' : 'Registar venda'}</button>
      </div>
      {msg && <p className="text-sm text-amber-200">{msg}</p>}
    </div>);
}
