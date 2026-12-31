'use client';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { useSession } from '@/lib/useSession';
import { SITE } from '@/lib/orders';
import Login from '../Login';

const L = [
  ['/avisos/', '🔔', 'Avisos', 'Clientes à espera de stock (Avisa-me do site)'],
  ['/estatisticas/', '📈', 'Estatísticas', 'Faturação por mês, mais vendidas, clientes'],
  ['/fones/', '♪', 'Fones', 'Stock de auriculares e fones'],
  ['/anuncios/', '✎', 'Anúncios', 'OLX, Vinted, Marketplace…'],
  ['/importar/', '⇪', 'Importar', 'Atualizar modelos e preços a partir do Excel'],
  ['/imagens/', '▣', 'Imagens', 'Fotos dos modelos'],
  ['/definicoes/', '⚙', 'Definições', 'MB WAY, IBAN e notificações'],
] as const;

export default function Mais() {
  const { session, loading } = useSession();
  if (loading) return <p className="mt-16 text-center text-slate-400">A carregar…</p>;
  if (!session) return <Login />;
  return (
    <>
      <header><p className="text-xs uppercase tracking-widest text-amber-400">Star Tech</p><h1 className="text-2xl font-bold">Mais</h1></header>
      <ul className="mt-4 space-y-2">
        {L.map(([h, i, t, d]) => <li key={h}><Link href={h} className="card flex items-center gap-3"><span className="text-2xl">{i}</span><span><b>{t}</b><span className="block text-sm text-slate-400">{d}</span></span></Link></li>)}
        <li><a href={SITE} target="_blank" rel="noreferrer" className="card flex items-center gap-3"><span className="text-2xl">🌐</span><span><b>Site oficial</b><span className="block text-sm text-slate-400">{SITE.replace('https://', '')}</span></span></a></li>
      </ul>
      <button className="btn-ghost mt-6 w-full" onClick={() => supabase.auth.signOut()}>Terminar sessão</button>
    </>
  );
}
