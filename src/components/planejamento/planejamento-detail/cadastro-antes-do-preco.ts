// Deploy E (a) × (9B) — CORREÇÃO 2 da revisão final: card COMPRADO (Produto Acabado = revenda, Produto Importado) SEM cadastro do produto, com o PREÇO exigido na coluna do card e ainda vazio.
// O que o banco faz nesse caso (provado em `tests/integration/obrig-comprado-sem-cadastro-sem-categoria.test.ts`): `salvar_card_comprado_com_preco` recusa `card_sem_produto_comprado`; o caminho de volta (núcleo
// sem `_preco`) é recusado por `obrigatorios_faltando … preco_venda_preenchido`; e a auto-criação do cadastro, que só roda DEPOIS do núcleo, nunca era alcançada. A pessoa via "preencha: Preço" e não saía.
// A saída, só na tela (o banco não muda): quando o Preço é o que trava, o Salvar CRIA O CADASTRO ANTES (com o grupo e a Categoria do RASCUNHO, o mesmo `criar_produto_no_card` do botão e da auto-criação) e então segue
// o caminho de sempre, com preço. Esta página tem só a decisão (PURA, testada em `tests/unit/cadastro-antes-do-preco.test.ts`) e as leituras/criação; a ordem das chamadas está em `usePlanejamentoSave.ts`.
import { supabase } from "@/integrations/supabase/client";
import { lerRefDoCard } from "./ref-do-card";
import { criarProdutoNoCard, outraFamiliaTemProduto, type FamiliaProduto } from "./produto-sem-card";

/** As condições de PREÇO (varejo e atacado) do catálogo de obrigatórios: o que o Salvar do card comprado só cumpre depois de existir o cadastro do produto. */
export const CHAVES_PRECO_COMPRADO: readonly string[] = ["preco_venda_preenchido", "preco_atacado_preenchido"];

/** Sem Categoria no rascunho a tela não tem como criar o cadastro: a recusa "falta Preço" diz o que fazer (a Categoria do rascunho é a que o cadastro usa). */
export const TEXTO_ESCOLHA_CATEGORIA_PARA_PRECO = "Para gravar o preço, escolha a Categoria: o cadastro do produto é criado no Salvar.";

/** O cadastro nasceu NESTE Salvar e o resto do Salvar não passou (faltou o Preço, ou outro obrigatório): a pessoa precisa saber que o cadastro já existe e que o rascunho continua na tela. */
export function textoCadastroCriadoAgora(tela: "Produto Acabado" | "Produto Importado", faltaPreco: boolean): string {
  return `O cadastro do ${tela} foi criado.${faltaPreco ? " Agora digite o Preço e salve de novo." : " Confira o que falta e salve de novo."}`;
}

/** A recusa leva algum campo de preço? (o aviso só ganha a dica do cadastro quando a falta é o Preço). */
export function faltaPreco(chaves: readonly string[]): boolean {
  return chaves.some((k) => CHAVES_PRECO_COMPRADO.includes(k));
}

export type DecisaoCadastroAntes =
  | { acao: "nao" }
  /** Grupo e Categoria no rascunho: confira que o card NÃO tem cadastro (leitura fresca) e crie. */
  | { acao: "criar"; familia: FamiliaProduto; grupoId: string; categoriaId: string }
  /** O Preço trava mas o rascunho não tem grupo/Categoria: confira que o card NÃO tem cadastro e mostre `TEXTO_ESCOLHA_CATEGORIA_PARA_PRECO`. */
  | { acao: "pedir_categoria"; familia: FamiliaProduto };

/**
 * Este Salvar deve criar o cadastro ANTES (ou pedir a Categoria)? PURA. Só quando TODAS valem; qualquer dúvida = "nao" e o Salvar segue como sempre (o banco decide):
 *  • card EXISTENTE comprado (revenda/importado) e a origem SALVA é a mesma do rascunho (a troca de origem no mesmo Salvar tem outro caminho: o banco recusa `vinculo_origem`);
 *  • a prévia sabe o que o card exige (`exigidos` não nulo: config e condições carregadas) e algum campo de PREÇO é exigido E ainda não cumprido no card SALVO;
 *  • quem salva edita o Planejamento e o módulo da família está ligado (o Importado também precisa do Produto Acabado ligado, para conferir a outra família — mesma guarda da auto-criação de depois);
 *  • este Salvar NÃO grava a grade do comprado: com o cadastro criado antes, a grade do mesmo Salvar passaria a ser espelhada no produto (que nasce sem variantes) e o banco poderia recusar `grade_cor_sem_variante`.
 *    Nesse caso o Salvar segue na ordem antiga (cadastro DEPOIS do núcleo), como sempre foi;
 *  • (importado) o nome está preenchido, como na auto-criação de depois.
 */
export function decidirCadastroAntesDoSalvar(i: {
  origem: string; origemSalva: string | null | undefined;
  exigidos: readonly string[] | null; condSalva: Record<string, boolean> | null | undefined;
  gravaGrade: boolean;
  grupoId: string | null | undefined; categoriaId: string | null | undefined; nome: string | null | undefined;
  paOn: boolean; piOn: boolean; podeEditarPlanejamento: boolean;
}): DecisaoCadastroAntes {
  const NAO: DecisaoCadastroAntes = { acao: "nao" };
  if (i.origem !== "revenda" && i.origem !== "importado") return NAO;
  if (i.origemSalva !== i.origem) return NAO;
  if (!i.podeEditarPlanejamento || i.gravaGrade || !i.exigidos) return NAO;
  const familia: FamiliaProduto = i.origem === "revenda" ? "acabado" : "importado";
  if (familia === "acabado" ? !i.paOn : !(i.piOn && i.paOn)) return NAO;
  if (familia === "importado" && !(i.nome ?? "").trim()) return NAO;
  const cond = i.condSalva ?? {};
  const precoTrava = i.exigidos.some((k) => CHAVES_PRECO_COMPRADO.includes(k) && cond[k] !== true);
  if (!precoTrava) return NAO;
  return i.grupoId && i.categoriaId ? { acao: "criar", familia, grupoId: i.grupoId, categoriaId: i.categoriaId } : { acao: "pedir_categoria", familia };
}

/**
 * Criar o cadastro SOBE o `rev` do card SÓ quando o vínculo escreve a REF no card (card SEM REF: +1, com a REF gerada pelo produto ou a digitada; card que JÁ tinha REF: +0) — medido no banco em
 * `tests/integration/obrig-comprado-sem-cadastro-sem-categoria.test.ts` ("nova_ordem_da_tela", nos 3 casos). O Salvar que segue precisa do `rev` de DEPOIS da criação, senão o banco dá P0409. Só se aceita o `rev` relido quando
 * é EXATAMENTE o esperado para o caso (`cardTinhaRef` = o card já tinha REF quando o cadastro foi criado: congelado + 0; senão congelado + 1). Qualquer outro valor — inclusive o "+1" de uma gravação de OUTRA pessoa no meio,
 * que não pode passar por o incremento da própria criação — vira `null` = P0409 de verdade (a tela relê, junta e tenta de novo). Sugestão para depois (fora desta rodada, mexe no banco): a RPC devolver o `rev` novo.
 */
export function revDepoisDeCriarCadastro(revCongelado: number | null, revRelido: number | null, cardTinhaRef: boolean): number | null {
  if (revCongelado === null || revRelido === null) return null;
  return revRelido === revCongelado + (cardTinhaRef ? 0 : 1) ? revRelido : null;
}

/** O produto da família já existe para este card? Leitura com erro LANÇA (nunca vira "não tem" e cria um 2º espelho). */
export async function compradoTemCadastro(familia: FamiliaProduto, modeloId: string): Promise<boolean> {
  const { data, error } = await (supabase.from((familia === "acabado" ? "produtos_acabados" : "produtos_importados") as any) as any).select("id").eq("modelo_id", modeloId).maybeSingle();
  if (error) throw error;
  return !!data;
}

/** O `rev` de agora do card (leitura fresca). Erro lança. */
export async function lerRevDoCard(modeloId: string): Promise<number | null> {
  const { data, error } = await (supabase.from("modelos") as any).select("rev").eq("id", modeloId).single();
  if (error) throw error;
  const rev = (data as { rev?: unknown } | null)?.rev;
  return typeof rev === "number" ? rev : null;
}

/** O que a tela manda em `criar_produto_no_card` (a auto-criação do Salvar e o botão "Criar produto acabado" usam estes mesmos campos). `ref` só quando há uma. */
export function dadosDoCadastro(
  d: { nome: string; categoria_principal_id: string | null; subcategoria1_id: string | null; subcategoria2_id: string | null; colecao_id: string | null; subcolecao?: string | null; semana?: string | null },
  grupoId: string,
  ref: string | null,
): Record<string, unknown> {
  return {
    nome: d.nome,
    ...(ref ? { ref } : {}),
    grupo_id: grupoId,
    categoria_id: d.categoria_principal_id,
    subcategoria1_id: d.subcategoria1_id,
    subcategoria2_id: d.subcategoria2_id,
    colecao_id: d.colecao_id,
    subcolecao: d.subcolecao || null,
    semana: d.semana || null,
  };
}

/**
 * Cria o cadastro do card (a mesma `criar_produto_no_card` do botão e da auto-criação). Antes: o card já tem produto da outra família? então NÃO cria (devolve `"outra_familia"`; a auto-criação de depois avisa o texto de sempre).
 * A REF: a que o card já tem; sem ela, a que a pessoa digitou no rascunho (`refDigitada`, só quando o campo está editável); sem nenhuma, o produto gera a dele e o vínculo a copia para o card.
 * Qualquer erro SOBE como veio (leitura da REF, da outra família, a própria RPC): quem chama para e mostra.
 */
export async function criarCadastroAntesDoSalvar(i: {
  familia: FamiliaProduto; modeloId: string; grupoId: string;
  d: Parameters<typeof dadosDoCadastro>[0]; refDigitada: string;
}): Promise<{ resultado: "criado"; refDoCard: string | null; refDigitada: string } | { resultado: "outra_familia" }> {
  if (await outraFamiliaTemProduto(i.familia, i.modeloId)) return { resultado: "outra_familia" };
  const refDoCard = await lerRefDoCard(i.modeloId);
  await criarProdutoNoCard(i.familia, i.modeloId, dadosDoCadastro(i.d, i.grupoId, refDoCard || i.refDigitada || null));
  return { resultado: "criado", refDoCard: refDoCard || null, refDigitada: i.refDigitada };
}
