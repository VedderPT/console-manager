'use client';
import type { Item } from '@/lib/orders';

type ItemX = Item & { tipo?: string; cap?: string; os?: string; v?: string; opt?: string; sd?: string };
export type Info = {
  cor: string; sd: string; sistema: string; versao: string; opcao: string;
  jogosTitulo: string; jogos: string[]; outros: string[]; linux: boolean;
};

/** Lê o desc do site ("Cartão: 128GB · Sistema: ArkOS", "Jogos extra:", "  1. ...") e os campos do item. */
export function infoOf(it: Item): Info {
  const i = it as ItemX;
  const r: Info = { cor: i.color ?? '', sd: '', sistema: '', versao: '', opcao: '', jogosTitulo: '', jogos: [], outros: [], linux: i.tipo === 'linux' };
  let inJogos = false;
  for (const raw of (i.desc ?? '').split('\n')) {
    const l = raw.trim();
    if (!l) continue;
    if (inJogos && /^\d+\.\s/.test(l)) { r.jogos.push(l.replace(/^\d+\.\s*/, '')); continue; }
    inJogos = false;
    let m: RegExpMatchArray | null;
    if ((m = l.match(/^Cartão:\s*([^·]+?)\s*(?:·\s*Sistema:\s*(.+))?$/))) { r.sd = m[1]; r.sistema = m[2] ?? ''; r.linux = true; }
    else if ((m = l.match(/^Versão:\s*(.+)$/))) r.versao = m[1];
    else if ((m = l.match(/^Opção:\s*(.+)$/))) r.opcao = m[1];
    else if ((m = l.match(/^Cor:\s*(.+)$/))) r.cor = r.cor || m[1];
    else if (/^(Jogos extra|Jogos à escolha)/.test(l)) { r.jogosTitulo = l.replace(/:$/, ''); inJogos = true; }
    else if (/^(Preço|Acessórios):/.test(l)) continue;
    else r.outros.push(l);
  }
  if (!r.sd && i.cap) r.sd = `${i.cap}GB`;
  if (!r.sd && i.sd) r.sd = `${i.sd}GB`;
  if (!r.sistema && i.os) r.sistema = i.os;
  if (!r.versao && i.v) r.versao = i.v;
  if (r.sd) r.sd = r.sd.replace(/(\d)\s*GB/i, '$1 GB');
  return r;
}

/** Linha curta para a lista fechada: "R36S · Roxo · 128 GB · 🎮 10". */
export function itemShort(it: Item) {
  if (it.kind !== 'consola') return '';
  const f = infoOf(it);
  return [it.name, f.cor, f.sd || f.opcao, f.jogos.length ? `🎮 ${f.jogos.length}` : ''].filter(Boolean).join(' · ');
}

function Field({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <div className="rounded-md bg-slate-800/70 px-2 py-1">
      <p className="text-[10px] uppercase tracking-wide text-slate-400">{k}</p>
      <p className={`leading-tight ${strong ? 'font-bold text-white' : 'text-slate-100'}`}>{v || '—'}</p>
    </div>
  );
}

export default function ItemCard({ it, price }: { it: Item; price: string }) {
  if (it.kind !== 'consola') {
    return (
      <li className="flex justify-between gap-2 text-sm text-slate-300">
        <span>{it.qty && it.qty > 1 ? `${it.qty}× ` : ''}🎒 {it.name}{it.color ? ` · ${it.color}` : ''}</span>
        <span className="whitespace-nowrap">{price}</span>
      </li>
    );
  }
  const f = infoOf(it);
  const android = !f.linux && (f.versao || f.opcao);
  return (
    <li className="rounded-lg border border-slate-700 bg-slate-900/60 p-2">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-base font-bold">{it.qty && it.qty > 1 ? `${it.qty}× ` : ''}🎮 {it.name}</p>
        <span className="whitespace-nowrap text-slate-300">{price}</span>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-1.5 text-sm sm:grid-cols-3">
        <Field k="Cor" v={f.cor} strong />
        {android ? <>
          <Field k="Versão" v={f.versao} />
          <Field k="Opção / microSD" v={f.opcao} strong />
        </> : <>
          <Field k="microSD" v={f.sd} strong />
          <Field k="Sistema" v={f.sistema} />
        </>}
      </div>
      {f.jogos.length > 0 ? (
        <div className="mt-2 rounded-md border border-amber-400/50 bg-amber-400/10 px-2 py-1.5 text-sm text-amber-100">
          <p className="font-semibold text-amber-300">🕹️ {f.jogosTitulo || 'Jogos extra'} · {f.jogos.length}</p>
          <ol className="mt-1 list-decimal space-y-0.5 pl-5">{f.jogos.map((j, k) => <li key={k}>{j}</li>)}</ol>
        </div>
      ) : f.linux ? (
        <p className="mt-2 text-xs text-slate-500">Sem jogos extra pedidos.</p>
      ) : null}
      {f.outros.length > 0 && <p className="mt-1 text-xs text-slate-400">{f.outros.join(' · ')}</p>}
    </li>
  );
}
