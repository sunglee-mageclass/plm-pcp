/**
 * Mural em Estilo & Engenharia — o PEDIDO DE TROCA de lançamento (Parte 3), parte PURA. Desenho § 5.3 e § 6.4; plano D31.
 * Trocar uma peça de lançamento NÃO muda o card na hora: abre um pedido (`mural_pedidos_troca`) que as estilistas aprovam ou recusam. Aqui só há regra de tela, sem React e sem Supabase:
 *  · `pegaDaPeca` — a peça pode sair do lugar? Vale para o formulário do painel (Task 15) e para o arrasto da peça (Task 15B): lançada › lacrada › com pedido › livre;
 *  · `destinosDeTroca` — quais blocos do quadro podem RECEBER a peça (D31). A chave do bloco nunca é lida como texto: o mapa chave → destino é a única ponte;
 *  · `mesmoLugar` — o destino é onde a peça já está? (a mesma comparação que o servidor faz: coleção pelo id, subcoleção e lançamento aparados);
 *  · `pedidoDaLinha`/`pedidosPorModelo` — a linha de `mural_pedidos_troca` como `PedidoTroca`, e o índice por card.
 * Nenhuma regra daqui decide nada sozinha: o servidor é a autoridade (`mural_pedir_troca` recusa lacrada, lançada, na Integração, destino igual e destino inexistente).
 */
import type { FaixaMural, MuralCard } from "./tipos";

export type StatusPedidoTroca = "pendente" | "aprovado" | "recusado" | "cancelado";

export type PedidoTroca = {
  id: string; modeloId: string;
  /** O "de" é o retrato do momento do pedido (só para mostrar "de → para"); nenhuma regra compara por esses nomes. */
  de: { colecao: string | null; subcolecao: string | null; semana: string | null };
  para: { colecaoId: string | null; colecao: string | null; subcolecaoId: string | null; subcolecao: string | null; semana: string | null };
  motivo: string | null; status: StatusPedidoTroca; pedidoPor: string | null; pedidoPorNome: string | null;
  /** `timestamptz` CRU: quem mostra formata em HORA LOCAL (`dataHoraBrLocal`). */
  pedidoEm: string;
  decididoPorNome: string | null; decididoEm: string | null; motivoDecisao: string | null;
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
  pendente: "Esta peça já tem um pedido de troca esperando as estilistas.",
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
  // `id` e `modelo_id` são a ponte do pedido com o card (borda vermelha, decidir, cancelar): linha sem eles (coluna renomeada, select encurtado) SOBE, em vez de virar o texto "undefined" calado
  if (!ehTexto(linha.id)) throw new Error("mural_pedidos_troca: linha sem id");
  if (!ehTexto(linha.modelo_id)) throw new Error("mural_pedidos_troca: linha sem modelo_id");
  return {
    id: linha.id, modeloId: linha.modelo_id,
    de: { colecao: txt(linha.de_colecao_nome), subcolecao: txt(linha.de_subcolecao_nome), semana: txt(linha.de_semana) },
    para: {
      colecaoId: txt(linha.para_colecao_id), colecao: txt(linha.para_colecao_nome),
      subcolecaoId: txt(linha.para_subcolecao_id), subcolecao: txt(linha.para_subcolecao_nome), semana: txt(linha.para_semana),
    },
    motivo: txt(linha.motivo), status, pedidoPor: txt(linha.pedido_por), pedidoPorNome: txt(linha.pedido_por_nome), pedidoEm: String(linha.pedido_em ?? ""),
    decididoPorNome: txt(linha.decidido_por_nome), decididoEm: txt(linha.decidido_em), motivoDecisao: txt(linha.motivo_decisao),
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
