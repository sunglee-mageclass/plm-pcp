// Duplicar um card do Planejamento como NOVA VERSÃO da família — o corpo que antes morava no `mutationFn` do Sheet
// (`PlanejamentoDetail.tsx`), agora compartilhado: o Sheet (botão Duplicar) e o Mural (vaga que vira "card branco") chamam a MESMA lib.
//
// O que o Duplicar faz (inalterado — F3 decisão #9, F5 BOM completo):
//   • cabeçalho = `camposParaDuplicar(draft)`: herda Planejamento + tecidos + Obs. Gerais + Descrição + Molde; NÃO herda REF (a nova versão
//     gera a própria ao chegar ao Desenvolvimento — invariante #11), lacrado, título da página nem preço anterior; os campos do Dev nascem vazios;
//   • `modelo_base_id` = RAIZ da família (o card aberto, ou o que ele já aponta); `versao` = maior versão da família + 1;
//   • `status_planejamento = "em_planejamento"`, `data_lancamento_real = null`;
//   • BOM completo por `buscarModeloParaCopia` (leitura) + `gravarBomCompletoDuplicado` (grava no card novo, atômico). Comprado
//     (revenda/importado) não tem BOM manufaturado: só a lista de tecidos.
//
// SEM `destino` (Sheet): `data_lancamento = null` e coleção/subcoleção/semana do original, como sempre.
// COM `destino` (Mural): os 5 campos do destino SUBSTITUEM os do original, exatamente como vierem — `null` fica `null`, texto não é aparado.
//   É o contrato do banco das vagas (`mural_vaga_concluir`): a vaga só conclui se o card novo tem `modelo_base_id` NÃO nulo, `created_at`
//   depois da vaga e a MESMA `semana` e o mesmo nome de `subcolecao` da vaga (a lib nunca grava `created_at`: nasce no banco).
//   `destino.mes_id`/`destino.ano_id` (opcionais) também substituem os do card base quando a chave vem; sem elas, ficam os do base.
//
// Leitura do BOM da origem (`buscarModeloParaCopia`): se QUALQUER consulta dela falhar, ela LANÇA e o Duplicar sobe o erro ANTES do INSERT
// (nenhum card nasce, sem `etapaFalha`/`cardCriadoId`) — nunca copia uma ficha vazia dizendo "Card duplicado".
//
// Falha ao gravar o BOM DEPOIS do INSERT: a cópia JÁ existe (não se desfaz). O erro sobe com `etapaFalha = "tecidos"` (o Sheet avisa e o
// PRÓXIMO Salvar regrava o BOM a partir de `tecidos_planejados`) e com `cardCriadoId` (o Mural sabe qual card nasceu).
import { supabase } from "@/integrations/supabase/client";
import { ehOrigemComprada } from "@/lib/origem";
import { EMBED_COLECAO } from "@/lib/colecao-rotulo";
import { draftFromModeloRow, type Draft } from "@/components/planejamento/modelo-shared";
import { camposParaDuplicar } from "@/components/planejamento/planejamento-detail/helpers";
import { gravarTecidosIniciais, gravarBomCompletoDuplicado } from "@/components/planejamento/planejamento-detail/ficha/persistir-bom";
import { buscarModeloParaCopia } from "@/components/desenvolvimento/importar/useModeloParaCopia";

/** Onde o card novo nasce (Mural). Os 5 campos vão ao INSERT como estão. `mes_id`/`ano_id` são OPCIONAIS: quando a chave vem (inclusive `null`),
 *  substitui o mês/ano do card base — o mesmo que `_plan_tecido_criar_card_core` e o Replicar fazem (o card nasce com o mês/ano DA coleção
 *  onde nasce); sem a chave (`undefined`), ficam os do card base, como no Duplicar do Sheet. */
export type DestinoDuplicar = {
  colecao_id: string;
  colecao: string;
  subcolecao: string | null;
  semana: string | null;
  data_lancamento: string | null;
  mes_id?: string | null;
  ano_id?: string | null;
};

export async function duplicarCard(o: {
  modeloId: string;
  draft: Draft;
  isComprado: boolean;
  tecidosDaCopia: string[];
  destino?: DestinoDuplicar;
}): Promise<{ id: string }> {
  const { modeloId, draft, isComprado, tecidosDaCopia, destino } = o;
  // NCM de origem (o INSERT do servidor confere SEMPRE): a cópia leva só o NCM NORMALIZADO que fecha 8 números (mesmo vindo de cadastro
  // antigo com ponto); se a origem não fecha 8 (ex.: "111111"), a cópia NASCE SEM NCM e quem chama avisa — o Duplicar não é bloqueado.
  const camposCopia = camposParaDuplicar(draft);
  // Raiz da família de versões: o original (cópias apontam para ele via modelo_base_id).
  const root = draft.modelo_base_id ?? modeloId;
  // Próxima versão = maior versão existente na família + 1.
  const { data: fam, error: eFam } = await supabase
    .from("modelos")
    .select("versao")
    .or(`id.eq.${root},modelo_base_id.eq.${root}`);
  if (eFam) throw eFam;
  const maxV = (fam ?? []).reduce((m, r: any) => Math.max(m, r.versao ?? 1), 1);
  // A cópia mantém o nome do original; a versão é que diferencia. `camposParaDuplicar` (helpers.ts, decisão F3 #9): herda o de hoje
  // (Planejamento + tecidos + Obs. Gerais + Descrição); NÃO herda a REF nem os demais campos do Desenvolvimento (nascem vazios).
  const payload: any = {
    ...camposCopia,
    status_planejamento: "em_planejamento",
    data_lancamento: null, // a cópia (nova versão) não nasce lançada (lancado default false)
    data_lancamento_real: null,
    versao: maxV + 1,
    modelo_base_id: root,
  };
  // Mural (card branco): o destino substitui coleção/subcoleção/semana/lançamento do original, tal como veio (null fica null).
  if (destino) {
    payload.colecao_id = destino.colecao_id;
    payload.colecao = destino.colecao;
    payload.subcolecao = destino.subcolecao;
    payload.semana = destino.semana;
    payload.data_lancamento = destino.data_lancamento;
    // Mês/ano da coleção de destino (opcionais): só trocam se a chave veio (`null` também troca); sem ela, ficam os do card base.
    if (destino.mes_id !== undefined) payload.mes_id = destino.mes_id;
    if (destino.ano_id !== undefined) payload.ano_id = destino.ano_id;
  }
  // F5 (dono, nov/2026) — Duplicar com BOM COMPLETO: a nova versão também herda grade/proporções e custos adicionais (antes nasciam vazios —
  // `camposParaDuplicar` os remove via CAMPOS_DEV_DRAFT). `proporcoes`/`custos_adicionais` vêm da ORIGEM (do banco, lido abaixo) p/ não
  // depender do rascunho. Origem do BOM = o card ABERTO (`modeloId`), que é o que está sendo duplicado.
  let origemBom: Awaited<ReturnType<typeof buscarModeloParaCopia>> | null = null;
  if (!isComprado) {
    origemBom = await buscarModeloParaCopia(modeloId);
    payload.proporcoes = origemBom.proporcoes ?? {};
    payload.custos_adicionais = origemBom.custos_adicionais ?? [];
    payload.observacoes_tecnicas = origemBom.observacoes_tecnicas ?? "";
  }
  // `tecidos_planejados` é a coluna DERIVADA/legada da lista de tecidos (texto). Para o não-comprado o BOM real é gravado por
  // `gravarBomCompletoDuplicado` (abaixo); aqui só preenchemos a coluna derivada — ela ainda alimenta o Plan. Tecido e serve de rede p/ o
  // `etapaFalha === "tecidos"` (o próximo Salvar regrava ao menos os tecidos a partir dela). Quem escolhe a lista é quem chama.
  payload.tecidos_planejados = tecidosDaCopia;
  const { data: novo, error } = await supabase.from("modelos").insert(payload).select("id").single();
  if (error) throw error;
  // F5 — grava o BOM COMPLETO da origem no novo modelo (tecidos c/ variantes/forro/entretela/consumo + aviamentos + insumos + grade) via
  // `gravarBomCompletoDuplicado`. Comprado não tem BOM manufaturado. As DUAS checagens de "comprado" são separadas de propósito:
  // `isComprado` (estado de quem chama) decide LER o BOM da origem; a origem do payload decide se há BOM a gravar.
  if (novo?.id && !ehOrigemComprada(payload.origem ?? draft.origem)) {
    try {
      if (origemBom) await gravarBomCompletoDuplicado(novo.id, origemBom);
      else await gravarTecidosIniciais(novo.id, tecidosDaCopia); // fallback (não deveria ocorrer p/ não-comprado)
    } catch (eT) {
      (eT as any).etapaFalha = "tecidos";
      (eT as any).cardCriadoId = novo.id;
      throw eT;
    }
  }
  return { id: novo.id as string };
}

/**
 * Duplica pelo ID (o Mural só tem o id do card base): lê o card (`select("*")` + o embed da coleção), monta o rascunho pelo mesmo
 * `draftFromModeloRow` do Sheet e chama `duplicarCard` com o destino. A lista de tecidos da cópia segue a regra do Sheet SEM a ficha
 * carregada: comprado leva a lista inteira (T13 m1); o resto, os 3 primeiros (o BOM de verdade vai por `gravarBomCompletoDuplicado`).
 */
export async function duplicarCardPorId(modeloId: string, destino: DestinoDuplicar): Promise<{ id: string }> {
  const { data: linha, error } = await (supabase.from("modelos") as any)
    .select(`*, ${EMBED_COLECAO}`)
    .eq("id", modeloId)
    .single();
  if (error) throw error;
  const draft = draftFromModeloRow(linha);
  const isComprado = ehOrigemComprada(draft.origem);
  const tecidosDaCopia = isComprado ? draft.tecidos_planejados : draft.tecidos_planejados.slice(0, 3);
  return duplicarCard({ modeloId, draft, isComprado, tecidosDaCopia, destino });
}
