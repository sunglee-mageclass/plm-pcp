// Lacrado: botão Fechar/Reabrir que trava a grade planejada (dez/2026).
// Spec: docs/superpowers/specs/2026-12-18-lacrado-fechar-trava-grade-design.md · plano: docs/superpowers/plans/2026-12-18-lacrado-fechar-trava-grade.md.
//
// Funções PURAS (sem React nem Supabase): o que o botão, o texto da trava e a linha em cache do Sheet do Planejamento leem.
// A VERDADE é `modelos.lacrado` (boolean NOT NULL) + `lacrado_em`/`lacrado_por_nome` (só informam quando e quem; lacrado ANTIGO tem os dois vazios e
// continua lacrado — mostra "Fechado" sem nome). O status "Lacrado" que a tela mostra é DERIVADO (`statusExibido`, `@/lib/status-planejamento`).
// O servidor é a autoridade (RPCs `fechar_lacrado`/`reabrir_lacrado`, gatilho da grade, permissão); a tela só espelha.

/** Chave da permissão própria (a mesma para fechar e reabrir). Admin da loja NÃO fura; só quem tem EDITAR dela concede (regime das chaves de fechamento). */
export const CHAVE_FECHAR_LACRADO = "criacao_planejamento:fechar_lacrado" as const;
/** Rótulo da permissão no editor de permissões e nos textos. */
export const ROTULO_PERMISSAO_LACRADO = "Fechar/reabrir lacrado";

/** O lacre do card: `lacrado` é a verdade; `em`/`porNome` só informam (lacrado antigo = os dois nulos). */
export type Lacre = { lacrado: boolean; em: string | null; porNome: string | null };

const texto = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t === "" ? null : t;
};

/** Lê o lacre da linha de `modelos` (a do `select("*")` do Sheet ou uma linha parcial). Só o booleano `true` lacra; card aberto ignora nome/data. */
export function lacreDaLinha(
  m: { lacrado?: boolean | null; lacrado_em?: string | null; lacrado_por_nome?: string | null } | null | undefined,
): Lacre {
  if (m?.lacrado !== true) return { lacrado: false, em: null, porNome: null };
  return { lacrado: true, em: texto(m.lacrado_em), porNome: texto(m.lacrado_por_nome) };
}

const FUSO_PADRAO = "America/Sao_Paulo";

/** "dd/mm hh:mm" no fuso informado (o da loja); fuso que o Intl não conhece cai em São Paulo; ISO inválido → null. */
function ddmmHhmm(iso: string | null, fuso: string): string | null {
  if (!iso) return null;
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return null;
  const formatar = (timeZone: string) =>
    new Intl.DateTimeFormat("pt-BR", { timeZone, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(t);
  let partes: Intl.DateTimeFormatPart[];
  try { partes = formatar(fuso || FUSO_PADRAO); } catch { partes = formatar(FUSO_PADRAO); } // RangeError: fuso desconhecido
  const p = (tipo: string) => partes.find((x) => x.type === tipo)?.value ?? "";
  return `${p("day")}/${p("month")} ${p("hour")}:${p("minute")}`;
}

/**
 * Texto de quem fechou, ao lado do botão: "Fechado por Fulano, dd/mm hh:mm". Lacrado ANTIGO (sem nome nem data) = só "Fechado". Parciais:
 * "Fechado por Fulano" (sem data) e "Fechado em dd/mm hh:mm" (sem nome). Card aberto = texto vazio.
 */
export function textoLacre(l: Lacre, tz: string): string {
  if (!l.lacrado) return "";
  const quando = ddmmHhmm(l.em, tz);
  if (l.porNome && quando) return `Fechado por ${l.porNome}, ${quando}`;
  if (l.porNome) return `Fechado por ${l.porNome}`;
  if (quando) return `Fechado em ${quando}`;
  return "Fechado";
}

/** Aviso da grade travada (faixa na tela e texto da recusa do banco). Sem o nome (lacrado antigo): "…produto lacrado. Para mudar…". */
export function textoGradeLacrada(l: Pick<Lacre, "porNome">): string {
  const quem = texto(l.porNome);
  return `Grade travada: produto lacrado${quem ? ` por ${quem}` : ""}. Para mudar a grade, reabra o lacrado.`;
}

// ── Estado do botão ───────────────────────────────────────────────────────────────────────────────────────────────────

export const MOTIVO_LACRADO_SEM_PERMISSAO = `Você não tem a permissão ${ROTULO_PERMISSAO_LACRADO}.`;
export const MOTIVO_LACRADO_SALVE_ANTES = "Salve as alterações do card antes.";
export const MOTIVO_LACRADO_REPROVADO = "Produto reprovado não pode ser fechado.";
export const MOTIVO_LACRADO_SEM_GRADE = "Preencha a grade do produto antes de fechar.";

export type EntradaBotaoLacrado = {
  lacre: Lacre;
  /** `canEdit(CHAVE_FECHAR_LACRADO)` (super admin passa; admin da loja NÃO). O servidor confere de novo. */
  podeFechar: boolean;
  /** Há alteração não salva no card (fechar e reabrir valem o que está SALVO). */
  sujo: boolean;
  /** Uma chamada de fechar/reabrir (ou o Salvar) está em voo. */
  ocupado: boolean;
  /** Reprovado (status do Planejamento OU etapa do Desenvolvimento): não se fecha; reabrir um lacrado reprovado segue livre. */
  reprovado: boolean;
  /** Alguma cor com peça na grade planejada (lacrar grade vazia não faz sentido). Só vale para fechar. */
  temGrade: boolean;
};
export type EstadoBotaoLacrado = { rotulo: "Fechar" | "Reabrir"; desabilitado: boolean; motivo: string | null };

/**
 * Decide o botão. Ele NUNCA some: sem permissão aparece desabilitado com o motivo (spec). Ordem do motivo: permissão → alteração não salva
 * (bloqueia fechar E reabrir) → reprovado → sem grade (só fechar) → ocupado (desabilita sem motivo).
 */
export function estadoBotaoLacrado(a: EntradaBotaoLacrado): EstadoBotaoLacrado {
  const fechado = a.lacre.lacrado;
  const rotulo = fechado ? "Reabrir" : "Fechar";
  if (!a.podeFechar) return { rotulo, desabilitado: true, motivo: MOTIVO_LACRADO_SEM_PERMISSAO };
  if (a.sujo) return { rotulo, desabilitado: true, motivo: MOTIVO_LACRADO_SALVE_ANTES };
  if (!fechado && a.reprovado) return { rotulo, desabilitado: true, motivo: MOTIVO_LACRADO_REPROVADO };
  if (!fechado && !a.temGrade) return { rotulo, desabilitado: true, motivo: MOTIVO_LACRADO_SEM_GRADE };
  return { rotulo, desabilitado: a.ocupado, motivo: null };
}

// ── Ação → RPC e retrato em cache ─────────────────────────────────────────────────────────────────────────────────────

export type AcaoLacrado = "fechar" | "reabrir";

/** Retorno jsonb das 2 RPCs: o estado do card depois da chamada. */
export type RetornoLacrado = { lacrado: boolean; em: string | null; por_nome: string | null; rev?: number | null };

/** Nome e argumentos da RPC. `fechar_lacrado` leva o `rev` que a tela mostra (`_rev_base`: outra pessoa salvou no meio = P0409); `reabrir_lacrado` não. */
export function rpcLacrado(acao: AcaoLacrado, modeloId: string, rev: number): { nome: string; args: Record<string, unknown> } {
  return acao === "fechar"
    ? { nome: "fechar_lacrado", args: { _modelo_id: modeloId, _rev_base: rev } }
    : { nome: "reabrir_lacrado", args: { _modelo_id: modeloId } };
}

/** Mescla o retorno da RPC na linha do card em cache (a tela muda na hora; a releitura confirma). `rev` só entra se vier um número. */
export function aplicarRetornoLacre<T extends Record<string, unknown>>(linha: T, retorno: RetornoLacrado | null | undefined): T {
  if (!retorno) return linha;
  const out: Record<string, unknown> = {
    ...linha,
    lacrado: retorno.lacrado === true,
    lacrado_em: texto(retorno.em),
    lacrado_por_nome: texto(retorno.por_nome),
  };
  if (typeof retorno.rev === "number" && Number.isFinite(retorno.rev)) out.rev = retorno.rev;
  return out as T;
}

/** Toast de sucesso de cada ação. */
export const textoSucessoLacrado = (acao: AcaoLacrado): string => (acao === "fechar" ? "Produto lacrado" : "Lacrado reaberto");
/** Aviso quando o `fechar_lacrado` volta P0409 (alguém salvou o card depois de a tela abrir). */
export const TEXTO_LACRADO_OUTRA_PESSOA_SALVOU = "Outra pessoa salvou; confira a grade e feche de novo";
