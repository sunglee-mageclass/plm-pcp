/**
 * CAMPOS OBRIGATÓRIOS EM 2 NÍVEIS (Deploy E, item a, Task 10, PARTE II) — a PRÉVIA do Salvar do Produto Acabado e do Produto Importado. PURO: zero React, zero Supabase.
 *
 * ⚠️ É uma PRÉVIA, não a regra: quem decide é SEMPRE o banco (`_obrig_antes`/`_obrig_depois` em `salvar_produto_acabado`/`salvar_produto_importado`, migration 995500). A prévia só poupa
 * a ida ao servidor e deixa o rascunho intacto. NUNCA pode ser mais apertada que o banco (regra global das prévias): na dúvida devolve `[]` e o banco julga.
 *
 *  • `rascunho` = o `_dados` que o Salvar do produto VAI mandar (depois da trava da Integração, do `markupsParaLote` e dos valores da OC), com as colunas do PRODUTO como chave;
 *    `base` = as colunas do produto no servidor (a última leitura confiável). Chave ausente no `rascunho` (`linha_id`, `tamanho_tipo`) = "não mudou", como o `_dados ? 'chave'` do servidor.
 *  • Só entram as chaves que o catálogo conhece (`pa:*`/`pi:*` de `OBRIG_UNIDADES`) — o banco só fotografa essas (`_obrig_retrato`) — comparadas COMO o retrato as normaliza
 *    (texto aparado, `''`/`0`/`[]`/`{}` = vazio).
 *  • Decisão por unidade (como a prévia da ficha, `obrigatorios-ficha.ts`): a condição só é recalculada pelo rascunho quando a unidade dela MUDOU neste Salvar; senão vale a `cond` salva.
 *    O que o Salvar do produto de fato preenche no card (seção 7.4): no Acabado, Categoria, Subcategoria 1 e 2, Linha, Fornecedor e Foto do Modelo; no Importado, Linha, Fornecedor e Foto do Modelo.
 *    Preço para venda e Preço de atacado são INDETERMINADAS: o servidor recalcula o preço do card na mesma chamada, então uma unidade de preço mudada conta como cumprida e o banco decide.
 *  • PREÇO FIXO do Acabado: NÃO vai no `_dados` do lote; vai no `_preco` de `salvar_produto_acabado_com_preco` e grava ANTES do julgamento, na mesma transação (Task 10A). Para o banco ele nunca é unidade mudada pelo lote
 *    e, não-nulo, cumpre a condição de preço do canal: a cola do Acabado (`produto-acabado/obrigatorios-pa.ts`) o conta pela `cond` e pela base, sem pôr chave de preço no `rascunho`. No Importado o preço fixo JÁ vai no `_dados` e conta.
 *  • Espelho categoria→grupo: o grupo acompanha a categoria; com a categoria do Acabado mudada junto, `pa:grupo_id` não é "outra mudança" (o conferente do banco faz o mesmo desconto).
 *  • Coleção, Subcoleção e Lançamento (e, no Importado, Categoria e Subcategorias) são "outra mudança" nesta tela, igual ao banco.
 */
import { RecusaEsperadaError } from "@/lib/categoria-card-produto";
import { OBRIG_CALCULADAS_NO_SERVIDOR, OBRIG_ROTULO, OBRIG_UNIDADES, condicoesDaUnidade } from "./catalogo";
import { faltasDoErro, rotulosDasFaltas } from "./erro";
import { veredito } from "./regra";

export type TipoProduto = "pa" | "pi";

const temPropria = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
const ehObjeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** O valor como `_obrig_retrato` o normaliza: texto aparado, `''`/`0`/lista vazia/objeto vazio = vazio (`null`); objeto com as chaves em ordem. */
function canon(v: unknown): unknown {
  if (v === undefined || v === null) return null;
  if (typeof v === "string") {
    const t = v.trim();
    return t === "" ? null : t;
  }
  if (typeof v === "number") return v === 0 || Number.isNaN(v) ? null : v;
  if (Array.isArray(v)) return v.length === 0 ? null : v.map((x) => (ehObjeto(x) || Array.isArray(x) ? canonInterno(x) : x));
  if (ehObjeto(v)) return Object.keys(v).length === 0 ? null : canonInterno(v);
  return v;
}
/** Dentro de um objeto/lista o banco compara o JSON como está (zero interno é valor): só ordena as chaves. */
function canonInterno(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonInterno);
  if (ehObjeto(v)) return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonInterno(v[k])]));
  return v;
}
const igual = (a: unknown, b: unknown): boolean => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
const preenchido = (v: unknown): boolean => canon(v) !== null;

// ── variantes (a cor, o apelido, o peso, a quantidade e a distribuição de cada linha — o que o retrato do banco fotografa) ───────────────────────────────
export type VarianteLike = {
  ordem?: number | string | null;
  cor_id?: string | null;
  cor_apelido_id?: string | null;
  peso?: number | string | null;
  qtd?: number | string | null;
  distribuicao?: unknown;
};

function projetarVariantes(vs: readonly VarianteLike[], deBase: readonly VarianteLike[]): unknown[] {
  const baseDaOrdem = new Map(deBase.map((b) => [Number(b.ordem), b]));
  return [...vs]
    .map((v) => {
      // distribuição ausente no rascunho = o servidor MANTÉM a que a variante já tinha
      const dist = v.distribuicao !== undefined ? v.distribuicao : baseDaOrdem.get(Number(v.ordem))?.distribuicao;
      return [Number(v.ordem) || 0, v.cor_id ?? null, v.cor_apelido_id ?? null, Number(v.peso) || 0, Number(v.qtd) || 0, canon(dist)];
    })
    .sort((a, b) => (a[0] as number) - (b[0] as number) || String(a[1]).localeCompare(String(b[1])));
}

/** As variantes do rascunho diferem das do servidor (para o banco)? Na dúvida (listas ilegíveis) `false`: a prévia não aperta. */
export function variantesMudaram(rascunho: readonly VarianteLike[] | null | undefined, base: readonly VarianteLike[] | null | undefined): boolean {
  if (!Array.isArray(rascunho) || !Array.isArray(base)) return false;
  return JSON.stringify(projetarVariantes(rascunho, base)) !== JSON.stringify(projetarVariantes(base, base));
}

const TAB_VARIANTES: Record<TipoProduto, string> = { pa: "tab:produto_acabado_variantes", pi: "tab:produto_importado_variantes" };

/**
 * As unidades de dado que ESTE Salvar do produto muda: `pa:<coluna>`/`pi:<coluna>` das chaves do `rascunho` (o `_dados`) que diferem da `base`, mais a tabela das variantes quando elas mudaram.
 * Só conta a chave que o catálogo conhece. Sem desconto de unidade que o banco não fotografa (`qtd_total`, `ref`, `status`, etapas).
 */
export function unidadesDoProduto(tipo: TipoProduto, rascunho: Record<string, unknown>, base: Record<string, unknown>, variantesMudaramNoSalvar: boolean): string[] {
  const r = ehObjeto(rascunho) ? rascunho : {};
  const b = ehObjeto(base) ? base : {};
  const out = new Set<string>();
  for (const k of Object.keys(r)) {
    const u = `${tipo}:${k}`;
    if (!temPropria(OBRIG_UNIDADES, u)) continue;
    if (!igual(r[k], b[k])) out.add(u);
  }
  // o grupo acompanha a categoria (o conferente do banco desconta o grupo quando a categoria do card muda na mesma chamada)
  if (tipo === "pa" && out.has("pa:categoria_id")) out.delete("pa:grupo_id");
  if (variantesMudaramNoSalvar) out.add(TAB_VARIANTES[tipo]);
  return [...out].sort();
}

/**
 * As condições que o Salvar do produto PREENCHE no card, por tipo: `condição → [coluna do produto, o que acontece ao esvaziar]`.
 * `vazio-falso`: o card recebe o vazio (a condição passa a falsa); `vazio-mantem`: o card guarda o que tinha (a foto apagada no produto NÃO apaga a do card — `_sync_foto_modelo_do_produto`).
 */
const DECIDE: Record<TipoProduto, Record<string, { coluna: string; vazio: "falso" | "mantem" }>> = {
  pa: {
    categoria_definida: { coluna: "categoria_id", vazio: "falso" },
    subcategoria1_definida: { coluna: "subcategoria1_id", vazio: "falso" },
    subcategoria2_definida: { coluna: "subcategoria2_id", vazio: "falso" },
    linha_definida: { coluna: "linha_id", vazio: "falso" },
    fornecedor_definido: { coluna: "empresa_id", vazio: "falso" },
    anexo_modelo: { coluna: "foto_url", vazio: "mantem" },
  },
  pi: {
    linha_definida: { coluna: "linha_id", vazio: "falso" },
    fornecedor_definido: { coluna: "empresa_id", vazio: "falso" },
    anexo_modelo: { coluna: "foto_url", vazio: "mantem" },
  },
};

/** As condições de PREÇO (indeterminadas): o servidor recalcula o preço do card na mesma chamada. */
const COND_PRECO: readonly string[] = ["preco_venda_preenchido", "preco_atacado_preenchido"];

/**
 * A prévia do Salvar de UM produto: os campos exigidos do card que ficariam vazios e RECUSAM a gravação (na ordem do catálogo). `[]` = pode enviar.
 * `exigidos` = `exigidosNaPosicao` com `posicaoParaObrig` do card (produto SEM card ou fora do kanban: `[]`); `cond` = o estado SALVO do card (`avaliar_condicoes_kanban`).
 * A regra 3 vale (`veredito(…, true)`): preencher/corrigir um obrigatório grava mesmo com outro vazio.
 */
export function previaProduto(i: {
  tipo: TipoProduto;
  exigidos: string[];
  cond: Record<string, boolean>;
  rascunho: Record<string, unknown>;
  base: Record<string, unknown>;
  variantesMudaram: boolean;
}): string[] {
  if (!i.exigidos || i.exigidos.length === 0) return [];
  const unidades = unidadesDoProduto(i.tipo, i.rascunho, i.base, i.variantesMudaram);
  const depois: Record<string, boolean> = { ...(ehObjeto(i.cond) ? i.cond : {}) };
  const r = ehObjeto(i.rascunho) ? i.rascunho : {};
  for (const [c, d] of Object.entries(DECIDE[i.tipo])) {
    if (!unidades.includes(`${i.tipo}:${d.coluna}`)) continue; // a unidade não mudou: vale a condição salva
    if (preenchido(r[d.coluna])) depois[c] = true;
    else if (d.vazio === "falso") depois[c] = false;
  }
  for (const c of COND_PRECO) {
    if (unidades.some((u) => condicoesDaUnidade(u).includes(c))) depois[c] = true; // indeterminada: cumprida, o banco decide
  }
  // As 4 da Integração (999600: REF / SKU, Preço de custo, Cor base, Cor apelido) o SERVIDOR calcula: mexeu numa unidade delas neste Salvar (as variantes, "Tamanho em", o valor do produto), a tela não sabe o resultado
  // e conta como cumprida; o banco decide (Regra 12). Sem unidade mexida vale a `cond` salva (lida do servidor).
  for (const c of OBRIG_CALCULADAS_NO_SERVIDOR) {
    if (unidades.some((u) => condicoesDaUnidade(u).includes(c))) depois[c] = true;
  }
  return veredito(i.exigidos, depois, unidades, true);
}

// ── o aviso e o erro do produto bloqueado ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Os campos que o Salvar do produto preenche (a pessoa resolve na própria tela); os outros só se preenchem no card do Planejamento. */
const CAMPOS_NO_PRODUTO: Record<TipoProduto, ReadonlySet<string>> = {
  // Cor base e Cor apelido do produto comprado moram nas VARIANTES do próprio Sheet do produto (999600): a pessoa as resolve aqui, não no card
  pa: new Set(["categoria_definida", "subcategoria1_definida", "subcategoria2_definida", "linha_definida", "fornecedor_definido", "anexo_modelo", ...COND_PRECO, "cor_base_definida", "cor_apelido_definida"]),
  pi: new Set(["linha_definida", "fornecedor_definido", "anexo_modelo", ...COND_PRECO, "cor_base_definida", "cor_apelido_definida"]),
};

/** Separa as faltas: `aqui` = a pessoa preenche neste Sheet; `noCard` = só se preenche no Sheet do card do produto. Ordem recebida. */
export function separarFaltas(tipo: TipoProduto, chaves: readonly string[]): { aqui: string[]; noCard: string[] } {
  const aqui: string[] = [];
  const noCard: string[] = [];
  for (const k of chaves) (CAMPOS_NO_PRODUTO[tipo].has(k) ? aqui : noCard).push(k);
  return { aqui, noCard };
}

/** As linhas do aviso (`AvisoObrigatorios`: `titulo` + chaves) de UM produto bloqueado. Sem faltas, nada. */
export function linhasDoAvisoProduto(tipo: TipoProduto, nome: string, chaves: readonly string[]): { titulo: string; faltam: string[] }[] {
  const { aqui, noCard } = separarFaltas(tipo, chaves);
  const quem = nome.trim() === "" ? "Produto" : `"${nome.trim()}"`;
  const out: { titulo: string; faltam: string[] }[] = [];
  if (aqui.length > 0) out.push({ titulo: `${quem}: para salvar, preencha`, faltam: aqui });
  if (noCard.length > 0) out.push({ titulo: `${quem}: para salvar, preencha no card do produto`, faltam: noCard });
  return out;
}

/** O texto de uma frase só (toast e erro): "Para salvar "Camisa", preencha: Linha. Preencha no card do produto: NCM." */
export function textoProdutoBloqueado(tipo: TipoProduto, nome: string, chaves: readonly string[]): string {
  const { aqui, noCard } = separarFaltas(tipo, chaves);
  const quem = nome.trim() === "" ? "o produto" : `"${nome.trim()}"`;
  const partes: string[] = [];
  if (aqui.length > 0) partes.push(`Para salvar ${quem}, preencha: ${rotulosDasFaltas(aqui).join(", ")}.`);
  if (noCard.length > 0) partes.push(`${aqui.length > 0 ? "Preencha" : `Para salvar ${quem}, preencha`} no card do produto: ${rotulosDasFaltas(noCard).join(", ")}.`);
  return partes.join(" ");
}

/**
 * O Salvar do produto NÃO foi ao servidor (prévia) ou o banco o recusou por obrigatório: o produto fica como "editado" e o aviso mostra os campos. NÃO é falha do lote
 * (não cai no toast genérico nem em "Produtos salvos."): o Salvar em lote conta esses produtos à parte (como o P0409).
 * É uma recusa ESPERADA (`RecusaEsperadaError`, como `ServicoSumiuError`): o texto já é o final em PT e `mensagemErro` o devolve direto, sem `console.error` em DEV.
 */
export class ProdutoFaltamObrigatoriosError extends RecusaEsperadaError {
  readonly faltamObrigatorios = true;
  constructor(readonly tipo: TipoProduto, readonly produtoId: string, readonly nome: string, readonly faltam: string[], readonly origem: "previa" | "banco") {
    super(textoProdutoBloqueado(tipo, nome, faltam));
    this.name = "ProdutoFaltamObrigatoriosError";
  }
}
export const ehProdutoFaltamObrigatorios = (e: unknown): e is ProdutoFaltamObrigatoriosError => e instanceof ProdutoFaltamObrigatoriosError;

/**
 * O texto do toast do assistente "Fazer pedido" quando o produto com edição pendente não pôde ser salvo antes do pedido. A recusa por obrigatório já traz o NOME do produto
 * ("Para salvar "X", preencha: …"): sai sozinha, sem repeti-lo na frente. `textoDaCausa` = o texto de sempre da causa (`mensagemErro`).
 */
export function textoFalhaSalvarAntesDoPedido(nome: string, causa: unknown, textoDaCausa: string): string {
  return ehProdutoFaltamObrigatorios(causa) ? causa.message : `${nome}: ${textoDaCausa}`;
}

/**
 * A recusa do BANCO no Salvar do produto → as chaves dos campos que faltam (só o tipo "salvar"). Do PRÓPRIO card; se ele não estiver na lista (o servidor corta em 40 itens), as de todos.
 * `null` = não é recusa por obrigatório (inclui o P0409 e qualquer outro P0001).
 */
export function faltasDaRecusaDoProduto(e: unknown, modeloId: string | null | undefined): string[] | null {
  const f = faltasDoErro(e);
  if (!f || f.tipo !== "salvar") return null;
  const dele = modeloId && temPropria(f.porCard, modeloId) ? f.porCard[modeloId] : null;
  return [...new Set(dele ?? Object.values(f.porCard).flat())];
}

/**
 * A M.O. do cartão do produto recusada por obrigatório → "Para salvar nesta etapa, preencha no card do produto: NCM, Categoria." (a M.O. não preenche nenhum desses campos: a pessoa resolve no
 * Sheet do card). `null` = não é essa recusa (o erro segue o texto de sempre). O rascunho da M.O. fica intacto.
 */
export function textoMoRecusada(e: unknown): string | null {
  const f = faltasDoErro(e);
  if (!f || f.tipo !== "salvar") return null;
  const chaves = [...new Set(Object.values(f.porCard).flat())];
  if (chaves.length === 0) return null;
  return `Para salvar nesta etapa, preencha no card do produto: ${rotulosDasFaltas(chaves).join(", ")}.`;
}

/** O rótulo de um campo (a própria chave se o catálogo não o conhece). */
export const rotuloObrig = (k: string): string => OBRIG_ROTULO.get(k) ?? k;
