// Filtros da Auditoria global: o estado da tela → o JSON que a RPC `auditoria_listar` aceita. O contrato tem EXATAMENTE 8 chaves (migration 650000, `_auditoria_where`);
// chave fora delas é erro de tipo aqui (o banco hoje ignoraria em silêncio, mas pode passar a recusar). A lista é montada do zero, chave a chave — nunca por cópia
// do que a tela tiver a mais. O período é o dia da LOJA: `de` = meia-noite local do 1º dia, `ate` = meia-noite local do dia DEPOIS do último (janela [de, ate)).
// Puro: sem React, sem Supabase.
import { AREAS, type AreaAuditoria } from "@/lib/auditoria/areas";
import type { GrupoAuditoria } from "@/lib/auditoria/leitor";
import { VERBOS_NO_FILTRO, type VerboBanco } from "@/lib/auditoria/verbos";

/** As únicas chaves de filtro que a RPC lê. */
export const CHAVES_FILTRO_RPC = ["busca", "user_id", "de", "ate", "verbos", "areas", "tenant_id", "mostrar_sistema"] as const;

/** O filtro como a RPC recebe. Sem assinatura de índice: uma chave fora das 8 não compila. */
export interface FiltrosAuditoriaRpc {
  /** texto livre, 3 caracteres ou mais */
  busca?: string;
  /** uuid da pessoa, ou "sistema" */
  user_id?: string;
  /** início do período (inclusive), com deslocamento: `2026-12-19T00:00:00-03:00` */
  de?: string;
  /** fim do período (EXCLUSIVO), com deslocamento */
  ate?: string;
  verbos?: VerboBanco[];
  areas?: AreaAuditoria[];
  /** só tem efeito para o super admin */
  tenant_id?: string;
  mostrar_sistema?: boolean;
}

// Trava de tipo: a lista de chaves e o `keyof` do filtro são EXATAMENTE as mesmas (as 2 pontas). Acrescentar/tirar uma chave só de um lado não compila.
// Mora aqui, em `src`, porque os testes não passam pelo `tsc`.
type MesmasChaves<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
const CHAVES_CONFEREM: MesmasChaves<(typeof CHAVES_FILTRO_RPC)[number], keyof FiltrosAuditoriaRpc> = true;
void CHAVES_CONFEREM;

export const TAMANHO_MINIMO_BUSCA = 3;
export const PESSOA_SISTEMA = "sistema";

/** O que a tela guarda enquanto a pessoa mexe nos filtros. */
export interface FiltrosTela {
  busca: string;
  /** uuid da pessoa, `PESSOA_SISTEMA` ou vazio (todas) */
  pessoa: string | null;
  /** dia (aaaa-mm-dd, no fuso da loja) ou vazio */
  deDia: string;
  ateDia: string;
  verbos: string[];
  areas: string[];
  /** loja escolhida (só super admin) ou vazio */
  tenantId: string | null;
  mostrarSistema: boolean;
}

export const FILTROS_TELA_VAZIOS: FiltrosTela = { busca: "", pessoa: null, deDia: "", ateDia: "", verbos: [], areas: [], tenantId: null, mostrarSistema: false };

const CHAVES: ReadonlySet<string> = new Set(CHAVES_FILTRO_RPC);

/** Garante que o objeto só tem chaves do contrato (`false` = erro de tipo). */
export function filtrosRpcValidos(f: unknown): f is FiltrosAuditoriaRpc {
  if (f === null || typeof f !== "object" || Array.isArray(f)) return false;
  return Object.keys(f).every((k) => CHAVES.has(k));
}

// ── período no fuso da loja ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

const DIA_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Dia do calendário válido (rejeita 2026-13-40 e 2026-02-30). */
function diaValido(dia: string): boolean {
  const m = DIA_RE.exec(dia);
  if (!m) return false;
  const [a, me, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(a, me - 1, d));
  return t.getUTCFullYear() === a && t.getUTCMonth() === me - 1 && t.getUTCDate() === d;
}

/** Deslocamento do fuso em minutos (positivo = à frente do UTC) no instante `t`. */
function deslocamentoMin(fuso: string, t: Date): number {
  const p: Record<string, string> = {};
  for (const x of new Intl.DateTimeFormat("en-US", { timeZone: fuso, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(t)) {
    p[x.type] = x.value;
  }
  return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - t.getTime()) / 60000;
}

const dois = (n: number) => String(Math.abs(n)).padStart(2, "0");
function textoDoDeslocamento(min: number): string {
  return `${min < 0 ? "-" : "+"}${dois(Math.trunc(Math.abs(min) / 60))}:${dois(Math.abs(min) % 60)}`;
}

/**
 * Meia-noite do `dia` NO FUSO da loja, escrita com o deslocamento ("2026-12-19T00:00:00-03:00"). O banco recebe o instante certo mesmo em fuso com horário
 * de verão (o deslocamento é conferido duas vezes: o do meio-dia UTC pode não ser o da meia-noite local). Dia inválido = `null`.
 */
export function inicioDoDiaNoFuso(dia: string, fuso: string): string | null {
  if (!diaValido(dia)) return null;
  const [a, me, d] = dia.split("-").map(Number);
  const relogio = Date.UTC(a, me - 1, d, 0, 0, 0); // "00:00" tratado como se fosse UTC
  let desloc = deslocamentoMin(fuso, new Date(relogio));
  desloc = deslocamentoMin(fuso, new Date(relogio - desloc * 60000));
  return `${dia}T00:00:00${textoDoDeslocamento(desloc)}`;
}

/** O dia seguinte (aaaa-mm-dd), pelo calendário. */
export function diaSeguinte(dia: string): string {
  const [a, me, d] = dia.split("-").map(Number);
  return new Date(Date.UTC(a, me - 1, d + 1)).toISOString().slice(0, 10);
}

/** O dia (aaaa-mm-dd) em que o instante cai no fuso da loja. */
function diaNoFuso(t: Date, fuso: string): string {
  const p: Record<string, string> = {};
  for (const x of new Intl.DateTimeFormat("en-US", { timeZone: fuso, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(t)) p[x.type] = x.value;
  return `${p.year}-${p.month}-${p.day}`;
}

function somarDias(dia: string, n: number): string {
  const [a, me, d] = dia.split("-").map(Number);
  return new Date(Date.UTC(a, me - 1, d + n)).toISOString().slice(0, 10);
}

export type PeriodoPredefinido = "hoje" | "7dias" | "30dias";

/** Atalhos do filtro de período, contados pelo dia da LOJA (não pelo do navegador). "7 dias" = hoje e os 6 dias antes. */
export function periodoPredefinido(tipo: PeriodoPredefinido, fuso: string, agora: Date = new Date()): { deDia: string; ateDia: string } {
  const hoje = diaNoFuso(agora, fuso);
  const volta = tipo === "hoje" ? 0 : tipo === "7dias" ? 6 : 29;
  return { deDia: somarDias(hoje, -volta), ateDia: hoje };
}

// ── estado da tela → JSON da RPC ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

const VERBOS_ACEITOS: ReadonlySet<string> = new Set(VERBOS_NO_FILTRO);
const AREAS_ACEITAS: ReadonlySet<string> = new Set(AREAS);

function unicos<T extends string>(itens: readonly string[], aceitos: ReadonlySet<string>): T[] {
  return [...new Set(itens.filter((i) => aceitos.has(i)))] as T[];
}

/**
 * Monta o filtro da RPC. Só vai o que está preenchido e é válido (vazio não é enviado); a lista de verbos/áreas só leva itens da lista fechada.
 * `superAdmin`: a loja só é enviada pelo super admin (para os outros o banco já usa a loja ativa).
 */
export function montarFiltrosRpc(tela: FiltrosTela, ctx: { fuso: string; superAdmin: boolean }): FiltrosAuditoriaRpc {
  const f: FiltrosAuditoriaRpc = {};
  const busca = (tela.busca ?? "").trim();
  if (busca.length >= TAMANHO_MINIMO_BUSCA) f.busca = busca;
  const pessoa = (tela.pessoa ?? "").trim();
  if (pessoa) f.user_id = pessoa;
  const de = tela.deDia ? inicioDoDiaNoFuso(tela.deDia, ctx.fuso) : null;
  if (de) f.de = de;
  const ate = tela.ateDia && diaValido(tela.ateDia) ? inicioDoDiaNoFuso(diaSeguinte(tela.ateDia), ctx.fuso) : null;
  if (ate) f.ate = ate;
  const verbos = unicos<VerboBanco>(tela.verbos ?? [], VERBOS_ACEITOS);
  if (verbos.length > 0) f.verbos = verbos;
  const areas = unicos<AreaAuditoria>(tela.areas ?? [], AREAS_ACEITAS);
  if (areas.length > 0) f.areas = areas;
  const loja = (tela.tenantId ?? "").trim();
  if (ctx.superAdmin && loja) f.tenant_id = loja;
  if (tela.mostrarSistema === true) f.mostrar_sistema = true;
  return f;
}

// ── atalhos do detalhe do grupo ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * "Ver tudo deste produto": o banco NÃO tem filtro por produto, então o atalho busca pelo nome do produto (`rotulo` do grupo). Sem produto no grupo, ou nome curto
 * demais para a busca (menos de 3 letras), não há atalho (`null`).
 */
export function filtroVerTudoDoProduto(g: Pick<GrupoAuditoria, "modeloId" | "rotulo">): Partial<FiltrosTela> | null {
  const nome = (g.rotulo ?? "").trim();
  if (!g.modeloId || nome.length < TAMANHO_MINIMO_BUSCA) return null;
  return { busca: nome };
}

/** "Ver tudo desta pessoa neste dia": a pessoa (ou "sistema") + o dia da loja em que o grupo aconteceu. Sem pessoa ou sem data legível, não há atalho (`null`). */
export function filtroPessoaNoDia(g: Pick<GrupoAuditoria, "pessoa" | "origem" | "quando">, fuso: string): Partial<FiltrosTela> | null {
  const t = g.quando ? new Date(g.quando) : null;
  if (!t || Number.isNaN(t.getTime())) return null;
  const pessoa = g.origem === "sistema" ? PESSOA_SISTEMA : g.pessoa.userId;
  if (!pessoa) return null;
  const dia = diaNoFuso(t, fuso);
  return { pessoa, deDia: dia, ateDia: dia };
}
