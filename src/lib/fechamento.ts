// Fechamento de custo e de preço (dez/2026; spec `docs/superpowers/specs/2026-12-03-fechamento-custo-preco-design.md`).
// Funções PURAS (sem React/Supabase): o que os selos, os botões e a trava de edição do Sheet do Planejamento leem.
//
// Modelo: 3 pares de colunas em `modelos` — `custo_fechado_em`/`_por_nome`, `preco_varejo_fechado_em`/`_por_nome`,
// `preco_atacado_fechado_em`/`_por_nome`. "FECHADO" = `*_fechado_em IS NOT NULL` (a DATA é a verdade; o nome só informa quem fechou).
// O servidor é a autoridade (RPCs `fechar_custo`/`reabrir_custo`/`fechar_preco`/`reabrir_preco` + gatilhos de trava); a tela só espelha.

import { TEXTO_GRADE_OUTRA_LOJA, mensagemErro, mensagemGradeComprado } from "@/lib/erro-mensagem";

export type CanalPreco = "varejo" | "atacado";

/** Um par "quando / quem" como a RPC devolve (`{em, por_nome}`) e como as colunas do card o guardam. */
export type ParFechamento = { em: string | null; por_nome: string | null };

/** O retorno das 4 RPCs de fechamento (jsonb): os 3 pares do card depois da chamada. */
export type EstadoFechamento = { custo: ParFechamento; preco_varejo: ParFechamento; preco_atacado: ParFechamento };

/** Chave de cada fechamento na ordem em que a tela mostra. */
export type ChaveFechamento = keyof EstadoFechamento;
export const CHAVES_FECHAMENTO_UI: readonly ChaveFechamento[] = ["custo", "preco_varejo", "preco_atacado"];

/** Colunas de `modelos` de cada fechamento (para ler da linha e para mesclar o retorno da RPC na linha em cache). */
export const COLUNAS_FECHAMENTO: Record<ChaveFechamento, { em: string; por_nome: string }> = {
  custo: { em: "custo_fechado_em", por_nome: "custo_fechado_por_nome" },
  preco_varejo: { em: "preco_varejo_fechado_em", por_nome: "preco_varejo_fechado_por_nome" },
  preco_atacado: { em: "preco_atacado_fechado_em", por_nome: "preco_atacado_fechado_por_nome" },
};

export const ROTULO_FECHAMENTO: Record<ChaveFechamento, string> = {
  custo: "Custo",
  preco_varejo: "Preço de venda (varejo)",
  preco_atacado: "Preço de atacado",
};

/** Texto curto do selo/botão (cabe no cabeçalho da seção). */
export const ROTULO_CURTO_FECHAMENTO: Record<ChaveFechamento, string> = {
  custo: "Custo",
  preco_varejo: "Preço varejo",
  preco_atacado: "Preço atacado",
};

const texto = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t === "" ? null : t;
};

/** "Fechado" = a data de fechamento existe. É a ÚNICA regra (nome vazio/ausente não desfaz o fechamento). */
export function estaFechado(par: ParFechamento | null | undefined): boolean {
  return !!texto(par?.em);
}

/** Lê os 3 pares da linha de `modelos` (a do `select("*")` do Sheet, ou uma linha parcial). Linha ausente = tudo aberto. */
export function fechamentoDaLinha(row: Record<string, unknown> | null | undefined): EstadoFechamento {
  const par = (k: ChaveFechamento): ParFechamento => {
    const c = COLUNAS_FECHAMENTO[k];
    return { em: texto(row?.[c.em]), por_nome: texto(row?.[c.por_nome]) };
  };
  return { custo: par("custo"), preco_varejo: par("preco_varejo"), preco_atacado: par("preco_atacado") };
}

/** Mescla o retorno jsonb de uma RPC de fechamento nas colunas da linha em cache — a tela atualiza sem reler (a releitura vem depois). */
export function aplicarRetornoNaLinha<T extends Record<string, unknown>>(row: T, retorno: Partial<EstadoFechamento> | null | undefined): T {
  if (!retorno) return row;
  const out: Record<string, unknown> = { ...row };
  for (const k of CHAVES_FECHAMENTO_UI) {
    const par = retorno[k];
    if (!par) continue;
    out[COLUNAS_FECHAMENTO[k].em] = texto(par.em);
    out[COLUNAS_FECHAMENTO[k].por_nome] = texto(par.por_nome);
  }
  return out as T;
}

/** dd/mm/aa no fuso informado (o da loja; padrão São Paulo). ISO inválido → null. O ano (2 dígitos) evita
 *  ambiguidade de fechamento antigo (ex.: um "fechado em 03/12" de outro ano). */
export function ddmm(iso: string | null | undefined, timeZone = "America/Sao_Paulo"): string | null {
  const t = texto(iso);
  if (!t) return null;
  const d = new Date(t);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", timeZone }).format(d);
}

/** Hover do selo: "fechado por Fulano em 03/12/26" (sem nome = "fechado em 03/12/26"; aberto = "aberto"). */
export function textoHoverFechamento(par: ParFechamento | null | undefined, timeZone?: string): string {
  if (!estaFechado(par)) return "aberto";
  const quando = ddmm(par?.em, timeZone);
  const quem = texto(par?.por_nome);
  if (quem && quando) return `fechado por ${quem} em ${quando}`;
  if (quem) return `fechado por ${quem}`;
  if (quando) return `fechado em ${quando}`;
  return "fechado";
}

/** Texto do selo na barra: "Fechado" / "Aberto". */
export const textoSeloFechamento = (par: ParFechamento | null | undefined): string => (estaFechado(par) ? "Fechado" : "Aberto");
/** Tom do `StatusBadge`: verde quando fechado, neutro quando aberto. */
export const tomSeloFechamento = (par: ParFechamento | null | undefined): "success" | "neutral" => (estaFechado(par) ? "success" : "neutral");

/** Colunas de `modelos` que o preço fechado trava (a tela deixa só-leitura e o Salvar OMITE do payload — como a trava da Integração). */
export function colunasTravadasPorFechamento(e: EstadoFechamento): Set<string> {
  const s = new Set<string>();
  if (estaFechado(e.preco_varejo)) s.add("preco_venda");
  if (estaFechado(e.preco_atacado)) s.add("preco_atacado");
  return s;
}

/** Rótulo PT da coluna travada por fechamento (para o aviso "foi fechado enquanto você editava"). */
export function rotuloColunaFechada(coluna: string): string {
  return coluna === "preco_atacado" ? "O preço de atacado" : "O preço de venda";
}

/** Aviso PT: a pessoa editou um preço que foi FECHADO no meio da edição — a alteração não foi salva. */
export function toastDescartadasPorFechamento(colunas: readonly string[]): string {
  const rotulos = colunas.map(rotuloColunaFechada);
  const lista = rotulos.length <= 1 ? (rotulos[0] ?? "") : rotulos.join(" e ");
  const verbo = rotulos.length <= 1 ? "foi fechado" : "foram fechados";
  return `${lista} ${verbo} enquanto você editava — essa alteração não foi salva.`;
}

// ── Estado dos botões ─────────────────────────────────────────────────────────────────────────────────────────────────

export type EntradaBotao = {
  /** O fechamento deste botão já está fechado? (o botão vira "Reabrir"). */
  fechado: boolean;
  /** Quem pode: a permissão `fechar_custo`/`fechar_preco` E editar o Planejamento (o servidor exige as duas). Sem ela o botão NEM aparece. */
  permitido: boolean;
  /** Só para preço: o custo está fechado? (fechar preço exige). */
  custoFechado?: boolean;
  /** Há alteração não salva no card (o fechamento fecha o número do SERVIDOR). */
  sujo: boolean;
  /** Uma chamada de fechamento ou o Salvar está em voo. */
  ocupado: boolean;
};

export type EstadoBotao = { visivel: boolean; rotulo: "Fechar" | "Reabrir"; desabilitado: boolean; motivo: string | null };

export const MOTIVO_FECHE_O_CUSTO_PRIMEIRO = "Feche o custo primeiro.";
export const MOTIVO_SALVE_ANTES_DE_FECHAR = "Salve as alterações do card antes de fechar — o fechamento vale o número que está salvo.";

/** Decide o botão do CUSTO. Reabrir não exige rascunho limpo (só fechar fecha "o número salvo"). */
export function estadoBotaoCusto(e: EntradaBotao): EstadoBotao {
  if (!e.permitido) return { visivel: false, rotulo: e.fechado ? "Reabrir" : "Fechar", desabilitado: true, motivo: null };
  if (e.fechado) return { visivel: true, rotulo: "Reabrir", desabilitado: e.ocupado, motivo: null };
  if (e.sujo) return { visivel: true, rotulo: "Fechar", desabilitado: true, motivo: MOTIVO_SALVE_ANTES_DE_FECHAR };
  return { visivel: true, rotulo: "Fechar", desabilitado: e.ocupado, motivo: null };
}

/** Decide o botão de um PREÇO. Fechar exige custo fechado (tooltip "feche o custo primeiro") e rascunho limpo; reabrir é livre. */
export function estadoBotaoPreco(e: EntradaBotao): EstadoBotao {
  if (!e.permitido) return { visivel: false, rotulo: e.fechado ? "Reabrir" : "Fechar", desabilitado: true, motivo: null };
  if (e.fechado) return { visivel: true, rotulo: "Reabrir", desabilitado: e.ocupado, motivo: null };
  if (!e.custoFechado) return { visivel: true, rotulo: "Fechar", desabilitado: true, motivo: MOTIVO_FECHE_O_CUSTO_PRIMEIRO };
  if (e.sujo) return { visivel: true, rotulo: "Fechar", desabilitado: true, motivo: MOTIVO_SALVE_ANTES_DE_FECHAR };
  return { visivel: true, rotulo: "Fechar", desabilitado: e.ocupado, motivo: null };
}

/** Quantos preços estão fechados (a confirmação de reabrir o custo avisa que eles também reabrem). */
export function qtdPrecosFechados(e: EstadoFechamento): number {
  return (estaFechado(e.preco_varejo) ? 1 : 0) + (estaFechado(e.preco_atacado) ? 1 : 0);
}

// ── Ação → RPC ────────────────────────────────────────────────────────────────────────────────────────────────────────

export type AcaoFechamento =
  | { tipo: "fechar_custo" }
  | { tipo: "reabrir_custo" }
  | { tipo: "fechar_preco"; canal: CanalPreco }
  | { tipo: "reabrir_preco"; canal: CanalPreco };

/** Nome da RPC e argumentos de cada ação (o `_modelo_id` entra pelo chamador). */
export function rpcDaAcao(a: AcaoFechamento, modeloId: string): { nome: string; args: Record<string, unknown> } {
  switch (a.tipo) {
    case "fechar_custo": return { nome: "fechar_custo", args: { _modelo_id: modeloId } };
    case "reabrir_custo": return { nome: "reabrir_custo", args: { _modelo_id: modeloId } };
    case "fechar_preco": return { nome: "fechar_preco", args: { _modelo_id: modeloId, _canal: a.canal } };
    case "reabrir_preco": return { nome: "reabrir_preco", args: { _modelo_id: modeloId, _canal: a.canal } };
  }
}

/** Toast de sucesso de cada ação. */
export function textoSucessoAcao(a: AcaoFechamento): string {
  const canal = (c: CanalPreco) => (c === "varejo" ? "varejo" : "atacado");
  switch (a.tipo) {
    case "fechar_custo": return "Custo fechado";
    case "reabrir_custo": return "Custo reaberto (os preços também foram reabertos)";
    case "fechar_preco": return `Preço ${canal(a.canal)} fechado`;
    case "reabrir_preco": return `Preço ${canal(a.canal)} reaberto`;
  }
}

// ---- Filtro "fechado/aberto" na lista do Planejamento (Task 5) ----
/** Opções dos 3 filtros da lista (Custo / Preço varejo / Preço atacado): [] = todos. */
export type StatusFechamentoFiltro = "fechado" | "aberto";
export const OPCOES_FILTRO_FECHAMENTO: { id: StatusFechamentoFiltro; nome: string }[] = [
  { id: "fechado", nome: "Fechado" },
  { id: "aberto", nome: "Aberto" },
];

/** Fechado/aberto de UM fechamento do card (mesma regra do selo: `*_fechado_em` preenchida = fechado; linha parcial/ausente = aberto). */
export function statusFechamentoDe(row: Record<string, unknown> | null | undefined, chave: ChaveFechamento): StatusFechamentoFiltro {
  return texto(row?.[COLUNAS_FECHAMENTO[chave].em]) ? "fechado" : "aberto";
}

/** Predicado do filtro: seleção vazia = passa tudo; senão o status do card tem de estar entre os escolhidos. */
export function passaFiltroFechamento(selecionados: readonly string[], row: Record<string, unknown> | null | undefined, chave: ChaveFechamento): boolean {
  return selecionados.length === 0 || selecionados.includes(statusFechamentoDe(row, chave));
}

// ── E2: a grade da OC ao reabrir o custo (e o Lacrado) ────────────────────────────────────────────────────────────────────────────────────────────────────────
// `reabrir_custo` e `reabrir_lacrado` nunca falham por causa da grade da OC: o custo/lacre reabre e o retorno traz `grade_oc: {aplicou, pulou?, motivo?}` (migration 20261231999740).
// SÓ o `motivo` quer dizer "o espelho foi recusado" (o `motivo` vem SÓ com o código, ex.: `loja_diferente`, sem ':'; o servidor só grava evento na Auditoria quando ele existe). `aplicou` quer dizer
// "mudou alguma coisa": `{aplicou:false, pulou:null}` é o caso comum de produto e card que já estavam iguais à OC, e nesse caso a tela fica em silêncio.
export type GradeOcRetorno = { aplicou?: boolean | null; pulou?: string | null; motivo?: string | null };
/** O retorno das RPCs de reabrir: os pares do card (custo) e/ou o lacre, mais a grade da OC. */
export type RetornoComGradeOc = { grade_oc?: GradeOcRetorno | null };
export const TEXTO_GRADE_OC_NAO_APLICADA = "A grade da OC não pôde ser aplicada; ajuste pela OC.";
/** `pulou:'lacrado'` (sem motivo): o card está lacrado e o servidor deixa a grade da OC para quando o Lacrado for reaberto. */
export const TEXTO_GRADE_OC_CARD_LACRADO = "O card está lacrado: a grade da OC só chega ao produto quando o Lacrado for reaberto.";

/**
 * O aviso quando a grade da OC foi recusada: avisa SÓ quando o retorno traz `motivo` (texto traduzido; sem tradução → o genérico) ou `pulou:'lacrado'` (texto próprio).
 * `aplicou:false` sem motivo e `pulou:null` = nada mudou ou nem havia OC: `null` (silêncio). Motivo sem tradução → o texto genérico.
 */
export function avisoGradeOcDoRetorno(r: RetornoComGradeOc | null | undefined): string | null {
  const g = r?.grade_oc;
  if (!g) return null;
  const motivo = (g.motivo ?? "").trim();
  if (!motivo) return g.pulou === "lacrado" ? TEXTO_GRADE_OC_CARD_LACRADO : null;
  if (motivo === "loja_diferente") return TEXTO_GRADE_OUTRA_LOJA;
  const tradutorP0001 = mensagemGradeComprado("P0001", motivo);
  if (tradutorP0001) return tradutorP0001;
  // 42501: o servidor só manda o código; `integracao_travado` aqui é sempre o das cores do pedido (`variantes`). Os outros códigos de 42501 sem texto próprio ficam no genérico
  // (o texto de permissão do `mensagemErro` não serve: a pessoa tem permissão, o espelho é que foi recusado).
  if (motivo === "integracao_travado" || motivo === "lacrado_grade_travada") {
    const SENT = "\u0000sem-traducao";
    const t = mensagemErro({ code: "42501", message: motivo === "integracao_travado" ? "integracao_travado: variantes" : motivo }, SENT);
    if (t && t !== SENT && t !== motivo) return t;
  }
  return TEXTO_GRADE_OC_NAO_APLICADA;
}
