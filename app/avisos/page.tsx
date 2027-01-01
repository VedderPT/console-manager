'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useSession } from '@/lib/useSession';
import { SITE } from '@/lib/orders';
import { openWa, intlPhone } from '@/lib/shop';
import Login from '../Login';

type Aviso = {
  id: string; created_at: string; site_id: string; color: string | null; version: string | null; name: string | null; phone: string; lang: string;
  model_name: string | null; model_in_stock: boolean; color_in_stock: boolean;
};

const link = (a: Aviso) => `${SITE}/${a.lang !== 'pt' ? `?lang=${a.lang}` : ''}#c/${a.site_id}`;

/** Mensagem no idioma em que o cliente usou o site (PT, ES, FR, IT, NL; outro idioma vai em inglês). */
function msg(a: Aviso) {
  const what = (a.model_name ?? a.site_id) + (a.version ? ` ${a.version}` : '') + (a.color ? ` (${a.color})` : '');
  const hi = a.name ? ` ${a.name.split(' ')[0]}` : '';
  if (a.lang === 'pt') return `Olá${hi}! Aqui é a Star Tech. Pediste para te avisarmos: a ${what} já chegou. 🎮\nPodes ver e encomendar aqui:\n${link(a)}\nQualquer dúvida, responde a esta mensagem.`;
  if (a.lang === 'es') return `¡Hola${hi}! Te escribimos de Star Tech. Nos pediste que te avisáramos: la ${what} ya ha llegado. 🎮\nPuedes verla y pedirla aquí:\n${link(a)}\nSi tienes alguna duda, responde a este mensaje.`;
  if (a.lang === 'fr') return `Bonjour${hi} ! Ici Star Tech. Tu nous as demandé de te prévenir : la ${what} est arrivée. 🎮\nTu peux la voir et la commander ici :\n${link(a)}\nPour toute question, réponds simplement à ce message.`;
  if (a.lang === 'it') return `Ciao${hi}! Siamo Star Tech. Ci avevi chiesto di avvisarti: la ${what} è arrivata. 🎮\nPuoi vederla e ordinarla qui:\n${link(a)}\nPer qualsiasi domanda, rispondi a questo messaggio.`;
  if (a.lang === 'nl') return `Hoi${hi}! Hier is Star Tech. Je vroeg ons om het te laten weten: de ${what} is binnen. 🎮\nJe kunt hem hier bekijken en bestellen:\n${link(a)}\nVragen? Reageer gewoon op dit bericht.`;
  return `Hi${hi}! This is Star Tech. You asked us to let you know: the ${what} has arrived. 🎮\nYou can see it and order here:\n${link(a)}\nAny questions, just reply to this message.`;
}

export default function Avisos() {
  const { session, loading } = useSession();
  const [items, setItems] = useState<Aviso[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [soStock, setSoStock] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('stock_alerts_open').select('*').order('created_at');
    if (error) setError(error.message); else setItems(data as Aviso[]);
  }, []);
  useEffect(() => { if (session) load(); }, [session, load]);

  const groups = useMemo(() => {
    const g = new Map<string, Aviso[]>();
    for (const a of items) {
      if (soStock && !a.color_in_stock) continue;
      const k = a.model_name ?? a.site_id;
      g.set(k, [...(g.get(k) ?? []), a]);
    }
    return [...g.entries()].sort((x, y) => Number(y[1].some(a => a.color_in_stock)) - Number(x[1].some(a => a.color_in_stock)));
  }, [items, soStock]);

  /** Depois de avisar (ou ao remover) o contacto é apagado, como diz a política de privacidade do site. */
  async function mark(a: Aviso, _why: 'notified_at' | 'cancelled') {
    setBusy(a.id); setError('');
    const { error } = await supabase.from('stock_alerts').delete().eq('id', a.id);
    if (error) setError(error.message); else await load();
    setBusy('');
  }

  function avisar(a: Aviso) {
    openWa(msg(a), intlPhone(a.phone.replace(/^\+/, '')));
    if (confirm('Mandaste a mensagem? Se sim, o aviso sai da lista.')) mark(a, 'notified_at');
  }

  if (loading) return <p className="mt-16 text-center text-slate-400">A carregar…</p>;
  if (!session) return <Login />;
  const comStock = items.filter(a => a.color_in_stock).length;
  return (
    <>
      <header>
        <p className="text-xs uppercase tracking-widest text-amber-400">Star Tech</p>
        <h1 className="text-2xl font-bold">Avisos</h1>
        <p className="mt-1 text-sm text-slate-400">Clientes que pediram no site para serem avisados quando uma consola, versão ou cor voltar a ter stock (não há pré-reservas). O botão abre o WhatsApp com a mensagem pronta no idioma do cliente. {items.length} em aberto{comStock ? `, ${comStock} já com stock` : ''}.</p>
      </header>
      <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={soStock} onChange={e => setSoStock(e.target.checked)} /> Mostrar só os que já têm stock</label>
      {error && <p className="mt-3 rounded-lg bg-red-900/40 p-3 text-sm text-red-200">{error}</p>}
      {!groups.length && <p className="mt-8 text-center text-slate-400">Sem avisos em aberto.</p>}
      {groups.map(([model, list]) => (
        <section key={model} className="mt-5">
          <h2 className="font-semibold">{model} <span className="text-sm font-normal text-slate-400">· {list.length}</span>{!list[0].model_name && <span className="ml-2 text-xs text-amber-300">(ainda sem modelo na app com o id {list[0].site_id})</span>}</h2>
          <ul className="mt-2 space-y-2">
            {list.map(a => (
              <li key={a.id} className="card">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <b>{a.name || 'Sem nome'}</b> <span className="text-sm text-slate-400">{a.phone}</span>
                    <span className="block text-sm text-slate-400">{a.version ? `${a.version} · ` : ''}{a.color || 'Qualquer cor'} · {new Date(a.created_at).toLocaleDateString('pt-PT')} · {a.lang.toUpperCase()}</span>
                  </div>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${a.color_in_stock ? 'bg-emerald-700 text-white' : a.model_in_stock ? 'bg-amber-700 text-white' : 'bg-slate-700 text-slate-300'}`}>
                    {a.color_in_stock ? 'Com stock' : a.model_in_stock ? (a.version ? 'Há stock noutra cor/versão' : 'Há stock noutra cor') : 'Sem stock'}
                  </span>
                </div>
                <div className="mt-2 flex gap-2">
                  <button className="btn flex-1" disabled={busy === a.id} onClick={() => avisar(a)}>💬 Avisar por WhatsApp</button>
                  <button className="btn-ghost" disabled={busy === a.id} onClick={() => mark(a, 'notified_at')}>Já avisei</button>
                  <button className="btn-ghost" disabled={busy === a.id} onClick={() => { if (confirm('Remover este aviso?')) mark(a, 'cancelled'); }}>✕</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
