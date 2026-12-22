'use client';
import { useEffect, useState } from 'react';
import { SITE } from './orders';

/** Catálogo do site (fotos, opções Android, acessórios), lido uma vez por sessão. */
type Cor = { pt: string; img?: string };
type Acc = { id: string; pt: string; p: number; img?: string; cores?: Cor[] };
type Consola = { id: string; name: string; tipo?: string; fotos_cor?: Record<string, string>; variantes?: { n: string; p: number }[]; acessorios?: Acc[] };
type Opcao = { id: string; nome: string; p: number; cap?: number };
export type Catalog = { linux: Consola[]; android: Consola[]; opcoes: Opcao[]; avulsos?: Acc[] };

let cache: Promise<Catalog | null> | null = null;
export function loadCatalog() {
  if (!cache) cache = fetch(`${SITE}/data/catalogo.json`, { cache: 'force-cache' }).then(r => (r.ok ? r.json() : null)).catch(() => null);
  return cache;
}
export function useCatalog() {
  const [c, setC] = useState<Catalog | null>(null);
  useEffect(() => { loadCatalog().then(setC); }, []);
  return c;
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
const pickCor = <T,>(m: Record<string, T> | undefined, cor?: string): T | undefined => {
  if (!m) return undefined;
  const ks = Object.keys(m); if (!ks.length) return undefined;
  const n = norm(cor ?? '');
  const k = ks.find(x => norm(x) === n) ?? ks.find(x => n && (norm(x).startsWith(n.split(' ')[0]) || n.startsWith(norm(x).split(' ')[0]))) ?? ks[0];
  return m[k];
};

export const consoleOf = (c: Catalog | null, id?: string) => (c && id ? [...(c.linux ?? []), ...(c.android ?? [])].find(x => x.id === id) : undefined);

/** Foto pequena da consola na cor do pedido. */
export function consoleImg(c: Catalog | null, id?: string, cor?: string) {
  const f = pickCor(consoleOf(c, id)?.fotos_cor, cor);
  return f ? `${SITE}/img/c/${f}` : '';
}

/** Foto de um acessório pela chave da app ("consola|id" ou "avulso|id"), na cor escolhida. */
export function accImg(c: Catalog | null, key?: string, cor?: string) {
  if (!c || !key) return '';
  const [owner, id] = key.split('|');
  const a = owner === 'avulso' ? (c.avulsos ?? []).find(x => x.id === id) : consoleOf(c, owner)?.acessorios?.find(x => x.id === id);
  if (!a) return '';
  const img = a.cores?.length ? (pickCor(Object.fromEntries(a.cores.map(k => [k.pt, k.img ?? ''])), cor) || a.img) : a.img;
  return img ? `${SITE}/${img}` : '';
}

/** Posição do cartão microSD na imagem img/sd.webp (6 cartões lado a lado). */
const SDI = ['k64', 'k128', 's128', 's256', 's512', 's1000'];
export function sdSprite(cap: string | number, samsung: boolean) {
  const i = SDI.indexOf((samsung ? 's' : 'k') + Number(String(cap).replace(/\D/g, '')));
  if (i < 0) return null;
  return { backgroundImage: `url(${SITE}/img/sd.webp)`, backgroundSize: `${SDI.length * 100}% 100%`, backgroundPosition: `${(i / (SDI.length - 1)) * 100}% 0` };
}

/** Preço da opção Android (cartão) e da consola sozinha, para separar o valor do item. */
export function androidSplit(c: Catalog | null, price: number, opt?: string, pp?: { base?: number; opt?: number }) {
  if (pp && typeof pp.opt === 'number') return { base: Number(pp.base ?? price - pp.opt), opt: Number(pp.opt) };
  const o = opt ? c?.opcoes?.find(x => x.id === opt) : undefined;
  if (!o) return { base: price, opt: 0 };
  return { base: price - o.p, opt: o.p };
}
export const optionOf = (c: Catalog | null, opt?: string) => (opt ? c?.opcoes?.find(x => x.id === opt) : undefined);
