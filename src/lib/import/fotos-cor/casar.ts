// Casamento puro nome-de-arquivo → SKU até a cor (Importar fotos por cor). Sem rede, sem tela.
//
// Regra B' (decisão 1, plano 2026-12-09-importar-fotos-por-cor.md, seção "Regra do casamento"):
// o nome do arquivo casa com um SKU quando ele COMEÇA pelo SKU e o que sobra depois (o "resto") é
//   - vazio (o nome é o SKU), ou
//   - começa por um separador / símbolo (fim do nome: `-P`, `_M`, ` (1)`, ` copia`), ou
//   - é um tamanho da loja, sozinho ou seguido de separador (`P`, `3P`, `40`, `PPP-final`).
// Se só um comprimento de SKU passa na fronteira, ele casa (`...AZ042M` vira REF+COR+APEL, não REF+COR);
// se dois passam ao mesmo tempo, é ambíguo e nunca decidimos sozinhos. Os SKUs dos produtos reprovados
// entram na MESMA conta: um ativo que é prefixo do SKU de um reprovado vira ambíguo, não foto no produto
// ativo. Cauda colada que não é tamanho (`P2`, `final`) fica de fora de propósito: é o custo conhecido
// de B' (nunca cai em outro produto).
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
 * Tira a extensão apenas se for de imagem (sem diferenciar caixa). `REF.AZ` e `AZ.M` não são imagem e ficam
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
    .replace(/[\u0300-\u036f]/g, "")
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
export function indexarCatalogo(
  itens: ItemCatalogo[],
  tamanhosSku: Record<string, string> | null,
): IndiceSku {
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
    if (itens && fronteiraValida(n.slice(L), ix.tamanhos))
      out.push({ chave, itens, resto: n.slice(L) });
  }
  return out;
}

/**
 * Casa um nome de arquivo com o SKU até a cor do índice. Ativos e reprovados entram NUMA passada só:
 * um SKU ativo que é prefixo do SKU de um reprovado (`REF-AZ` × `REF-AZ-042`) não pode levar a foto calado.
 * A mesma chave nos dois mapas (ativo v2 + reprovado v1 com o mesmo SKU) conta UMA vez, e o ativo prevalece:
 * o reprovado nunca recebe foto.
 *  - `sem_sku`: nenhuma chave passa na fronteira (inclui SKU de etiqueta defasado e nome vazio).
 *  - `ambiguo`: 2 ou mais chaves distintas passam, ativas ou reprovadas (todos os itens vêm em `candidatos`).
 *  - exatamente 1 chave, com item ativo:
 *    `sku_repetido` (2 ou mais itens ativos, SKU igual em produtos diferentes) ou `casou` (o `resto` é o que
 *    sobrou depois do SKU, já normalizado).
 *  - exatamente 1 chave, só de reprovados: `reprovado` (com 2 ou mais reprovados no mesmo SKU, o 1º).
 */
export function casarNomeArquivo(nomeArquivo: string, indice: IndiceSku): ResultadoCasamento {
  const n = chaveComparacao(tirarExtensaoImagem(nomeArquivo).trim());
  if (n === "") return { tipo: "sem_sku" };

  const ativos = candidatos(n, indice.ativos, indice);
  const reprovados = candidatos(n, indice.reprovados, indice);

  const chaves = new Set<string>();
  for (const c of ativos) chaves.add(c.chave);
  for (const c of reprovados) chaves.add(c.chave);

  if (chaves.size === 0) return { tipo: "sem_sku" };
  if (chaves.size >= 2) {
    // Do SKU mais comprido para o mais curto; na mesma chave, os ativos antes dos reprovados (ordenação estável).
    const todos = [...ativos, ...reprovados].sort((a, b) => b.chave.length - a.chave.length);
    return { tipo: "ambiguo", candidatos: todos.flatMap((x) => x.itens) };
  }

  if (ativos.length === 1) {
    const { itens, resto } = ativos[0];
    if (itens.length >= 2) return { tipo: "sku_repetido", itens: [...itens] };
    return { tipo: "casou", item: itens[0], resto };
  }
  return { tipo: "reprovado", item: reprovados[0].itens[0] };
}
