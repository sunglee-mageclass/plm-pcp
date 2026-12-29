// Regras PURAS do Histórico do produto (T12, lote 61): quem fez, o que a tela mostra de cada evento, o que é "recálculo automático" e os
// filtros por pessoa, tipo, seção e período. Sem React, sem Supabase, sem relógio: recebe a lista que a RPC `historico_modelo` devolve
// (já ordenada do mais recente ao mais antigo) e o estado LOCAL dos filtros do Sheet; devolve a mesma lista (mesmos objetos, mesma ordem) filtrada.
//
// `quemDoEvento` e `camposVisiveis` moram AQUI (e não no componente) porque o filtro precisa deles e uma lib não importa de `src/components/`;
// o `HistoricoProdutoSheet` os re-exporta, então quem importava do Sheet segue funcionando.
import type { DadosEtapa, DiffHistorico, EventoHistorico } from "@/hooks/useHistoricoModelo";
import { ENTIDADE_DO_MURAL, NOME_DA_TABELA_DO_MURAL, TABELA_CQ_PCP, ENTIDADE_CQ_PCP, ehCampoOculto } from "@/lib/audit-legivel";
import { diaNoFuso } from "@/lib/estoque-extrato";

/** Estado dos filtros do Sheet. Tudo vazio = nada filtrado. NADA aqui persiste (é `useState` do Sheet, que nasce limpo a cada abertura). */
export type FiltrosHistorico = {
  /** Pessoas (`pessoaDoEvento` = o nome) marcadas (vazio = todas). */
  pessoas: string[];
  /** `etapa` = movimentos do kanban; `edicao` = eventos de auditoria (criou/editou/excluiu…). */
  tipo: "todos" | "etapa" | "edicao";
  /** Valores de `entidade` marcados (vazio = todas). */
  secoes: string[];
  /** Dia (yyyy-MM-dd, no fuso da loja), inclusivo; "" = sem limite. */
  de: string;
  ate: string;
  /** DESLIGADO por padrão: nada some sem o dono pedir. */
  ocultarRecalculos: boolean;
};

export const FILTROS_HISTORICO_VAZIOS: FiltrosHistorico = {
  pessoas: [], tipo: "todos", secoes: [], de: "", ate: "", ocultarRecalculos: false,
};

// Origem do movimento no kanban (`modelo_kanban_historico.origem`) → texto de "quem" quando o movimento NÃO tem usuário (movimentos antigos).
const ORIGEM_ETAPA: Record<string, string> = {
  manual: "Manual",
  auto: "Sistema (automático)",
  config: "Sistema (configuração da loja)",
  restauracao: "Sistema (restauração)",
};

/**
 * Quem fez. Etapa do kanban COM `quem` (o autor que a RPC acha no gêmeo do `audit_log`): manual = o nome; outra origem = o sistema mexeu,
 * disparado por essa pessoa ("Automático — disparado por X"). Etapa SEM `quem`: o texto de hoje (a origem). Auditoria: o nome ou "Sistema".
 * Origem ausente com `quem` = o nome (nunca se inventa "Automático").
 */
export function quemDoEvento(e: EventoHistorico): string {
  if (e.tipo === "etapa") {
    const origem = (e.dados as DadosEtapa | null)?.origem;
    if (e.quem) return origem && origem !== "manual" ? `Automático — disparado por ${e.quem}` : e.quem;
    return (origem && ORIGEM_ETAPA[origem]) || "Sistema";
  }
  return e.quem || "Sistema";
}

/**
 * A PESSOA do filtro = o NOME, não o texto da linha: "Automático — disparado por Ianni" e "Ianni" são a mesma pessoa (escolher "Ianni" mostra os
 * movimentos manuais E os que o sistema fez disparados por ela). O texto exibido na linha continua o de `quemDoEvento`. Sem `quem` (movimento antigo,
 * escrita de servidor) não há pessoa: vale o texto de `quemDoEvento` ("Manual", "Sistema (automático)", "Sistema"…), como opção própria.
 */
export function pessoaDoEvento(e: EventoHistorico): string {
  return e.quem || quemDoEvento(e);
}

/** Campos do diff que a tela mostra (sem o ruído técnico). Só auditoria tem diff; etapa devolve []. */
export function camposVisiveis(e: EventoHistorico): [string, { de: unknown; para: unknown }][] {
  if (e.tipo !== "audit" || !e.dados || typeof e.dados !== "object") return [];
  return Object.entries(e.dados as DiffHistorico).filter(([k]) => !ehCampoOculto(k));
}

/**
 * As colunas `custo_*` de `modelos` que o SISTEMA deriva — a pessoa nunca as digita (as 5 primeiras o gatilho `trg_modelo_custo_derivado` reverte se o
 * cliente tentar gravar; `custo_terceirizados_aprovado` é re-derivado pelo rollup da M.O.; `custo_terceirizados_previsto` é legado inerte). LISTA FIXA e não
 * o prefixo `custo_`: `custo_simulado` (a estimativa da Tabela de Preço do Sheet) começa igual mas é DIGITADA, e um `custo_*` novo/desconhecido não pode
 * sumir do histórico só por causa do nome. Campo derivado novo = entra aqui (o anti-drift `historico-filtros.test.ts` confere contra o gatilho).
 */
export const CAMPOS_CUSTO_DERIVADOS: ReadonlySet<string> = new Set([
  "custo_peca_previsto", "custo_tecido_total", "custo_forro_total", "custo_entretela_total", "custo_aviamento_total",
  "custo_terceirizados_aprovado", "custo_terceirizados_previsto",
]);

/**
 * "Recálculo automático": evento de auditoria em que SÓ mudaram colunas derivadas de custo (`CAMPOS_CUSTO_DERIVADOS`) — o sistema recalcula sozinho e
 * atribui a quem salvou. Conta só os campos VISÍVEIS (o ruído `rev`/`updated_at` não desqualifica) e exige pelo menos 1. Derivado + qualquer outro campo
 * visível (inclusive `custo_simulado`, `custos_adicionais`) = a pessoa mexeu em algo = NÃO é recálculo.
 */
export function ehRecalculoAutomatico(e: EventoHistorico): boolean {
  if (e.tipo !== "audit") return false;
  const campos = camposVisiveis(e);
  return campos.length > 0 && campos.every(([k]) => CAMPOS_CUSTO_DERIVADOS.has(k));
}

const DIA_ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A SEÇÃO do evento para a tela: o cabeçalho de cada linha e o filtro "Seção" usam o MESMO nome. É a `entidade` que a RPC devolve, com uma exceção: as ações do Mural chegam todas como `Mural`
 * (a RPC não manda a tabela nem a descrição), e o pedido de troca de lançamento e as decisões dele se reconhecem pelas chaves do `dados` (`de` e `para` do retrato, ou `pedido_id` do "Confirmar o
 * resultado"; nenhuma tabela de campo grava uma coluna com esses nomes, e o card criado pela vaga só traz `Coleção`, `Tecido`, `Versão`…). Esses viram "Pedido de troca de lançamento"; o resto do Mural segue
 * "Mural". Só o TEXTO muda: quem decide a máscara de custo (`valorEscondidoNaFicha`) continua usando a `entidade` crua.
 */
export function secaoDoEvento(e: Pick<EventoHistorico, "tipo" | "entidade" | "dados">): string {
  // CQ do PCP: as 4 ações chegam com a entidade já escrita "CQ do PCP"; a tabela crua do gatilho (`producao_cq_pcp`) ganha o mesmo nome (a MÁSCARA segue usando a entidade crua)
  if (e.tipo === "audit" && e.entidade === TABELA_CQ_PCP) return ENTIDADE_CQ_PCP;
  if (e.tipo !== "audit" || e.entidade !== ENTIDADE_DO_MURAL) return e.entidade;
  const d = e.dados;
  if (d === null || typeof d !== "object" || Array.isArray(d)) return e.entidade;
  const tem = (chave: string) => Object.prototype.hasOwnProperty.call(d, chave);
  return tem("de") || tem("para") || tem("pedido_id") ? NOME_DA_TABELA_DO_MURAL.mural_pedidos_troca : e.entidade;
}

/**
 * Aplica os filtros (todos em E; dentro de pessoa e de seção, OU). O PERÍODO é pelo DIA no fuso da loja, inclusivo nas duas pontas
 * (às 23h30 locais de `ate` o evento ainda entra, mesmo já sendo o dia seguinte em UTC). Data digitada pela metade (≠ yyyy-MM-dd) é
 * ignorada; evento com `quando` ilegível some só quando há período. `pessoas` compara com `pessoaDoEvento` (o nome), `secoes` com `secaoDoEvento` (a `entidade`, com o nome do pedido de troca do Mural).
 */
export function filtrarHistorico(eventos: EventoHistorico[], f: FiltrosHistorico, fuso: string): EventoHistorico[] {
  const pessoas = f.pessoas.length > 0 ? new Set(f.pessoas) : null;
  const secoes = f.secoes.length > 0 ? new Set(f.secoes) : null;
  const de = DIA_ISO.test(f.de) ? f.de : null;
  const ate = DIA_ISO.test(f.ate) ? f.ate : null;
  return eventos.filter((e) => {
    if (f.tipo === "etapa" && e.tipo !== "etapa") return false;
    if (f.tipo === "edicao" && e.tipo !== "audit") return false;
    if (pessoas && !pessoas.has(pessoaDoEvento(e))) return false;
    if (secoes && !secoes.has(secaoDoEvento(e))) return false;
    if (de !== null || ate !== null) {
      const t = Date.parse(e.quando);
      if (Number.isNaN(t)) return false;
      const dia = diaNoFuso(new Date(t), fuso);
      if (de !== null && dia < de) return false;
      if (ate !== null && dia > ate) return false;
    }
    if (f.ocultarRecalculos && ehRecalculoAutomatico(e)) return false;
    return true;
  });
}

const colador = new Intl.Collator("pt-BR");

/** Opções do filtro "Pessoa": os NOMES distintos (`pessoaDoEvento`), em ordem alfabética — a mesma pessoa é UMA opção. */
export function pessoasDe(eventos: EventoHistorico[]): string[] {
  return [...new Set(eventos.map(pessoaDoEvento))].sort(colador.compare);
}

/** Opções do filtro "Seção": as seções distintas (`secaoDoEvento`), em ordem alfabética. */
export function secoesDe(eventos: EventoHistorico[]): string[] {
  return [...new Set(eventos.map(secaoDoEvento))].sort(colador.compare);
}
