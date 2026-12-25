/**
 * CAMPOS OBRIGATÓRIOS EM 2 NÍVEIS (Deploy E, Task 10B, correção do achado A1) — o solte do quadro do Desenvolvimento NUNCA barra com dado velho. PURO (zero React/Supabase).
 *
 * Por quê: o quadro conta o limite do card com o mapa `desenv-condicoes` e a posição do card carregados na tela, e esse dado fica VELHO por caminhos que não são a própria tela
 * (outra pessoa preenche o NCM e salva; o mapa só refaz no foco, na montagem ou depois de um mover). A regra global das prévias é: a prévia NUNCA recusa o que o banco aceitaria.
 * Então a recusa local (`bloquear_obrigatorio` / `moverDiretoPermitido` não ok) só vale depois de CONFERIDA com o card lido AGORA (`lerFrescoDosCards`, o mesmo módulo do Salvar do
 * Produto Acabado/Importado), refazendo a MESMA conta (`destinoDropComObrig` com a chave ligada, `moverDiretoPermitido` com a desligada) com a condição E a posição frescas:
 *  • fresco confirma o bloqueio → "bloqueado" (a tela avisa com os campos FRESCOS e NÃO chama o servidor);
 *  • fresco libera → "seguir" (a tela segue o caminho normal do solte: o servidor decide);
 *  • leitura falhou, card fora da leitura ou leitura que lança → "seguir" (a prévia não decide; o banco julga e devolve o mesmo texto se for o caso).
 * Sem bloqueio local não se lê nada (nenhuma ida a mais em todo solte).
 *
 * ⚠️ É uma PRÉVIA: quem decide é SEMPRE o banco (`kanban_mover` / o gatilho da gravação direta).
 */
import type { KanbanAutoConfig } from "../kanban-auto";
import { lerFrescoDosCards, type CardFresco, type ClienteFresco } from "./leitura-fresca-card";
import type { ObrigConfig } from "./regra";
import { destinoDropComObrig, moverDiretoPermitido, type ModeloObrig } from "./saida-kanban";

/** `seguir` = o banco decide (o caminho normal do solte); `bloqueado` = o dado fresco confirma que o campo obrigatório segura o card (`faltando` = as chaves FRESCAS). */
export type VeredictoSolte = { vai: "seguir" } | { vai: "bloqueado"; faltando: string[] };

/** O card como o banco o vê AGORA: as 5 colunas da posição lidas de `modelos` (nunca o `ordem_criacao_enviada: true` fixo do quadro). */
export const modeloDoCardFresco = (f: CardFresco): ModeloObrig => ({ ...f.posicao });

/** A conta do solte com a CHAVE LIGADA, refeita com o card fresco: os campos que seguram o card, ou `null` se o destino não é mais barrado por campo obrigatório. */
export function recontaChaveLigada(cfg: KanbanAutoConfig, obrig: ObrigConfig, para: string): (f: CardFresco) => string[] | null {
  return (f) => {
    const d = destinoDropComObrig(modeloDoCardFresco(f), cfg, obrig, f.cond, para);
    return d.acao === "bloquear_obrigatorio" ? d.faltando : null;
  };
}

/** A conta do solte com a CHAVE DESLIGADA (a pessoa escolhe a coluna e a tela grava direto), refeita com o card fresco. */
export function recontaChaveDesligada(cfg: KanbanAutoConfig, obrig: ObrigConfig, para: string): (f: CardFresco) => string[] | null {
  return (f) => {
    const r = moverDiretoPermitido(modeloDoCardFresco(f), cfg, obrig, f.cond, para);
    return r.ok ? null : r.faltam;
  };
}

/** Lê UM card agora (condições + posição). `null` = não dá para decidir (leitura falhou, loja desconhecida ou o card não voltou). */
export async function lerFrescoDoCard(cliente: ClienteFresco, tenantId: string | null | undefined, modeloId: string): Promise<CardFresco | null> {
  const r = await lerFrescoDosCards(cliente, tenantId, [modeloId]);
  return r && Object.hasOwn(r, modeloId) ? r[modeloId] : null;
}

/**
 * Confere a recusa local do solte com o card lido AGORA. `bloqueadoLocal` falso = nada a conferir (zero leituras). `aoLer` roda SEMPRE depois de uma leitura, falhe ela ou não
 * (a tela invalida `desenv-condicoes` ali para o mapa do quadro se corrigir). Nunca lança.
 */
export async function confirmarBloqueioDoSolte(i: {
  bloqueadoLocal: boolean;
  modeloId: string;
  lerFresco: (modeloId: string) => Promise<CardFresco | null>;
  reconta: (f: CardFresco) => string[] | null;
  aoLer?: () => void;
}): Promise<VeredictoSolte> {
  if (!i.bloqueadoLocal) return { vai: "seguir" };
  let f: CardFresco | null = null;
  try {
    f = await i.lerFresco(i.modeloId);
  } catch {
    f = null;
  } finally {
    try { i.aoLer?.(); } catch { /* invalidar o mapa nunca decide o solte */ }
  }
  if (!f) return { vai: "seguir" };
  const faltando = i.reconta(f);
  return faltando === null ? { vai: "seguir" } : { vai: "bloqueado", faltando };
}
