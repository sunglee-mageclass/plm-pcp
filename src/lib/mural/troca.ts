/**
 * Mural em Estilo & Engenharia — o PEDIDO DE TROCA de lançamento (Parte 3), parte PURA. Desenho § 5.3 e § 6.4; plano D31.
 * Trocar uma peça de lançamento NÃO muda o card na hora: abre um pedido (`mural_pedidos_troca`) que a equipe aprova ou recusa. Aqui só há regra de tela, sem React e sem Supabase:
 *  · `pegaDaPeca` — a peça pode sair do lugar? Vale para o formulário do painel (Task 15) e para o arrasto da peça (Task 15B): lançada › lacrada › com pedido › livre;
 *  · `destinosDeTroca` — quais blocos do quadro podem RECEBER a peça (D31). A chave do bloco nunca é lida como texto: o mapa chave → destino é a única ponte;
 *  · `mesmoLugar` — o destino é onde a peça já está? (a mesma comparação que o servidor faz: coleção pelo id, subcoleção e lançamento aparados);
 *  · `pedidoDaLinha`/`pedidosPorModelo` — a linha de `mural_pedidos_troca` como `PedidoTroca`, e o índice por card; `resultadosPorModelo` — TODOS os resultados ainda não confirmados de cada card, do mais recente ao mais antigo (painel da peça); `resultadosDoQuadro` — o resultado mais recente de cada card (cor da peça); `resultadosDoUsuarioPrimeiro` — a ordem dos blocos do painel;
 *  · `lugarDoPedido`/`mudaColecao`/`mensagemDecisao` — o texto "de → para" do pedido (painel da peça e aba Aprovações) e o toast de quem aprova ou recusa (Task 16).
 * Nenhuma regra daqui decide nada sozinha: o servidor é a autoridade (`mural_pedir_troca` recusa lacrada, lançada, na Integração, destino igual e destino inexistente).
 */
import { nomeLancamento, type LancamentoOpcao } from "@/lib/lancamentos-opcoes";
import type { FaixaMural, MuralCard } from "./tipos";

export type StatusPedidoTroca = "pendente" | "aprovado" | "recusado" | "cancelado";

export type PedidoTroca = {
  id: string; modeloId: string;
  /**
   * O "de" é o retrato do momento do pedido (só para mostrar "de → para"); nenhuma regra compara por esses nomes. `colecaoId` = `de_colecao_id` (sem FK; nulo na coleção só em texto) e só vem
   * quando quem leu o pedido o pediu (a aba Aprovações pede; o quadro não): ausente ou nulo = a tela compara pelo nome (`mudaColecao`).
   */
  de: { colecaoId?: string | null; colecao: string | null; subcolecao: string | null; semana: string | null };
  para: { colecaoId: string | null; colecao: string | null; subcolecaoId: string | null; subcolecao: string | null; semana: string | null };
  motivo: string | null; status: StatusPedidoTroca; pedidoPor: string | null; pedidoPorNome: string | null;
  /** `timestamptz` CRU: quem mostra formata em HORA LOCAL (`dataHoraBrLocal`). */
  pedidoEm: string;
  decididoPorNome: string | null; decididoEm: string | null; motivoDecisao: string | null;
  /**
   * A CONFIRMAÇÃO do resultado (Task 16C; migration 970000): `vistoEm` nulo = quem pediu ainda não confirmou o resultado (aprovado ou recusado), e a peça segue verde/vermelha com o resultado
   * no painel; preenchido = já confirmado (por `vistoPorNome`, ou pelo gatilho quando a MESMA pessoa pede uma troca nova da peça). Pendente e cancelado nunca são confirmados. Leitura sem a coluna = nulo.
   */
  vistoEm: string | null; vistoPorNome: string | null;
};

/** Um bloco de lançamento que pode receber peça. */
export type DestinoTroca = {
  blocoChave: string; colecaoId: string; colecao: string; subcolecaoId: string | null; subcolecao: string | null;
  semana: string; titulo: string; data: string | null;
};

/** A peça pode sair do lugar? `livre` = pode; os outros três dizem por que não (um aviso cada, `AVISO_PEGA`). */
export type Pega = "livre" | "lacrada" | "lancada" | "pendente";

/** Precedência: lançada › lacrada › com pedido pendente › livre. */
export function pegaDaPeca(card: Pick<MuralCard, "lacrado" | "lancado">, pendente: boolean): Pega {
  if (card.lancado) return "lancada";
  if (card.lacrado) return "lacrada";
  if (pendente) return "pendente";
  return "livre";
}

export const AVISO_PEGA: Record<Exclude<Pega, "livre">, string> = {
  lancada: "Peça já lançada: não dá para trocar de lançamento.",
  lacrada: "Peça lacrada: reabra o lacrado antes de pedir a troca de lançamento.",
  pendente: "Esta peça já tem um pedido de troca esperando aprovação.",
};

/** O lançamento que o servidor aceita como destino (`_mural_pedir_troca_core`): inteiro positivo, sem zero à esquerda, até 9 dígitos. */
const SEMANA_ACEITA = /^[1-9][0-9]{0,8}$/;

/**
 * Os blocos que podem receber uma peça (D31), na ordem do quadro (faixa › painel › bloco), indexados pela `chave` do bloco. Entra o bloco `normal` (tem `semana`) de faixa com `colecaoId`,
 * em painel `cadastrada` (id e nome da subcoleção) ou `sem_subcolecao` (os dois nulos). Ficam FORA: faixa só em texto (sem id não há destino), painel `nao_cadastrada` (tem `subcolecaoId`
 * nulo igual ao "Sem subcoleção" e mandaria a peça para lá calada), blocos `sem_lancamento` e `fora_da_lista` e o bloco `normal` cuja `semana` o servidor não aceita (legado "A", "02", "1.5":
 * `mural_pedir_troca` exige `^[1-9][0-9]{0,8}$` e recusaria SEMPRE com um texto que manda tentar de novo em vão).
 */
export function destinosDeTroca(faixas: readonly FaixaMural[]): Map<string, DestinoTroca> {
  const mapa = new Map<string, DestinoTroca>();
  for (const faixa of faixas) {
    if (!faixa.colecaoId) continue;
    for (const painel of faixa.paineis) {
      const cadastrada = painel.tipo === "cadastrada";
      if (!cadastrada && painel.tipo !== "sem_subcolecao") continue;
      if (cadastrada && !painel.subcolecaoId) continue;
      for (const bloco of painel.blocos) {
        if (bloco.tipo !== "normal" || !bloco.semana || !SEMANA_ACEITA.test(bloco.semana)) continue;
        mapa.set(bloco.chave, {
          blocoChave: bloco.chave, colecaoId: faixa.colecaoId, colecao: faixa.nome,
          subcolecaoId: cadastrada ? painel.subcolecaoId : null, subcolecao: cadastrada ? painel.nome : null,
          semana: bloco.semana, titulo: bloco.titulo, data: bloco.data,
        });
      }
    }
  }
  return mapa;
}

const apara = (v: string | null | undefined): string | null => (v ?? "").trim() || null;

/**
 * O destino é o lugar de hoje da peça? Compara como o servidor (`destino_igual`): a coleção pelo id (a coleção só em texto nunca é a cadastrada), o nome da subcoleção e o lançamento,
 * os dois aparados (vazio = "Sem subcoleção"/"Sem lançamento"); maiúsculas contam.
 */
export function mesmoLugar(card: Pick<MuralCard, "colecaoChave" | "subcolecao" | "semana">, d: DestinoTroca): boolean {
  return card.colecaoChave === `id:${d.colecaoId}` && apara(card.subcolecao) === apara(d.subcolecao) && apara(card.semana) === apara(d.semana);
}

const STATUS: readonly StatusPedidoTroca[] = ["pendente", "aprovado", "recusado", "cancelado"];
const ehTexto = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const txt = (v: unknown): string | null => (typeof v === "string" || typeof v === "number" ? String(v).trim() || null : null);

/**
 * Uma linha de `mural_pedidos_troca` (colunas próprias, sem embed) como `PedidoTroca`. O banco só aceita os 4 status (CHECK): um status que não é desses é dado torto e SOBE como erro
 * (quem lê é o `queryFn`, que mostra o erro com "Tentar de novo") — nunca vira "pendente" calado. O mesmo vale para `id` e `modelo_id` ausentes ou vazios.
 */
export function pedidoDaLinha(linha: Record<string, unknown>): PedidoTroca {
  const status = STATUS.find((s) => s === linha.status);
  if (!status) throw new Error(`mural_pedidos_troca: status desconhecido (${String(linha.status)})`);
  // `id` e `modelo_id` são a ponte do pedido com o card (contorno da peça, decidir, cancelar): linha sem eles (coluna renomeada, select encurtado) SOBE, em vez de virar o texto "undefined" calado
  if (!ehTexto(linha.id)) throw new Error("mural_pedidos_troca: linha sem id");
  if (!ehTexto(linha.modelo_id)) throw new Error("mural_pedidos_troca: linha sem modelo_id");
  return {
    id: linha.id, modeloId: linha.modelo_id,
    de: { colecaoId: txt(linha.de_colecao_id), colecao: txt(linha.de_colecao_nome), subcolecao: txt(linha.de_subcolecao_nome), semana: txt(linha.de_semana) },
    para: {
      colecaoId: txt(linha.para_colecao_id), colecao: txt(linha.para_colecao_nome),
      subcolecaoId: txt(linha.para_subcolecao_id), subcolecao: txt(linha.para_subcolecao_nome), semana: txt(linha.para_semana),
    },
    motivo: txt(linha.motivo), status, pedidoPor: txt(linha.pedido_por), pedidoPorNome: txt(linha.pedido_por_nome), pedidoEm: String(linha.pedido_em ?? ""),
    decididoPorNome: txt(linha.decidido_por_nome), decididoEm: txt(linha.decidido_em), motivoDecisao: txt(linha.motivo_decisao),
    vistoEm: txt(linha.visto_em), vistoPorNome: txt(linha.visto_por_nome),
  };
}

/** Nenhum pedido (o objeto é sempre o MESMO: o contexto do quadro não muda à toa enquanto nada carregou). */
export const SEM_PEDIDOS: Readonly<Record<string, PedidoTroca>> = Object.freeze(Object.create(null) as Record<string, PedidoTroca>);

/** Os pedidos indexados pelo `modelo_id` do card. O banco só deixa UM pendente por card; havendo dois na lista, vale o último. Objeto sem protótipo: id nenhum cai numa propriedade do `Object`. */
export function pedidosPorModelo(pedidos: readonly PedidoTroca[]): Record<string, PedidoTroca> {
  const porModelo: Record<string, PedidoTroca> = Object.create(null);
  for (const p of pedidos) porModelo[p.modeloId] = p;
  return porModelo;
}

/** O resultado de uma troca já decidida (aprovada ou recusada); pendente e cancelado não têm resultado. */
export type ResultadoTroca = Extract<StatusPedidoTroca, "aprovado" | "recusado">;

/** Nenhum resultado (o objeto é sempre o MESMO: o contexto do quadro não muda à toa enquanto nada carregou). */
export const SEM_RESULTADOS: ReadonlyMap<string, ResultadoTroca> = new Map();

/** Os resultados ainda NÃO confirmados, por `modelo_id` do card: a lista de cada card vai do resultado mais recente ao mais antigo. */
export type ResultadosPorModelo = Readonly<Record<string, readonly PedidoTroca[]>>;

/** Nenhum resultado por card (o objeto é sempre o MESMO: a referência só muda quando a leitura muda). Sem protótipo, como o índice. */
export const SEM_RESULTADOS_POR_MODELO: ResultadosPorModelo = Object.freeze(Object.create(null) as Record<string, readonly PedidoTroca[]>);

/**
 * Os resultados ainda NÃO confirmados indexados pelo `modelo_id` do card, TODOS (não só o mais recente): o gatilho do banco só confirma sozinho o resultado da MESMA pessoa que pede de novo, então a
 * recusa da Ana pode ficar sem confirmar enquanto o Caio pede a mesma peça e é aprovado, e quem pediu antes precisa continuar sabendo do seu resultado. Recebe a lista na ordem da consulta
 * (`pedido_em`, `id`: do mais antigo ao mais recente) e devolve cada card do mais recente ao mais antigo. Só aprovado e recusado são resultado (pendente e cancelado ficam de fora). Sem nenhum devolve
 * sempre `SEM_RESULTADOS_POR_MODELO`. Objeto sem protótipo: id nenhum cai numa propriedade do `Object`.
 */
export function resultadosPorModelo(pedidos: readonly PedidoTroca[]): ResultadosPorModelo {
  const porModelo: Record<string, PedidoTroca[]> = Object.create(null);
  let achou = false;
  for (const p of pedidos) {
    if (p.status !== "aprovado" && p.status !== "recusado") continue;
    (porModelo[p.modeloId] ??= []).push(p);
    achou = true;
  }
  if (!achou) return SEM_RESULTADOS_POR_MODELO;
  for (const lista of Object.values(porModelo)) lista.reverse();
  return porModelo;
}

/**
 * O resultado que pinta cada peça (a peça fica verde ou vermelha até quem pediu confirmar): o MAIS RECENTE do card, o primeiro da lista. Resultado mais antigo que o primeiro não muda a cor. Sem resultados
 * devolve sempre o MESMO mapa vazio.
 */
export function resultadosDoQuadro(porModelo: ResultadosPorModelo): ReadonlyMap<string, ResultadoTroca> {
  const mapa = new Map<string, ResultadoTroca>();
  for (const [modeloId, lista] of Object.entries(porModelo)) {
    const maisRecente = lista[0];
    if (maisRecente && (maisRecente.status === "aprovado" || maisRecente.status === "recusado")) mapa.set(modeloId, maisRecente.status);
  }
  return mapa.size === 0 ? SEM_RESULTADOS : mapa;
}

/**
 * A ordem dos blocos de resultado no painel da peça: primeiro os pedidos de quem está logado, depois os dos outros; cada grupo segue do mais recente ao mais antigo (a ordem da lista de entrada). Sem usuário
 * logado a ordem é a de entrada. Devolve uma lista nova; a de entrada não é mexida.
 */
export function resultadosDoUsuarioPrimeiro(lista: readonly PedidoTroca[], userId: string | null | undefined): readonly PedidoTroca[] {
  if (!userId) return lista;
  return [...lista.filter((p) => p.pedidoPor === userId), ...lista.filter((p) => p.pedidoPor !== userId)];
}

const NOME_SEM_SUBCOLECAO = "Sem subcoleção";

/**
 * O "de" ou o "para" do pedido em uma linha: "FALL 27 · Fall 1 · Lançamento 1" (`comColecao` falso tira a coleção: "Fall 1 · Lançamento 1"). Sem subcoleção = "Sem subcoleção";
 * sem lançamento (vazio ou só espaços) = "Sem lançamento"; o lançamento aparece pelo NOME da loja (`lancamentos`), e o que não está na lista pelo próprio número.
 */
export function lugarDoPedido(l: { colecao: string | null; subcolecao: string | null; semana: string | null }, lancamentos: readonly LancamentoOpcao[], comColecao = true): string {
  const semana = apara(l.semana);
  const lancamento = semana ? `Lançamento ${nomeLancamento(lancamentos, semana)}` : "Sem lançamento";
  return [comColecao ? apara(l.colecao) : null, apara(l.subcolecao) ?? NOME_SEM_SUBCOLECAO, lancamento].filter(Boolean).join(" · ");
}

const minusculo = (v: string | null): string => (v ?? "").trim().toLocaleLowerCase("pt-BR");

/**
 * O pedido muda de COLEÇÃO? (a aba Aprovações só escreve a coleção no "de → para" quando muda; desenho § 6.4.) Só EXIBIÇÃO, nenhuma regra: com os dois ids vale o id (renomear a coleção
 * depois do pedido não é troca); sem o id de origem (coleção só em texto, ou leitura sem a coluna) compara o nome aparado e sem maiúsculas; nome que falta de um lado = mostra a coleção.
 */
export function mudaColecao(p: { de: PedidoTroca["de"]; para: Pick<PedidoTroca["para"], "colecaoId" | "colecao"> }): boolean {
  const deId = apara(p.de.colecaoId);
  const paraId = apara(p.para.colecaoId);
  if (deId && paraId) return deId !== paraId;
  const de = minusculo(p.de.colecao);
  const para = minusculo(p.para.colecao);
  return !de || !para || de !== para;
}

/** O aviso que `mural_decidir_troca` devolve quando o lançamento de destino não tem data: o card ficou com a data que já tinha. */
export const AVISO_SEM_DATA_NO_DESTINO = "sem_data_no_destino";

/** O toast de sucesso de quem decide. O aviso é só da APROVAÇÃO; um aviso que a tela não conhece não vira texto solto. */
export function mensagemDecisao(aprovar: boolean, aviso: string | null): string {
  if (!aprovar) return "Pedido de troca recusado.";
  return aviso === AVISO_SEM_DATA_NO_DESTINO
    ? "Troca aprovada. O lançamento de destino não tem data: a peça ficou com a data que já tinha."
    : "Troca aprovada.";
}
