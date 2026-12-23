/**
 * Mural — a APARÊNCIA das faixas e dos painéis, parte PURA (Task 12C; desenho § 5.9; decisões D35–D45): as fontes e os tamanhos do título, o contraste (WCAG 2.x), a regra das cores em par e o texto do `<style>` que pinta o quadro.
 * Nenhuma cor literal mora aqui: as cores da paleta e as duas tintas vêm de `aparencia-paleta.ts` (o ÚNICO arquivo com `#rrggbb`).
 *
 * Como a aparência chega ao quadro (D38): `cssDaAparencia` devolve UMA regra por alvo, `[data-mural-ap="<chave>"]{--mural-…}`, só com variáveis CSS. A faixa e o painel NÃO recebem a aparência por prop (isso redesenharia as ~300 peças):
 * eles levam o atributo `data-mural-ap` e as classes `mural-*` de `styles.css`, que leem as variáveis (e caem no valor de hoje quando a variável não existe). Mudar a aparência ou a prévia é só trocar o texto de um `<style>`.
 * ⚠️ Nada vindo do banco entra no texto sem passar por aqui: id só em formato de uuid, cor só `#rrggbb`, fonte e tamanho só das listas; o resto é PULADO (o campo, ou o alvo inteiro se o id não é uuid).
 */
import { PALETA_FUNDO, TINTA_CLARA, TINTA_ESCURA } from "@/lib/mural/aparencia-paleta";
import type { AlvoAparencia, FonteTitulo, TamanhoTitulo, ValoresAparencia } from "@/lib/mural/tipos";

export type FonteDoTitulo = {
  chave: FonteTitulo; nome: string;
  /** O valor de `font-family` (a lista com as alternativas), como o `<style>` o escreve. */
  familia: string;
  /** O peso que a fonte pede (as 6 fontes novas só têm um); `null` = fica o peso de hoje do alvo (`PESO_PADRAO_TITULO`). */
  peso: number | null;
  grupo: "sistema" | "serifada" | "forte" | "manuscrita";
};

/**
 * As 8 fontes do título, na ordem da janela. As chaves são as do CHECK de `mural_aparencia.fonte_titulo` (teste ancorado na migration 950000). Outfit e Figtree são as do sistema (já carregadas pelo `__root.tsx`); as outras 6 são servidas pelo
 * próprio site (a pasta de fontes do Mural em `public`, declaradas em `styles.css`) e só baixam quando algum texto da tela as usa.
 */
export const FONTES_TITULO: readonly FonteDoTitulo[] = [
  { chave: "outfit", nome: "Outfit", familia: '"Outfit", "Figtree", system-ui, sans-serif', peso: null, grupo: "sistema" },
  { chave: "figtree", nome: "Figtree", familia: '"Figtree", system-ui, sans-serif', peso: 600, grupo: "sistema" },
  { chave: "playfair", nome: "Playfair Display", familia: '"Playfair Display", Georgia, serif', peso: 600, grupo: "serifada" },
  { chave: "cormorant", nome: "Cormorant Garamond", familia: '"Cormorant Garamond", Georgia, serif', peso: 600, grupo: "serifada" },
  { chave: "dm_serif", nome: "DM Serif Display", familia: '"DM Serif Display", Georgia, serif', peso: 400, grupo: "serifada" },
  { chave: "bodoni", nome: "Bodoni Moda", familia: '"Bodoni Moda", Georgia, serif', peso: 600, grupo: "serifada" },
  { chave: "bebas", nome: "Bebas Neue", familia: '"Bebas Neue", Impact, sans-serif', peso: 400, grupo: "forte" },
  { chave: "caveat", nome: "Caveat", familia: '"Caveat", cursive', peso: 700, grupo: "manuscrita" },
];

/** O tamanho do título em `rem`, por alvo. M é o de hoje (faixa 1,875 rem = `text-3xl`; painel 1,25 rem = `text-xl`): tamanho nulo vale M. */
export const TAMANHOS_TITULO: Record<AlvoAparencia, Record<TamanhoTitulo, number>> = {
  faixa: { P: 1.5, M: 1.875, G: 2.5, GG: 3.25 },
  painel: { P: 1, M: 1.25, G: 1.625, GG: 2.125 },
};

/** O peso do título de hoje (`font-semibold` na faixa, `font-medium` no painel): vale quando a fonte não pede um (Outfit, ou fonte nula). */
export const PESO_PADRAO_TITULO: Record<AlvoAparencia, number> = { faixa: 600, painel: 500 };

/** Os 4 campos nulos = "sem aparência" (o padrão do sistema). */
export const APARENCIA_PADRAO: ValoresAparencia = { corFundo: null, corTitulo: null, fonteTitulo: null, tamanhoTitulo: null };

/** A chave do alvo: `faixa:<coleção>` ou `painel:<coleção>:<subcoleção, vazia no painel "Sem subcoleção">`. É o valor de `data-mural-ap` e o seletor de cada regra. */
export const chaveAparencia = (alvo: AlvoAparencia, colecaoId: string, subcolecaoId: string | null): string =>
  alvo === "faixa" ? `faixa:${colecaoId}` : `painel:${colecaoId}:${subcolecaoId ?? ""}`;

const COR_HEX = /^#[0-9a-f]{6}$/;

/** A cor aparada e em minúsculas, ou `null` se não for `#rrggbb` (o formato que o banco aceita). */
export function normalizarCor(v: string): string | null {
  const t = typeof v === "string" ? v.trim().toLowerCase() : "";
  return COR_HEX.test(t) ? t : null;
}

/** A luminância relativa (WCAG 2.x, sRGB) de uma cor `#rrggbb` já validada. */
function luminancia(hex: string): number {
  const canal = (i: number): number => {
    const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * canal(0) + 0.7152 * canal(1) + 0.0722 * canal(2);
}

/** A razão de contraste WCAG 2.x entre duas cores, de 1 (iguais) a 21 (preto no branco). A ordem não importa. Cor que não é `#rrggbb` = 1 (nada a medir). */
export function contraste(a: string, b: string): number {
  const ca = normalizarCor(a), cb = normalizarCor(b);
  if (!ca || !cb) return 1;
  const la = luminancia(ca), lb = luminancia(cb);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * O contraste mínimo que o título pede (D42). Texto GRANDE pede 3:1; o resto 4,5:1. Grande = 24 px ou mais, ou 18,66 px ou mais com peso 700 ou mais (px = rem × 16; o peso é o da fonte, ou o de hoje do alvo se a fonte não pede um).
 * Tamanho nulo vale M e fonte nula vale Outfit (o que a tela mostra).
 */
export function limiarContraste(alvo: AlvoAparencia, v: ValoresAparencia): 3 | 4.5 {
  const px = TAMANHOS_TITULO[alvo][v.tamanhoTitulo ?? "M"] * 16;
  const peso = FONTES_TITULO.find((f) => f.chave === (v.fonteTitulo ?? "outfit"))?.peso ?? PESO_PADRAO_TITULO[alvo];
  return px >= 24 || (px >= 18.66 && peso >= 700) ? 3 : 4.5;
}

/** O contraste do título com o fundo ESTÁ abaixo do mínimo? `{ razao, limiar }` se sim; `null` se não há as duas cores escolhidas ou se o contraste basta. Só avisa: nunca impede de salvar. */
export function contrasteBaixo(alvo: AlvoAparencia, v: ValoresAparencia): { razao: number; limiar: 3 | 4.5 } | null {
  const fundo = v.corFundo === null ? null : normalizarCor(v.corFundo);
  const titulo = v.corTitulo === null ? null : normalizarCor(v.corTitulo);
  if (!fundo || !titulo) return null;
  const razao = contraste(fundo, titulo);
  const limiar = limiarContraste(alvo, v);
  return razao < limiar ? { razao, limiar } : null;
}

/** A tinta (escura ou clara) de maior contraste com o fundo: a cor que o título ganha quando só o fundo foi escolhido, e a do texto que fica direto sobre o painel. */
export function tintaPara(corFundo: string): string {
  return contraste(corFundo, TINTA_CLARA) >= contraste(corFundo, TINTA_ESCURA) ? TINTA_CLARA : TINTA_ESCURA;
}

/** A opacidade da tinta "suave" (mês, nome da fila, "Sem peças"): 70% da tinta sobre o fundo do painel. */
const OPACIDADE_TINTA_SUAVE = 70;
/** O mínimo de contraste desse texto (11–12 px, não é "grande"): 4,5:1 (WCAG 1.4.3). */
const CONTRASTE_TEXTO_PEQUENO = 4.5;

/**
 * O valor CSS da tinta SUAVE do texto direto sobre o fundo do painel (D41): a tinta de maior contraste a 70% (`color-mix(in srgb, tinta 70%, transparent)`), como o texto "secundário" do tema.
 * Mas 70% de tinta sobre o fundo = `0,7·tinta + 0,3·fundo` por canal (sRGB), e em fundo de meio-tom isso não chega a 4,5:1 (Terracota com branco: 3,24:1, revisão da 12C, M1): quando não chega, o valor é a tinta CHEIA
 * (na paleta, a tinta cheia tem ≥ 4,5:1 em todos os fundos: o Terracota dá 4,92:1). `corFundo` já vem validada (`#rrggbb`).
 */
export function tintaSuavePara(corFundo: string): string {
  const tinta = tintaPara(corFundo);
  const alfa = OPACIDADE_TINTA_SUAVE / 100;
  const canal = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  const misturada = `#${[0, 1, 2].map((i) => Math.round(alfa * canal(tinta, i) + (1 - alfa) * canal(corFundo, i)).toString(16).padStart(2, "0")).join("")}`;
  return contraste(misturada, corFundo) >= CONTRASTE_TEXTO_PEQUENO ? `color-mix(in srgb,${tinta} ${OPACIDADE_TINTA_SUAVE}%,transparent)` : tinta;
}

/**
 * Escolher uma das duas cores mantém o PAR (D35): o fundo escolhido com o título no Padrão põe no título a tinta de maior contraste; a cor de título escolhida com o fundo no Padrão põe o Branco no fundo;
 * "Padrão" (`hex = null`) em qualquer uma zera as DUAS; com as duas escolhidas, mudar uma não mexe na outra. Cor que não é `#rrggbb` não entra (devolve os valores como estavam). Não altera o objeto recebido.
 */
export function escolherCor(v: ValoresAparencia, campo: "corFundo" | "corTitulo", hex: string | null): ValoresAparencia {
  if (hex === null) return { ...v, corFundo: null, corTitulo: null };
  const cor = normalizarCor(hex);
  if (cor === null) return v;
  const novo: ValoresAparencia = { ...v, [campo]: cor };
  if (campo === "corFundo" && v.corTitulo === null) novo.corTitulo = tintaPara(cor);
  if (campo === "corTitulo" && v.corFundo === null) novo.corFundo = PALETA_FUNDO[0].hex;
  return novo;
}

/** Os 4 campos nulos? (o rascunho que é o padrão: não há o que gravar, só o que limpar). */
export const aparenciaVazia = (v: ValoresAparencia): boolean =>
  v.corFundo === null && v.corTitulo === null && v.fonteTitulo === null && v.tamanhoTitulo === null;

/** Os dois rascunhos (ou o rascunho e o gravado) diferem em algum dos 4 campos? */
export const aparenciaMudou = (a: ValoresAparencia, b: ValoresAparencia): boolean =>
  a.corFundo !== b.corFundo || a.corTitulo !== b.corTitulo || a.fonteTitulo !== b.fonteTitulo || a.tamanhoTitulo !== b.tamanhoTitulo;

/**
 * Os 4 valores de uma aparência gravada (ou o padrão, sem linha). O banco aceita `'outfit'` e `'M'`, mas a tela os grava como nulo (são o padrão): se outro cliente gravou assim, aqui eles voltam como nulo,
 * senão a janela veria "mudança" (e o Salvar acenderia) onde nada muda para quem olha o quadro.
 */
export const valoresDaAparencia = (a: ValoresAparencia | null | undefined): ValoresAparencia =>
  a ? { corFundo: a.corFundo, corTitulo: a.corTitulo, fonteTitulo: a.fonteTitulo === "outfit" ? null : a.fonteTitulo, tamanhoTitulo: a.tamanhoTitulo === "M" ? null : a.tamanhoTitulo } : APARENCIA_PADRAO;

/** Os valores de um alvo mais de QUEM ele é: o que `cssDaAparencia` lê (uma linha de `mural_aparencia` serve, e a prévia da janela também). */
export type AparenciaDoAlvo = ValoresAparencia & { alvo: AlvoAparencia; colecaoId: string; subcolecaoId: string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ehUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

/** O alvo é válido para virar regra? (alvo conhecido, coleção em formato de uuid, subcoleção só no painel e em formato de uuid). `null` = pular. */
function chaveSegura(a: AparenciaDoAlvo): string | null {
  if (a.alvo !== "faixa" && a.alvo !== "painel") return null;
  if (!ehUuid(a.colecaoId)) return null;
  if (a.alvo === "faixa") return a.subcolecaoId === null ? chaveAparencia("faixa", a.colecaoId, null) : null;
  if (a.subcolecaoId !== null && !ehUuid(a.subcolecaoId)) return null;
  return chaveAparencia("painel", a.colecaoId, a.subcolecaoId);
}

/** A regra de UM alvo (já com a chave validada), só com os campos válidos e não nulos; `null` se não sobra nenhum. */
function regraDoAlvo(a: AparenciaDoAlvo, chave: string): string | null {
  const p = a.alvo === "faixa" ? "--mural-faixa-" : "--mural-painel-";
  const d: string[] = [];
  const fundo = typeof a.corFundo === "string" ? normalizarCor(a.corFundo) : null;
  const titulo = typeof a.corTitulo === "string" ? normalizarCor(a.corTitulo) : null;
  const fonte = FONTES_TITULO.find((f) => f.chave === a.fonteTitulo) ?? null;
  const tamanho = typeof a.tamanhoTitulo === "string" && Object.prototype.hasOwnProperty.call(TAMANHOS_TITULO[a.alvo], a.tamanhoTitulo) ? TAMANHOS_TITULO[a.alvo][a.tamanhoTitulo] : null;
  if (fundo) d.push(`${p}fundo:${fundo}`);
  if (titulo) d.push(`${p}titulo-cor:${titulo}`);
  if (fonte) {
    d.push(`${p}titulo-fonte:${fonte.familia}`);
    if (fonte.peso !== null) d.push(`${p}titulo-peso:${fonte.peso}`);
  }
  if (tamanho !== null) d.push(`${p}titulo-tam:${tamanho}rem`);
  // o texto que fica direto sobre o fundo do painel (mês, nome da fila, "Sem peças") acompanha o fundo escolhido (D41): a tinta de maior contraste, e a versão suave dela (70%, ou a cheia se os 70% não leem)
  if (fundo && a.alvo === "painel") d.push(`--mural-painel-tinta:${tintaPara(fundo)}`, `--mural-painel-tinta-suave:${tintaSuavePara(fundo)}`);
  const regra = d.length === 0 ? null : `[data-mural-ap="${chave}"]{${d.join(";")}}`;
  return regra !== null && !regra.includes("<") ? regra : null;
}

/**
 * O texto do `<style data-mural-aparencia>`: uma regra por alvo (regra 2 do plano). `previa` (a janela aberta) SUBSTITUI a regra do mesmo alvo, ou a acrescenta se o alvo não tem linha; uma prévia com os 4 campos nulos TIRA a regra
 * (é o "Voltar ao padrão" ainda não salvo). Alvo repetido na lista vale o último. Não altera o que recebe.
 */
export function cssDaAparencia(lista: readonly AparenciaDoAlvo[], previa: AparenciaDoAlvo | null = null): string {
  const porAlvo = new Map<string, AparenciaDoAlvo>();
  for (const a of lista) {
    const chave = chaveSegura(a);
    if (chave !== null) porAlvo.set(chave, a);
  }
  if (previa) {
    const chave = chaveSegura(previa);
    if (chave !== null) {
      if (aparenciaVazia(previa)) porAlvo.delete(chave);
      else porAlvo.set(chave, previa);
    }
  }
  const regras: string[] = [];
  for (const [chave, a] of porAlvo) {
    const regra = regraDoAlvo(a, chave);
    if (regra !== null) regras.push(regra);
  }
  return regras.join("\n");
}
