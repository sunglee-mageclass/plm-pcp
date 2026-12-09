// Casamento puro nome-de-arquivo → SKU até a cor (Importar fotos por cor). Sem rede, sem tela.
//
// Regra B' (decisão 1, plano 2026-12-09-importar-fotos-por-cor.md, seção "Regra do casamento"):
// o nome do arquivo casa com um SKU quando ele COMEÇA pelo SKU e o que sobra depois (o "resto") é
//   - vazio (o nome é o SKU), ou
//   - começa por um separador / símbolo (fim do nome: `-P`, `_M`, ` (1)`, ` copia`), ou
//   - é um tamanho da loja, sozinho ou seguido de separador (`P`, `3P`, `40`, `PPP-final`).
// Se só um comprimento de SKU passa na fronteira, ele casa (`...AZ042M` vira REF+COR+APEL, não REF+COR);
// se dois passam ao mesmo tempo, é ambíguo e nunca decidimos sozinhos. Cauda colada que não é tamanho
// (`P2`, `final`) fica de fora de propósito: é o custo conhecido de B' (nunca cai em outro produto).
import type { ItemCatalogo } from "./tipos";

/** Extensões que contam como "arquivo de imagem" ao tirar o sufixo do nome (HEIC entra: é recusado depois do casamento). */
export const EXTENSOES_IMAGEM: readonly string[] = [
  "jpg",
  "jpeg",
  "png",
  "webp",
  "gif",
  "heic",
  "heif",
  "avif",
  "bmp",
  "tif",
  "tiff",
];

/**
 * Tira a extensão SÓ se for de imagem (sem diferenciar caixa). `REF.AZ` e `AZ.M` não são imagem e ficam
 * como estão: o ponto é separador, não extensão. Tira uma só: `a.b.png` vira `a.b`.
 */
export function tirarExtensaoImagem(nome: string): string {
  const i = nome.lastIndexOf(".");
  if (i < 0) return nome;
  return EXTENSOES_IMAGEM.includes(nome.slice(i + 1).toLowerCase()) ? nome.slice(0, i) : nome;
}

/**
 * Normalização igual dos dois lados (SKU do catálogo e nome do arquivo): apara, tira acento (o macOS entrega
 * nomes decompostos), MAIÚSCULAS e troca cada espaço, hífen, sublinhado, ponto e barra por `-`.
 * Nunca apaga separador nem junta repetições: `REF (1)` não pode virar `REF1`, senão a fronteira some.
 */
export function chaveComparacao(s: string): string {
  return s
    .trim()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[\s\-_./]/g, "-");
}

export type IndiceSku = {
  /** SKU normalizado → itens ativos. Duas linhas na mesma chave = SKU repetido. */
  ativos: Map<string, ItemCatalogo[]>;
  /** Idem, para os produtos reprovados (nunca recebem foto, mas o motivo precisa nomeá-los). */
  reprovados: Map<string, ItemCatalogo[]>;
  /** Comprimentos distintos das chaves dos DOIS mapas, do maior para o menor. */
  comprimentos: number[];
  /** Tamanhos da loja já normalizados: chaves e valores de `tamanhos_sku`, sem vazio e sem repetição. */
  tamanhos: string[];
};

/** Monta o índice: 1 busca no mapa por comprimento distinto, por arquivo (não varre o catálogo). */
export function indexarCatalogo(itens: ItemCatalogo[], tamanhosSku: Record<string, string> | null): IndiceSku {
  const ativos = new Map<string, ItemCatalogo[]>();
  const reprovados = new Map<string, ItemCatalogo[]>();
  for (const item of itens) {
    const chave = chaveComparacao(item.skuCor);
    // Chave vazia casaria com qualquer nome (fatia de comprimento 0): SKU em branco não entra no índice.
    if (chave === "") continue;
    const mapa = item.reprovado ? reprovados : ativos;
    const lista = mapa.get(chave);
    if (lista) lista.push(item);
    else mapa.set(chave, [item]);
  }

  const distintos = new Set<number>();
  for (const chave of ativos.keys()) distintos.add(chave.length);
  for (const chave of reprovados.keys()) distintos.add(chave.length);
  const comprimentos = [...distintos].sort((a, b) => b - a);

  // O resto do nome pode trazer a CHAVE da grade (PPP) ou a sigla que vai no SKU (3P): vale qualquer uma.
  const tamanhos = new Set<string>();
  if (tamanhosSku) {
    for (const [chaveGrade, sigla] of Object.entries(tamanhosSku)) {
      for (const bruto of [chaveGrade, sigla]) {
        if (typeof bruto !== "string") continue; // o jsonb do banco pode trazer null
        const t = chaveComparacao(bruto);
        if (t !== "") tamanhos.add(t);
      }
    }
  }

  return { ativos, reprovados, comprimentos, tamanhos: [...tamanhos] };
}

export type ResultadoCasamento =
  | { tipo: "casou"; item: ItemCatalogo; resto: string }
  | { tipo: "sem_sku" }
  | { tipo: "ambiguo"; candidatos: ItemCatalogo[] }
  | { tipo: "sku_repetido"; itens: ItemCatalogo[] }
  | { tipo: "reprovado"; item: ItemCatalogo };

const ALNUM = /[A-Z0-9]/;

/** O que sobra depois do SKU precisa ser fim de nome, separador/símbolo ou um tamanho da loja (sozinho ou seguido de separador). */
function fronteiraValida(resto: string, tamanhos: string[]): boolean {
  if (resto === "" || !ALNUM.test(resto[0])) return true;
  return tamanhos.some((t) => resto === t || (resto.startsWith(t) && !ALNUM.test(resto[t.length])));
}

type Candidato = { chave: string; itens: ItemCatalogo[]; resto: string };

function candidatos(n: string, mapa: Map<string, ItemCatalogo[]>, ix: IndiceSku): Candidato[] {
  const out: Candidato[] = [];
  for (const L of ix.comprimentos) {
    if (L > n.length) continue;
    const chave = n.slice(0, L);
    const itens = mapa.get(chave);
    if (itens && fronteiraValida(n.slice(L), ix.tamanhos)) out.push({ chave, itens, resto: n.slice(L) });
  }
  return out;
}

/**
 * Casa um nome de arquivo com o SKU até a cor do índice.
 *  - `casou`: 1 chave, 1 item (o `resto` é o que sobrou depois do SKU, já normalizado).
 *  - `ambiguo`: 2 ou mais chaves passam na fronteira (todos os itens vêm em `candidatos`).
 *  - `sku_repetido`: 1 chave com 2 ou mais itens (SKU igual em produtos diferentes).
 *  - `reprovado`: nenhum ativo casa e há exatamente 1 reprovado (1 chave, 1 item).
 *  - `sem_sku`: nada casa (inclui SKU de etiqueta defasado e nome vazio).
 */
export function casarNomeArquivo(nomeArquivo: string, indice: IndiceSku): ResultadoCasamento {
  const n = chaveComparacao(tirarExtensaoImagem(nomeArquivo).trim());
  if (n === "") return { tipo: "sem_sku" };

  const c = candidatos(n, indice.ativos, indice);
  if (c.length === 0) {
    const r = candidatos(n, indice.reprovados, indice);
    if (r.length === 1 && r[0].itens.length === 1) return { tipo: "reprovado", item: r[0].itens[0] };
    return { tipo: "sem_sku" };
  }
  if (c.length >= 2) return { tipo: "ambiguo", candidatos: c.flatMap((x) => x.itens) };
  if (c[0].itens.length >= 2) return { tipo: "sku_repetido", itens: [...c[0].itens] };
  return { tipo: "casou", item: c[0].itens[0], resto: c[0].resto };
}
