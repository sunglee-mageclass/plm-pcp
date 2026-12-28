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
/** Quem não pode editar o Preço também cria o cadastro (a Categoria basta), mas a dica não manda digitar o que ela não pode. */
export const TEXTO_ESCOLHA_CATEGORIA_SEM_PERMISSAO_PRECO = "Escolha a Categoria: o cadastro do produto é criado no Salvar. O Preço precisa de quem pode editá-lo.";
export const textoEscolhaCategoria = (podeDigitarPreco: boolean): string => (podeDigitarPreco ? TEXTO_ESCOLHA_CATEGORIA_PARA_PRECO : TEXTO_ESCOLHA_CATEGORIA_SEM_PERMISSAO_PRECO);
/** Categoria ESCOLHIDA que não tem Grupo (cadastro de Categorias): o cadastro do produto exige Grupo e Categoria, então "escolha a Categoria" não ajudaria. Hoje só lojas de teste têm Categoria sem Grupo. */
export const TEXTO_CATEGORIA_SEM_GRUPO = "A Categoria escolhida não tem Grupo: ligue-a a um Grupo no cadastro de Categorias para o cadastro do produto ser criado.";
export type MotivoPedirCategoria = "sem_categoria" | "sem_grupo";
/** A dica de "falta o que criar o cadastro": sem Categoria no rascunho → escolher a Categoria; Categoria sem Grupo → ligar a Categoria a um Grupo. Sem a permissão de Preço, a frase do Preço muda (não manda digitar o que ela não pode). */
export function textoPedirCategoria(motivo: MotivoPedirCategoria, podeDigitarPreco: boolean): string {
  if (motivo === "sem_grupo") return podeDigitarPreco ? TEXTO_CATEGORIA_SEM_GRUPO : `${TEXTO_CATEGORIA_SEM_GRUPO} O Preço precisa de quem pode editá-lo.`;
  return textoEscolhaCategoria(podeDigitarPreco);
}
/** O Salvar leva um preço digitado, mas o cadastro não pode ser criado (sem Categoria ou sem Grupo): a tela PARA antes de chamar o servidor — nada é gravado (o `rev` não muda) e a dica diz o que fazer, sem dizer que o card foi salvo. */
export const textoNadaSalvoPedirCategoria = (motivo: MotivoPedirCategoria, podeDigitarPreco: boolean): string => `Nada foi salvo. ${textoPedirCategoria(motivo, podeDigitarPreco)}`;

/** A leitura de CONFERÊNCIA (o card já tem cadastro? a REF? a outra família?) falhou: o Salvar para, mas NÃO é falha de criar o cadastro (o card pode até já ter um). */
export const TEXTO_FALHA_CONFERIR_CADASTRO = "Não foi possível conferir o cadastro do produto — nada foi salvo. Tente de novo.";

/** O cadastro nasceu NESTE Salvar e o resto do Salvar não passou (faltou o Preço, ou outro obrigatório): a pessoa precisa saber que o cadastro já existe e que o rascunho continua na tela. */
export function textoCadastroCriadoAgora(tela: "Produto Acabado" | "Produto Importado", faltaPreco: boolean, podeDigitarPreco: boolean): string {
  if (faltaPreco && !podeDigitarPreco) return `O cadastro do ${tela} foi criado. O Preço precisa de quem pode editá-lo.`;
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
  /** O Preço trava mas o rascunho não tem Categoria (`sem_categoria`) ou a Categoria escolhida não tem Grupo (`sem_grupo`): confira que o card NÃO tem cadastro e mostre `textoPedirCategoria`. */
  | { acao: "pedir_categoria"; familia: FamiliaProduto; motivo: MotivoPedirCategoria };

/**
 * Este Salvar deve criar o cadastro ANTES (ou pedir a Categoria)? PURA. Só quando TODAS valem; qualquer dúvida = "nao" e o Salvar segue como sempre (o banco decide):
 *  • card EXISTENTE comprado (revenda/importado) e a origem SALVA é a mesma do rascunho (a troca de origem no mesmo Salvar tem outro caminho: o banco recusa `vinculo_origem`);
 *  • a prévia sabe o que o card exige (`exigidos` não nulo: config e condições carregadas) e algum campo de PREÇO é exigido E ainda não cumprido no card SALVO;
 *  • quem salva edita o Planejamento e o módulo da família está ligado (o Importado também precisa do Produto Acabado ligado, para conferir a outra família — mesma guarda da auto-criação de depois);
 *  • este Salvar NÃO grava a grade do comprado: com o cadastro criado antes, a grade do mesmo Salvar passaria a ser espelhada no produto (que nasce sem variantes) e o banco poderia recusar `grade_cor_sem_variante`.
 *    Nesse caso o Salvar segue na ordem antiga (cadastro DEPOIS do núcleo), como sempre foi;
 *  • (importado) o nome está preenchido, como na auto-criação de depois;
 *  • Categoria escolhida mas ainda não achada na lista (carregando): não decide (não dá para saber se tem Grupo).
 */
export function decidirCadastroAntesDoSalvar(i: {
  origem: string; origemSalva: string | null | undefined;
  exigidos: readonly string[] | null; condSalva: Record<string, boolean> | null | undefined;
  gravaGrade: boolean;
  grupoId: string | null | undefined; categoriaId: string | null | undefined; nome: string | null | undefined;
  /** A Categoria do rascunho foi ACHADA na lista de Categorias da tela (com ela vem o Grupo). Lista ainda carregando = false: a tela não sabe se a Categoria tem Grupo e não decide. */
  categoriaConhecida: boolean;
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
  if (!i.categoriaId) return { acao: "pedir_categoria", familia, motivo: "sem_categoria" };
  if (!i.categoriaConhecida) return NAO;
  if (!i.grupoId) return { acao: "pedir_categoria", familia, motivo: "sem_grupo" };
  return { acao: "criar", familia, grupoId: i.grupoId, categoriaId: i.categoriaId };
}

/**
 * Depois de `criar_produto_no_card` o card tem que estar EXATAMENTE como a criação o deixaria; senão alguém gravou o card no meio e o Salvar não pode seguir por cima (P0409 de verdade, a tela relê, junta e tenta de novo).
 * Duas condições, as duas obrigatórias (devolve o `rev` relido, que o Salvar usa como base; `null` = não aceita):
 *  (a) a REF do card é a REF do produto criado (as duas preenchidas e iguais): o vínculo copia a REF do produto para o card sem REF; card que já tinha REF recebeu o produto com a MESMA REF. REF diferente = outra pessoa gravou a REF
 *      do card entre a leitura dela e a criação (o "+1" dela se passaria pelo da criação), ou o vínculo NÃO copiou (REF travada pela Integração, `enviado_cad`): nos dois a conta de `rev` sozinha ficaria cega;
 *  (b) o `rev` é o esperado para o caso: criar sobe o `rev` SÓ quando o vínculo escreve a REF no card (card SEM REF: +1; card que JÁ tinha REF: +0) — medido no banco em `tests/integration/obrig-comprado-sem-cadastro-sem-categoria.test.ts`.
 * Sugestão para depois do Deploy E (mexe no banco): `criar_produto_no_card` devolver o `rev` novo e usar a REF do card dentro da própria transação.
 */
export function conferirCardDepoisDeCriarCadastro(i: {
  revCongelado: number | null; revRelido: number | null; cardTinhaRef: boolean; refCard: string | null | undefined; refProduto: string | null | undefined;
}): number | null {
  if (i.revCongelado === null || i.revRelido === null) return null;
  const refCard = (i.refCard ?? "").trim();
  const refProduto = (i.refProduto ?? "").trim();
  if (refCard === "" || refProduto === "" || refCard !== refProduto) return null;
  return i.revRelido === i.revCongelado + (i.cardTinhaRef ? 0 : 1) ? i.revRelido : null;
}

/** Marca o erro com a etapa em que o Salvar parou (o `onError` da tela escolhe o texto por ela). Devolve o mesmo erro. */
export function marcarEtapa(e: unknown, etapa: "cadastro" | "cadastro-leitura"): unknown {
  if (e && typeof e === "object") (e as { etapaFalha?: string }).etapaFalha = etapa;
  return e;
}

/** O produto da família já existe para este card? Leitura com erro LANÇA (nunca vira "não tem" e cria um 2º espelho). */
export async function compradoTemCadastro(familia: FamiliaProduto, modeloId: string): Promise<boolean> {
  const { data, error } = await (supabase.from((familia === "acabado" ? "produtos_acabados" : "produtos_importados") as any) as any).select("id").eq("modelo_id", modeloId).maybeSingle();
  if (error) throw error;
  return !!data;
}

/** O `rev` e a REF do card (UMA consulta) e a REF do produto criado, lidos DEPOIS da criação (leitura fresca). Erro lança; produto ou card que não vêm = campos nulos (quem chama não aceita). */
export async function lerCardEProdutoDepoisDeCriar(familia: FamiliaProduto, modeloId: string): Promise<{ rev: number | null; refCard: string | null; refProduto: string | null }> {
  const [card, produto] = await Promise.all([
    (supabase.from("modelos") as any).select("rev, ref").eq("id", modeloId).maybeSingle(),
    (supabase.from((familia === "acabado" ? "produtos_acabados" : "produtos_importados") as any) as any).select("ref").eq("modelo_id", modeloId).maybeSingle(),
  ]);
  if (card.error) throw card.error;
  if (produto.error) throw produto.error;
  const c = card.data as { rev?: unknown; ref?: unknown } | null;
  const p = produto.data as { ref?: unknown } | null;
  return {
    rev: typeof c?.rev === "number" ? c.rev : null,
    refCard: typeof c?.ref === "string" ? c.ref : null,
    refProduto: typeof p?.ref === "string" ? p.ref : null,
  };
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
  // as 2 leituras de conferência marcam a etapa `cadastro-leitura` (o texto da tela é "não foi possível CONFERIR"); só a RPC marca `cadastro` ("não foi possível CRIAR")
  let refDoCard: string | undefined;
  try {
    if (await outraFamiliaTemProduto(i.familia, i.modeloId)) return { resultado: "outra_familia" };
    refDoCard = await lerRefDoCard(i.modeloId);
  } catch (e) { throw marcarEtapa(e, "cadastro-leitura"); }
  try {
    await criarProdutoNoCard(i.familia, i.modeloId, dadosDoCadastro(i.d, i.grupoId, refDoCard || i.refDigitada || null));
  } catch (e) { throw marcarEtapa(e, "cadastro"); }
  return { resultado: "criado", refDoCard: refDoCard || null, refDigitada: i.refDigitada };
}
