'use client';
import { useState } from 'react';
import { eur } from '@/lib/shop';
import { PAY, DEST, shipName, itemsOf, type Order } from '@/lib/orders';

/** Separa a morada guardada ("Rua…, 0000-000 Localidade, Destino") nos campos que o formulário dos CTT pede. */
export function splitAddress(a: string | null) {
  const s = (a ?? '').trim();
  // Espanha: "Calle Mayor 5, 28001 Madrid, Espanha" (código postal de 5 algarismos)
  const es = s.match(/^(.*),\s*(\d{5})\s+(.*),\s*Espanha$/);
  if (es) return { morada: es[1].trim(), cp: es[2], localidade: es[3].trim(), resto: 'Espanha' };
  const m = s.match(/(\d{4})\s*-\s*(\d{3})\s*([^,]*)/);
  if (!m || m.index === undefined) return { morada: s, cp: '', localidade: '', resto: '' };
  const morada = s.slice(0, m.index).replace(/[,\s]+$/, '');
  const resto = s.slice(m.index + m[0].length).replace(/^[,\s]+/, '');
  return { morada, cp: `${m[1]}-${m[2]}`, localidade: m[3].trim(), resto };
}
/** Telemóvel em 9 dígitos (sem +351), como os CTT pedem. Para Espanha fica o número completo, com indicativo. */
const tel9 = (p: string, dest?: string | null) => { if (dest === 'es') return p ?? ''; const d = (p ?? '').replace(/\D/g, ''); return d.length > 9 && d.startsWith('351') ? d.slice(3) : d; };
/** Valor a cobrar na entrega: o cliente paga os portes antes e o resto à cobrança. */
export const valorCobranca = (o: Order) => (o.payment === 'cobranca' || o.ship_method === 'cobranca') ? Math.max(0, Number(o.total ?? 0) - Number(o.ship_cost ?? 0)) : 0;

async function copy(t: string) {
  try { await navigator.clipboard.writeText(t); return true; } catch {
    const el = document.createElement('textarea'); el.value = t; el.style.position = 'fixed'; el.style.opacity = '0';
    document.body.appendChild(el); el.select(); const ok = document.execCommand('copy'); el.remove(); return ok;
  }
}

function fields(o: Order) {
  const a = splitAddress(o.address); const cob = valorCobranca(o);
  return ([
    ['Nome', o.name], ['Morada', a.morada], ['Código postal', a.cp], ['Localidade', a.localidade], ['País', o.dest === 'es' ? 'Espanha' : ''],
    ['Telemóvel', tel9(o.phone, o.dest)], ['Email', o.email ?? ''], ['Referência', o.ref],
    ...(cob ? [['Valor à cobrança', cob.toFixed(2).replace('.', ',')]] : []),
  ] as [string, string][]).filter(([, v]) => v);
}

function printOrder(o: Order) {
  const a = splitAddress(o.address); const cob = valorCobranca(o);
  const esc = (x: unknown) => String(x ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
  const its = itemsOf(o).map(i => `<li><b>${i.qty && Number(i.qty) > 1 ? esc(i.qty) + '× ' : ''}${esc(i.name)}</b>${i.color ? ' · ' + esc(i.color) : ''}<span class="pr">${eur(Number(i.price) * Number(i.qty ?? 1))}</span>${i.desc ? `<div class="d">${esc(i.desc)}</div>` : ''}</li>`).join('');
  const html = `<!doctype html><html lang="pt-PT"><head><meta charset="utf-8"><title>Pedido ${esc(o.ref)}</title><style>
  body{font:14px/1.45 system-ui,Segoe UI,Arial,sans-serif;color:#111;margin:24px;max-width:760px}
  .lab{border:2px solid #111;border-radius:10px;padding:16px 18px;margin-bottom:22px}
  .lab small{display:block;text-transform:uppercase;letter-spacing:.08em;font-size:11px;color:#555;margin-bottom:6px}
  .lab .n{font-size:22px;font-weight:700}.lab .m{font-size:18px}.lab .cp{font-size:20px;font-weight:700;margin-top:2px}
  .row{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-top:8px;font-size:15px}
  .cob{margin-top:10px;padding:8px 10px;border:2px dashed #111;font-size:17px;font-weight:700}
  h2{font-size:16px;margin:0 0 8px}ul{padding-left:18px;margin:0}li{margin:6px 0}.pr{float:right}.d{white-space:pre-line;color:#333;font-size:13px;margin-top:2px}
  .meta{color:#444;margin-top:14px;font-size:13px}@media print{body{margin:10mm}button{display:none}}</style></head><body>
  <div class="lab"><small>Destinatário</small><div class="n">${esc(o.name)}</div><div class="m">${esc(a.morada)}</div>
  <div class="cp">${esc(a.cp)} ${esc(a.localidade)}</div>${a.resto ? `<div>${esc(a.resto)}</div>` : ''}
  <div class="row"><span>📞 ${esc(tel9(o.phone, o.dest))}</span>${o.email ? `<span>${esc(o.email)}</span>` : ''}<span>Ref. <b>${esc(o.ref)}</b></span></div>
  ${cob ? `<div class="cob">À cobrança: ${eur(cob)}</div>` : ''}</div>
  <h2>Pedido ${esc(o.ref)} · ${new Date(o.created_at).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' })}</h2>
  <ul>${its}${o.ship_cost !== null ? `<li>Portes · ${esc(shipName(o))}${o.dest ? ' · ' + esc(DEST[o.dest] ?? o.dest) : ''}${o.weight_g ? ' · ≈' + esc(o.weight_g) + ' g' : ''}<span class="pr">${eur(Number(o.ship_cost))}</span></li>` : ''}</ul>
  <p class="meta"><b>Total: ${eur(Number(o.total ?? 0))}</b> · Pagamento: ${esc(PAY[o.payment ?? ''] ?? o.payment ?? '—')}${o.notes ? `<br>Observações: ${esc(o.notes)}` : ''}</p>
  <p class="meta">Remetente: Star Tech · Faro</p>
  <button onclick="print()">Imprimir</button><script>setTimeout(()=>print(),300)</script></body></html>`;
  const w = window.open('', '_blank');
  if (!w) return false;
  w.document.open(); w.document.write(html); w.document.close(); return true;
}

/** Dados de envio prontos a copiar (campo a campo ou todos) e botão de impressão. */
export default function ShipCopy({ o }: { o: Order }) {
  const [ok, setOk] = useState('');
  const F = fields(o);
  const flash = (k: string) => { setOk(k); setTimeout(() => setOk(x => (x === k ? '' : x)), 1500); };
  const all = F.map(([k, v]) => `${k}: ${v}`).join('\n');
  return (
    <details className="rounded-lg border border-slate-800 bg-slate-950/60 p-2">
      <summary className="cursor-pointer text-sm font-medium">📋 Dados para o envio (CTT) e impressão</summary>
      <ul className="mt-2 space-y-1 text-sm">
        {F.map(([k, v]) => (
          <li key={k} className="flex items-center gap-2">
            <span className="w-28 shrink-0 text-xs text-slate-400">{k}</span>
            <span className="min-w-0 flex-1 break-words">{v}</span>
            <button type="button" className="btn-ghost !px-2 !py-1 text-xs" onClick={async () => { if (await copy(v)) flash(k); }}>{ok === k ? '✓ copiado' : 'Copiar'}</button>
          </li>))}
      </ul>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={async () => { if (await copy(all)) flash('*'); }}>{ok === '*' ? '✓ Copiado' : 'Copiar tudo'}</button>
        <button type="button" className="btn-ghost" onClick={() => { if (!printOrder(o)) flash('!'); }}>🖨️ Imprimir</button>
        {ok === '!' && <span className="text-xs text-red-400">O browser bloqueou a janela de impressão.</span>}
      </div>
    </details>);
}
