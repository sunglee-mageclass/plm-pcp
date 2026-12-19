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

// ── O que a trava da grade barra na ficha (Task 6) ───────────────────────────────────────────────────────────────────────
// Card lacrado trava SÓ a grade planejada: a proporção, o total e as células de cada cor, o "Cálculo automático" e as cores do Tecido 1 QUE TÊM GRADE
// (trocar a cor, tirar a cor, trocar o tecido que apaga as cores, tirar o substituto que derruba uma cor). Consumo, %loss, aviamentos, insumos e o resto
// do card seguem editáveis. Funções puras: a ficha (`useFichaBom`) as usa nos handlers e a tela as usa para desabilitar o campo; o servidor barra de qualquer jeito.

/** Uma linha da grade planejada (a cor `variante_numero` do Tecido 1). */
export type LinhaGradeLacre = {
  variante_numero: number;
  grades?: Record<string, number | null | undefined> | null;
  grade_total?: number | null;
};

/** A linha tem alguma peça (total ou célula maior que zero)? */
export function linhaTemPeca(l: LinhaGradeLacre | null | undefined): boolean {
  if (!l) return false;
  if (Number(l.grade_total) > 0) return true;
  return Object.values(l.grades ?? {}).some((v) => Number(v) > 0);
}

/** A cor `numero` do Tecido 1 tem peça na grade planejada? */
export function corTemGrade(grades: readonly LinhaGradeLacre[] | null | undefined, numero: number): boolean {
  return linhaTemPeca((grades ?? []).find((g) => g.variante_numero === numero));
}

/** Alguma cor tem peça na grade planejada? (lacrar grade vazia não faz sentido; também diz se o Tecido 1 tem o que proteger.) */
export function algumaCorTemGrade(grades: readonly LinhaGradeLacre[] | null | undefined): boolean {
  return (grades ?? []).some((g) => linhaTemPeca(g));
}

/** Grade do produto COMPRADO (`useGradeComprado`: ordem da cor → tamanho → quantidade): alguma célula maior que zero? */
export function gradeCompradaTemPeca(g: Record<number | string, Record<string, number | null | undefined> | undefined> | null | undefined): boolean {
  return Object.values(g ?? {}).some((linha) => Object.values(linha ?? {}).some((v) => Number(v) > 0));
}

/** O pedaço do bloco do Tecido que as regras abaixo precisam. */
export type BlocoTecidoLacre = {
  tipo: string;
  numero: number;
  artigo_id: string | null | undefined;
  variantes: readonly (string | null | undefined)[];
  artigoIdsExtra?: readonly string[] | null;
};

/** É o bloco do Tecido 1 (o das cores da grade)? */
export const ehTecido1 = (b: Pick<BlocoTecidoLacre, "tipo" | "numero"> | null | undefined): boolean => !!b && b.tipo === "tecido" && b.numero === 1;

/** Trocar ou tirar a cor do espaço `vIdx` (0 = Variante 1) do Tecido 1 muda a grade? Só se o espaço já tem cor E essa cor tem peça. Pôr cor num espaço vazio passa. */
export function varianteTravadaPeloLacre(a: {
  bloco: BlocoTecidoLacre | null | undefined; vIdx: number; value: string | null | undefined; grades: readonly LinhaGradeLacre[] | null | undefined;
}): boolean {
  if (!ehTecido1(a.bloco)) return false;
  const atual = a.bloco!.variantes[a.vIdx] ?? null;
  if (!atual || (a.value ?? null) === atual) return false;
  return corTemGrade(a.grades, a.vIdx + 1);
}

/** Alguma cor DEPOIS da de número `numero` tem peça na grade planejada? (tirar a cor `numero` empurra as seguintes uma posição para cima.) */
export function algumaCorComGradeDepois(grades: readonly LinhaGradeLacre[] | null | undefined, numero: number): boolean {
  return (grades ?? []).some((g) => g.variante_numero > numero && linhaTemPeca(g));
}

/** Por que a cor do Tecido 1 não pode mudar: `grade` = a cor tem peça; `ordem` = não tem, mas tirá-la mudaria a ordem de uma cor que tem. */
export type MotivoCorLacrada = "grade" | "ordem";

/**
 * Trocar ou tirar a cor do espaço `vIdx` (0 = Variante 1) do Tecido 1, com o card lacrado. `value` vazio = TIRAR a cor (as seguintes sobem uma posição, e a grade
 * segue a cor: a antiga cor 3 vira a 2); `value` com outra cor = TROCAR (a posição não muda). Devolve o motivo da recusa, ou null se passa:
 *  - `grade`: a cor tem peça (trocar ou tirar mexe na grade lacrada);
 *  - `ordem`: a cor NÃO tem peça, mas ao tirá-la uma cor COM peça depois dela mudaria de posição (o banco recusa essa renumeração);
 *  - null: cor vazia, cor sem peça que é trocada, ou cor sem peça depois da última que tem peça (essa pode sair).
 */
export function motivoCorLacrada(a: {
  bloco: BlocoTecidoLacre | null | undefined; vIdx: number; value: string | null | undefined; grades: readonly LinhaGradeLacre[] | null | undefined;
}): MotivoCorLacrada | null {
  if (!ehTecido1(a.bloco)) return null;
  const atual = a.bloco!.variantes[a.vIdx] ?? null;
  if (!atual || (a.value ?? null) === atual) return null;
  if (corTemGrade(a.grades, a.vIdx + 1)) return "grade";
  if (!a.value && algumaCorComGradeDepois(a.grades, a.vIdx + 1)) return "ordem";
  return null;
}

/** Texto (português simples) de cada motivo, para o "i" ao lado da cor. Os dois apontam o caminho: reabrir o lacrado. */
export const TEXTO_COR_COM_GRADE = "Esta cor tem grade lacrada. Para trocar ou tirar a cor, reabra o lacrado.";
export const TEXTO_COR_MUDARIA_ORDEM =
  "Não dá para tirar esta cor: as cores com grade que vêm depois dela mudariam de posição na grade lacrada. Para tirar, reabra o lacrado.";
export const textoMotivoCorLacrada = (m: MotivoCorLacrada): string => (m === "grade" ? TEXTO_COR_COM_GRADE : TEXTO_COR_MUDARIA_ORDEM);

/** Tirar o tecido substituto `artigoId` do Tecido 1 derruba (zera) alguma cor que tem peça? As cores dele saem do bloco e a grade ficaria sem dono. */
export function substitutoTravadoPeloLacre(a: {
  bloco: BlocoTecidoLacre | null | undefined; artigoId: string; grades: readonly LinhaGradeLacre[] | null | undefined; varianteArtigoMap: Record<string, string> | null | undefined;
}): boolean {
  if (!ehTecido1(a.bloco)) return false;
  return a.bloco!.variantes.some((v, i) => !!v && a.varianteArtigoMap?.[v] === a.artigoId && corTemGrade(a.grades, i + 1));
}

/**
 * O `patch` do bloco muda a grade do Tecido 1? (a) trocar o tecido principal apaga todas as cores — só trava se alguma cor tem peça; (b) trocar ou tirar uma cor
 * (`motivoCorLacrada`: cor com peça = `grade`; cor sem peça que vem antes de uma com peça = `ordem`); (c) tirar um substituto que tem cor com peça. Mudar consumo, %loss, multiplicador etc. passa. Só vale para o Tecido 1 (forro, entretela e Tecido 2/3 não levam grade).
 */
export function patchBlocoTravadoPeloLacre(a: {
  bloco: BlocoTecidoLacre | null | undefined;
  patch: { artigo_id?: string | null; artigoIdsExtra?: readonly string[] | null; variantes?: readonly (string | null | undefined)[] };
  grades: readonly LinhaGradeLacre[] | null | undefined;
  varianteArtigoMap: Record<string, string> | null | undefined;
}): boolean {
  const { bloco, patch, grades, varianteArtigoMap } = a;
  if (!ehTecido1(bloco)) return false;
  if (patch.artigo_id !== undefined && (patch.artigo_id ?? null) !== (bloco!.artigo_id ?? null) && algumaCorTemGrade(grades)) return true;
  if (patch.variantes !== undefined) {
    for (let i = 0; i < bloco!.variantes.length; i += 1) {
      // A MESMA regra do `updateBlockVariante` (`motivoCorLacrada`): `grade` (a cor tem peça) E `ordem` (tirar uma cor sem peça que vem antes de uma com peça renumera a grade; o banco recusa).
      if (motivoCorLacrada({ bloco, vIdx: i, value: patch.variantes[i] ?? null, grades })) return true;
    }
  }
  if (patch.artigoIdsExtra !== undefined) {
    const ficam = new Set(patch.artigoIdsExtra ?? []);
    for (const id of bloco!.artigoIdsExtra ?? []) {
      if (!ficam.has(id) && substitutoTravadoPeloLacre({ bloco, artigoId: id, grades, varianteArtigoMap })) return true;
    }
  }
  return false;
}

/**
 * A cópia do "Importar dados" mexe no que o lacre trava? Grade (e a proporção que vem com ela) ou Artigo/Variantes do tecido (trocar o tecido apaga as cores; trocar as cores renumera a grade).
 * `campos` = as chaves do `construirCopia` (`"grade"`, `tecido:<tipo>:<n>:artigo|consumo|variantes`). Consumo, aviamentos, insumos, observações e custos adicionais passam.
 */
export function importarMexeNaGradeLacrada(patch: { grades?: unknown; proporcoes?: unknown }, campos: ReadonlySet<string> | readonly string[]): boolean {
  if (patch.grades !== undefined || patch.proporcoes !== undefined) return true;
  for (const c of campos) {
    if (c === "grade") return true;
    if (/^tecido:tecido:\d+:(artigo|variantes)$/.test(c)) return true;
  }
  return false;
}

/** O P0409 de `fechar_lacrado` (`conflito_versao: modelo`): alguém salvou o card depois de a tela abrir. */
export function ehConflitoVersaoLacrado(e: unknown): boolean {
  const x = e as { code?: unknown; message?: unknown; error?: { code?: unknown; message?: unknown } } | null | undefined;
  const code = String(x?.code ?? x?.error?.code ?? "");
  const msg = String(x?.message ?? x?.error?.message ?? "");
  return code === "P0409" || /^conflito_versao\b/.test(msg);
}

// ── Textos do pedido de confirmação (Fechar e Reabrir) ───────────────────────────────────────────────────────────────────
export const TEXTO_FECHAR_LACRADO = {
  titulo: "Fechar o produto?",
  descricao:
    "O produto passa a ser Lacrado e a grade planejada fica travada: cores, tamanhos, quantidades e proporção não poderão ser alterados. Para mudar a grade depois, será preciso reabrir o lacrado.",
  confirmar: "Fechar produto",
  cancelar: "Cancelar",
  destrutivo: false,
} as const;
export const TEXTO_REABRIR_LACRADO = {
  titulo: "Reabrir o lacrado?",
  descricao: "A grade planejada volta a poder ser alterada e o produto deixa de aparecer como Lacrado. Depois é só fechar de novo.",
  confirmar: "Reabrir lacrado",
  cancelar: "Cancelar",
  destrutivo: false,
} as const;
