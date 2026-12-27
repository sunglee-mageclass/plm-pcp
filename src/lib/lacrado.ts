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
/** Tem a chave do Lacrado, mas só LÊ o Planejamento: o que falta é poder editar a página, não a chave. */
export const MOTIVO_LACRADO_SO_LE = "Você precisa poder editar o Planejamento.";
/** O card está sendo lido de novo (por exemplo, logo depois do Salvar): o `rev` que a tela tem ainda pode ser o antigo. */
export const MOTIVO_LACRADO_ATUALIZANDO = "Atualizando o card…";

export type EntradaBotaoLacrado = {
  lacre: Lacre;
  /** `canEdit(CHAVE_FECHAR_LACRADO)` (super admin passa; admin da loja NÃO). O servidor confere de novo. */
  podeFechar: boolean;
  /** Pode editar a página do Planejamento (o servidor também exige). Omitido = pode (só muda o motivo mostrado a quem tem a chave e só lê a página). */
  podeEditarPagina?: boolean;
  /** O card está sendo relido agora (`isFetching`): até a releitura chegar o `rev` da tela pode estar atrás do servidor e o Fechar daria um "Outra pessoa salvou" falso. */
  atualizando?: boolean;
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
 * Decide o botão. Ele NUNCA some: sem permissão aparece desabilitado com o motivo (spec). Ordem do motivo: permissão (a chave, depois poder editar a
 * página) → alteração não salva (bloqueia fechar E reabrir) → card sendo relido → reprovado → sem grade (só fechar) → ocupado (desabilita sem motivo).
 */
export function estadoBotaoLacrado(a: EntradaBotaoLacrado): EstadoBotaoLacrado {
  const fechado = a.lacre.lacrado;
  const rotulo = fechado ? "Reabrir" : "Fechar";
  if (!a.podeFechar) return { rotulo, desabilitado: true, motivo: MOTIVO_LACRADO_SEM_PERMISSAO };
  if (a.podeEditarPagina === false) return { rotulo, desabilitado: true, motivo: MOTIVO_LACRADO_SO_LE };
  if (a.sujo) return { rotulo, desabilitado: true, motivo: MOTIVO_LACRADO_SALVE_ANTES };
  if (a.atualizando) return { rotulo, desabilitado: true, motivo: MOTIVO_LACRADO_ATUALIZANDO };
  if (!fechado && a.reprovado) return { rotulo, desabilitado: true, motivo: MOTIVO_LACRADO_REPROVADO };
  if (!fechado && !a.temGrade) return { rotulo, desabilitado: true, motivo: MOTIVO_LACRADO_SEM_GRADE };
  return { rotulo, desabilitado: a.ocupado, motivo: null };
}

// ── Ação → RPC e retrato em cache ─────────────────────────────────────────────────────────────────────────────────────

export type AcaoLacrado = "fechar" | "reabrir";

/** Retorno jsonb das 2 RPCs: o estado do card depois da chamada. */
export type RetornoLacrado = { lacrado: boolean; em: string | null; por_nome: string | null; rev?: number | null; /** E2: a grade da OC ao reabrir (`avisoGradeOcDoRetorno`). */ grade_oc?: import("@/lib/fechamento").GradeOcRetorno | null };

/** Nome e argumentos da RPC. `fechar_lacrado` leva o `rev` que a tela mostra (`_rev_base`: outra pessoa salvou no meio = P0409); `reabrir_lacrado` não. */
export function rpcLacrado(acao: AcaoLacrado, modeloId: string, rev: number): { nome: string; args: Record<string, unknown> } {
  return acao === "fechar"
    ? { nome: "fechar_lacrado", args: { _modelo_id: modeloId, _rev_base: rev } }
    : { nome: "reabrir_lacrado", args: { _modelo_id: modeloId } };
}

/**
 * Mescla o retorno da RPC na linha do card em cache (a tela muda na hora; a releitura confirma). `rev` só entra se vier um número.
 * Se o card em cache já está MAIS NOVO que o retorno (outra pessoa salvou e a releitura dela entrou antes), a linha fica como está: aplicar
 * o retorno faria o `rev` (e o lacre) voltarem no tempo, e o próximo Salvar levaria um conflito à toa.
 */
export function aplicarRetornoLacre<T extends Record<string, unknown>>(linha: T, retorno: RetornoLacrado | null | undefined): T {
  if (!retorno) return linha;
  const revCache = Number(linha.rev);
  if (typeof retorno.rev === "number" && Number.isFinite(retorno.rev) && Number.isFinite(revCache) && revCache > retorno.rev) return linha;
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

// ── Enviar Ordem de Criação com o produto lacrado ────────────────────────────────────────────────────────────────────────
/**
 * Com o card lacrado a tela mostra o Status "Lacrado" em caixa de leitura — não há onde "definir o Status". O gate do Enviar Ordem continua o mesmo (o banco
 * pede `planejado`/`aprovado` no valor GRAVADO); só o texto muda para apontar o caminho que a pessoa consegue seguir. `rotuloGravado` = o Status gravado ("Em planejamento").
 */
export const textoGateOrdemLacrado = (rotuloGravado: string): string =>
  `Reabra o lacrado e defina o Status como "Em desenvolvimento" ou "Aprovado" (o Status gravado hoje é "${rotuloGravado}"; a tela mostra "Lacrado").`;

// ── Lacre que chega com a tela suja (I1) ─────────────────────────────────────────────────────────────────────────────────
// Outra pessoa fecha o produto enquanto esta tela tem grade, proporção ou cores do Tecido 1 NÃO salvas: a parte travada volta ao valor do servidor (o resto do
// rascunho fica) — senão a célula digitada fica presa, o Salvar inteiro é recusado e o Reabrir pede "salve antes". Funções puras; quem as usa é a ficha + o Sheet.

/** Uma linha só conta como grade se tem peça (o banco descarta a linha zerada ao gravar); compara total digitado e células. */
function canonGrades(grades: readonly LinhaGradeLacre[] | null | undefined): string {
  const linhas = (grades ?? []).filter((l) => linhaTemPeca(l)).map((l) => ({
    n: l.variante_numero,
    t: Number(l.grade_total) || 0,
    g: Object.entries(l.grades ?? {}).map(([k, v]) => [k, Number(v) || 0] as const).filter(([, v]) => v > 0).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  }));
  linhas.sort((a, b) => a.n - b.n);
  return JSON.stringify(linhas);
}

/** As duas grades têm as mesmas peças (mesmas linhas com peça, o mesmo total digitado e as mesmas células)? */
export const gradesDePecasIguais = (a: readonly LinhaGradeLacre[] | null | undefined, b: readonly LinhaGradeLacre[] | null | undefined): boolean => canonGrades(a) === canonGrades(b);

/** As duas proporções são a mesma? Tamanho ausente conta como 0; valor em texto vira número. */
export function proporcoesIguais(a: Record<string, unknown> | null | undefined, b: Record<string, unknown> | null | undefined): boolean {
  const chaves = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
  for (const k of chaves) if ((Number(a?.[k]) || 0) !== (Number(b?.[k]) || 0)) return false;
  return true;
}

/**
 * O que, na tela, está diferente do servidor E o lacre trava: `grade` = as peças (células e total); `cores` = o tecido, as cores ou os substitutos do Tecido 1 de um jeito que
 * o lacre barraria (a MESMA regra de `patchBlocoTravadoPeloLacre`, medida com a grade do SERVIDOR: cor posta em espaço vazio, ou cor sem peça tirada depois da última com peça, passam e ficam).
 * `bloco` = o bloco do Tecido 1 (null = não há o que comparar nas cores).
 */
export function divergenciaTravadaPeloLacre(a: {
  local: { grades: readonly LinhaGradeLacre[] | null | undefined; bloco: BlocoTecidoLacre | null | undefined };
  servidor: { grades: readonly LinhaGradeLacre[] | null | undefined; bloco: BlocoTecidoLacre | null | undefined };
  varianteArtigoMap: Record<string, string> | null | undefined;
}): { grade: boolean; cores: boolean } {
  const grade = !gradesDePecasIguais(a.local.grades, a.servidor.grades);
  const { local, servidor } = a;
  const cores = !!local.bloco && !!servidor.bloco && ehTecido1(local.bloco) && ehTecido1(servidor.bloco)
    && patchBlocoTravadoPeloLacre({
      bloco: servidor.bloco,
      patch: { artigo_id: local.bloco.artigo_id, variantes: local.bloco.variantes, artigoIdsExtra: local.bloco.artigoIdsExtra ?? [] },
      grades: servidor.grades,
      varianteArtigoMap: a.varianteArtigoMap,
    });
  return { grade, cores };
}

/**
 * O bloco do Tecido 1 da tela com o tecido, as cores, os substitutos e o que anda junto com elas (multiplicador, OC e casamento, que são por posição de cor) do SERVIDOR.
 * Consumo, % loss e o resto do bloco ficam como a pessoa digitou. Não muda o original (o custo previsto, que depende do tecido, é refeito por quem aplica).
 */
export function blocoComCoresDoServidor<B extends BlocoTecidoLacre>(local: B, servidor: B): B {
  const s = servidor as B & { multiplicadores?: unknown; oc_links?: unknown; complementas?: unknown };
  const out: Record<string, unknown> = {
    ...local,
    artigo_id: servidor.artigo_id,
    artigoIdsExtra: [...(servidor.artigoIdsExtra ?? [])],
    variantes: [...servidor.variantes],
  };
  for (const k of ["multiplicadores", "oc_links", "complementas"] as const) if (s[k] !== undefined) out[k] = JSON.parse(JSON.stringify(s[k]));
  return out as B;
}

/**
 * Aviso (toast) quando o lacre chega e a tela volta ao que está salvo. UM texto só para as duas telas (o Sheet e a lista Excel da grade da revenda).
 * - `digitadoGrade` / `digitadoCores` (N-1): se a pessoa tinha mudado ESSA parte e isso foi desfeito. Cada parte tem o seu: o aviso diz "desfeitas" só do que era dela e "atualizada(s)" do resto.
 *   `digitado` é o atalho para as duas (padrão sim); `digitadoGrade`/`digitadoCores` mandam sobre ele.
 * - `grade` (padrão sim) e `cores`: o que voltou. As cores e a OC do Tecido 1 só entram quando de fato voltaram; a parte que não voltou nunca entra na frase.
 * - `nome`: o produto (N-3: o Sheet também o traz — o aviso pode chegar com o Sheet já fechado).
 * - sem `grade` e sem `cores`: só havia um pedido de confirmação aberto, que foi cancelado.
 */
export const textoDesfeitoPeloLacre = (
  porNome: string | null | undefined,
  o?: { nome?: string | null; grade?: boolean; cores?: boolean; digitado?: boolean; digitadoGrade?: boolean; digitadoCores?: boolean },
): string => {
  const quem = texto(porNome);
  const nome = texto(o?.nome);
  const grade = o?.grade ?? true;
  const cores = o?.cores ?? false;
  const gradeDela = grade && (o?.digitadoGrade ?? o?.digitado ?? true);
  const coresDela = cores && (o?.digitadoCores ?? o?.digitado ?? true);
  const base = `Este produto${nome ? ` (${nome})` : ""} foi lacrado${quem ? ` por ${quem}` : ""}`;
  if (!grade && !cores) return `${base}: o pedido de confirmação que estava aberto foi cancelado.`;
  const desfeitas = gradeDela && coresDela ? "na grade, nas cores e na OC do Tecido 1" : coresDela ? "nas cores e na OC do Tecido 1" : gradeDela ? "na grade" : null;
  const gradeAtual = grade && !gradeDela;
  const coresAtual = cores && !coresDela;
  const atualizadas = gradeAtual && coresAtual
    ? "a grade, as cores e a OC do Tecido 1 desta tela foram atualizadas"
    : coresAtual ? "as cores e a OC do Tecido 1 desta tela foram atualizadas" : gradeAtual ? "a grade desta tela foi atualizada" : null;
  if (desfeitas && atualizadas) {
    return `${base}: as mudanças que você não tinha salvo ${desfeitas} foram desfeitas, e ${atualizadas} para o que está salvo. O resto do que você digitou continua.`;
  }
  if (desfeitas) return `${base}: as mudanças que você não tinha salvo ${desfeitas} foram desfeitas. O resto do que você digitou continua.`;
  return `${base}: ${atualizadas} para o que está salvo.`;
};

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

// ── Pedido da OC do produto COMPRADO com o produto lacrado (migration 20261231510000, D12 a D14) ────────────────────────────
// O banco trava a PEDIDA e a quantidade total do item da OC cujo produto tem o card lacrado (`lacrado_pedido_travado`) e recusa um pedido que sairia
// diferente da grade lacrada (`lacrado_pedido_difere`). Recebido, defeito, valores, desconto e o resto do item seguem livres. Textos e avisos da tela:

/** Faixa do item da OC e texto da recusa do banco. Sem o nome (lacrado antigo): "…produto lacrado. Para mudar…". */
export function textoPedidoLacrado(l: Pick<Lacre, "porNome">): string {
  const quem = texto(l.porNome);
  return `Pedido travado: produto lacrado${quem ? ` por ${quem}` : ""}. Para mudar o pedido, reabra o lacrado.`;
}

/** Recusa `lacrado_pedido_difere`: o pedido que nasceria não bate com a grade lacrada. `produto` = nome do produto (HINT do banco), quando há. */
export function textoPedidoDifere(produto: string | null | undefined): string {
  const nome = texto(produto);
  return `O pedido ${nome ? `de ${nome}` : "deste produto"} sairia diferente da grade lacrada. Reabra o lacrado, acerte a quantidade do produto ou a grade e feche de novo.`;
}

/** Texto do botão "Tirar da OC" (e "Desvincular OC" do card) desabilitado: o item tem peça pedida e o produto está lacrado. */
export const MOTIVO_LACRADO_NAO_SAI_DA_OC = "Produto lacrado: reabra o lacrado para tirar da OC";
/** Texto do botão "Excluir" da OC desabilitado: algum produto da OC está lacrado e tem peça pedida. */
export const MOTIVO_LACRADO_NAO_EXCLUI_OC = "Há produto lacrado: reabra o lacrado para excluir a OC";
/** Dica da marca (cadeado) numa cor com pedido de produto lacrado: sem lixinho, mesmo no item já recebido. */
export const MOTIVO_LACRADO_VARIANTE_NAO_SAI = "Cor com pedido de produto lacrado: reabra o lacrado para tirar";

/**
 * Recusa de EXCLUIR a OC (o banco diz `lacrado_pedido_travado` porque tirar o item mexeria no pedido): nomeia o produto (HINT do banco) e, se houver, quem
 * lacrou (DETAIL). Sem o nome do produto: "Há produto lacrado…". É o texto do toast; o botão desabilitado usa `MOTIVO_LACRADO_NAO_EXCLUI_OC`.
 */
export function textoLacradoNaoExcluiOc(l: { produto?: string | null; porNome?: string | null }): string {
  const nome = texto(l.produto);
  const quem = texto(l.porNome);
  return `${nome ? `${nome} está lacrado` : "Há produto lacrado"}${quem ? ` por ${quem}` : ""}. Reabra o lacrado para excluir a OC.`;
}

/** Recusa de TIRAR o produto da OC com o nome que o banco deu (HINT): tirar salva a OC inteira, então o lacrado pode ser OUTRO produto dela. Botão desabilitado = `MOTIVO_LACRADO_NAO_SAI_DA_OC`. */
export function textoLacradoNaoSaiDaOc(l: { produto: string; porNome?: string | null }): string {
  const quem = texto(l.porNome);
  return `${l.produto.trim()} está lacrado${quem ? ` por ${quem}` : ""}. Reabra o lacrado para tirar da OC.`;
}

/** Aviso (toast) quando o lacre chega com a OC aberta e a tela devolve só a pedida e a quantidade ao servidor (I1). Nomeia o produto e, se houver, quem fechou. */
export function textoPedidoDesfeitoPeloLacre(produto: string | null | undefined, porNome: string | null | undefined): string {
  const nome = texto(produto) ?? "O produto";
  const quem = texto(porNome);
  return `${nome} foi lacrado${quem ? ` por ${quem}` : ""}: as mudanças no pedido dele foram desfeitas.`;
}

/** Recusa `lacrado_card_excluir` (42501): o card do produto lacrado não se exclui. Sem o nome de quem lacrou (lacrado antigo): "…está fechado (Lacrado). Reabra…". */
export function textoCardLacradoNaoExclui(l: Pick<Lacre, "porNome">): string {
  const quem = texto(l.porNome);
  return `Este produto está fechado (Lacrado)${quem ? ` por ${quem}` : ""}. Reabra o lacrado para excluir.`;
}
