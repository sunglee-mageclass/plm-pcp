// Filtros da Auditoria global: o estado da tela → o JSON que a RPC `auditoria_listar` aceita. O contrato tem EXATAMENTE 9 chaves: as 8 da migration 650000 (`_auditoria_where`)
// + `modelo_id` (o produto, uuid — a 9ª chave que o banco ganha, §12 do relatório da Task 4); chave fora delas é erro de tipo aqui (o banco hoje ignoraria em silêncio, mas pode passar a recusar). A lista é montada do zero, chave a chave — nunca por cópia
// do que a tela tiver a mais. O período é o dia da LOJA: `de` = meia-noite local do 1º dia, `ate` = meia-noite local do dia DEPOIS do último (janela [de, ate)).
// Puro: sem React, sem Supabase.
import { AREAS, type AreaAuditoria } from "@/lib/auditoria/areas";
import type { GrupoAuditoria } from "@/lib/auditoria/leitor";
import { VERBOS_NO_FILTRO, type VerboAuditoria } from "@/lib/auditoria/verbos";

/** As únicas chaves de filtro que a RPC lê. */
export const CHAVES_FILTRO_RPC = ["busca", "user_id", "de", "ate", "verbos", "areas", "tenant_id", "mostrar_sistema", "modelo_id"] as const;

/** O filtro como a RPC recebe. Sem assinatura de índice: uma chave fora das 9 não compila. */
export interface FiltrosAuditoriaRpc {
  /** texto livre, 3 caracteres ou mais */
  busca?: string;
  /** uuid da pessoa, ou "sistema" */
  user_id?: string;
  /** início do período (inclusive), com deslocamento: `2026-12-19T00:00:00-03:00` */
  de?: string;
  /** fim do período (EXCLUSIVO), com deslocamento */
  ate?: string;
  verbos?: VerboAuditoria[];
  areas?: AreaAuditoria[];
  /** só tem efeito para o super admin */
  tenant_id?: string;
  mostrar_sistema?: boolean;
  /** uuid do produto (o `modelo_id` do grupo): tudo o que é daquele produto, em qualquer tabela */
  modelo_id?: string;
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
  /** produto escolhido pelo atalho "Ver tudo deste produto" (uuid) ou vazio */
  modeloId: string | null;
  /** o nome/REF do produto, só para a etiqueta da tela e o Resumo do Excel (NUNCA vai à RPC) */
  modeloRotulo: string;
}

export const FILTROS_TELA_VAZIOS: FiltrosTela = {
  busca: "", pessoa: null, deDia: "", ateDia: "", verbos: [], areas: [], tenantId: null, mostrarSistema: false, modeloId: null, modeloRotulo: "",
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** O texto da etiqueta/Resumo do produto escolhido (o rótulo do grupo pode vir vazio). */
export function textoDoProdutoFiltrado(f: Pick<FiltrosTela, "modeloRotulo">): string {
  return (f.modeloRotulo ?? "").trim() || "sem nome";
}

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

export type CodigoAvisoFiltro =
  | "busca_curta" | "data_de_invalida" | "data_ate_invalida" | "periodo_invertido" | "verbo_desconhecido" | "area_desconhecida" | "produto_invalido";

/** Um filtro que NÃO pôde ir à RPC como a pessoa pediu. `bloqueia`: com ele a consulta NÃO deve ser feita (senão a lista viria mais larga do que o pedido). */
export interface AvisoFiltro {
  codigo: CodigoAvisoFiltro;
  texto: string;
  bloqueia: boolean;
}

export interface FiltrosMontados {
  filtros: FiltrosAuditoriaRpc;
  /** o que foi pedido e não pôde valer — a tela mostra; nunca some em silêncio */
  avisos: AvisoFiltro[];
  /** `false` = há aviso que bloqueia: a tela mostra os avisos e NÃO chama a RPC */
  podeConsultar: boolean;
}

/**
 * Monta o filtro da RPC. Só vai o que está preenchido e é válido (vazio não é enviado). Filtro preenchido e inválido NÃO some em silêncio: vira `avisos`
 * (busca com 1–2 letras, dia que não existe, período invertido — esses BLOQUEIAM; verbo/área fora da lista — bloqueia só se não sobrar nenhum válido, senão o
 * filtro valeria menos do que o pedido). A lista de verbos/áreas só leva itens da lista fechada.
 * `superAdmin`: a loja só é enviada pelo super admin (para os outros o banco já usa a loja ativa).
 */
export function montarFiltrosRpc(tela: FiltrosTela, ctx: { fuso: string; superAdmin: boolean }): FiltrosMontados {
  const f: FiltrosAuditoriaRpc = {};
  const avisos: AvisoFiltro[] = [];
  const busca = (tela.busca ?? "").trim();
  if (busca.length >= TAMANHO_MINIMO_BUSCA) f.busca = busca;
  else if (busca.length > 0) avisos.push({ codigo: "busca_curta", texto: `Digite pelo menos ${TAMANHO_MINIMO_BUSCA} letras para buscar.`, bloqueia: true });
  const pessoa = (tela.pessoa ?? "").trim();
  if (pessoa) f.user_id = pessoa;
  const deDia = (tela.deDia ?? "").trim();
  const ateDia = (tela.ateDia ?? "").trim();
  const deOk = deDia !== "" && diaValido(deDia);
  const ateOk = ateDia !== "" && diaValido(ateDia);
  if (deDia !== "" && !deOk) avisos.push({ codigo: "data_de_invalida", texto: "A data inicial do período não existe. Escolha outra.", bloqueia: true });
  if (ateDia !== "" && !ateOk) avisos.push({ codigo: "data_ate_invalida", texto: "A data final do período não existe. Escolha outra.", bloqueia: true });
  if (deOk && ateOk && deDia > ateDia) avisos.push({ codigo: "periodo_invertido", texto: "O período está invertido: a data inicial vem depois da final.", bloqueia: true });
  const de = deOk ? inicioDoDiaNoFuso(deDia, ctx.fuso) : null;
  if (de) f.de = de;
  const ate = ateOk ? inicioDoDiaNoFuso(diaSeguinte(ateDia), ctx.fuso) : null;
  if (ate) f.ate = ate;
  const verbosPedidos = [...new Set(tela.verbos ?? [])];
  const verbos = unicos<VerboAuditoria>(verbosPedidos, VERBOS_ACEITOS);
  if (verbos.length > 0) f.verbos = verbos;
  if (verbos.length < verbosPedidos.length) {
    avisos.push({ codigo: "verbo_desconhecido", texto: "Uma ou mais ações do filtro não existem mais e foram ignoradas. Escolha as ações de novo.", bloqueia: verbos.length === 0 });
  }
  const areasPedidas = [...new Set(tela.areas ?? [])];
  const areas = unicos<AreaAuditoria>(areasPedidas, AREAS_ACEITAS);
  if (areas.length > 0) f.areas = areas;
  if (areas.length < areasPedidas.length) {
    avisos.push({ codigo: "area_desconhecida", texto: "Uma ou mais áreas do filtro não existem mais e foram ignoradas. Escolha as áreas de novo.", bloqueia: areas.length === 0 });
  }
  const loja = (tela.tenantId ?? "").trim();
  if (ctx.superAdmin && loja) f.tenant_id = loja;
  const produto = (tela.modeloId ?? "").trim();
  if (produto) {
    if (UUID_RE.test(produto)) f.modelo_id = produto;
    else avisos.push({ codigo: "produto_invalido", texto: "O produto do filtro não é válido. Tire a etiqueta do produto e escolha de novo.", bloqueia: true });
  }
  if (tela.mostrarSistema === true) f.mostrar_sistema = true;
  return { filtros: f, avisos, podeConsultar: !avisos.some((a) => a.bloqueia) };
}

// ── atalhos do detalhe do grupo ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * "Ver tudo deste produto": o filtro por PRODUTO do banco (`modelo_id`, a 9ª chave) com o `modelo_id` e a loja do GRUPO — não a busca pelo rótulo (o rótulo do grupo é
 * o do registro mais recente, de qualquer tabela: "Parcela 1", nº de pedido…, e acharia outros produtos). O rótulo só alimenta a etiqueta "Produto: …" e o Resumo do Excel.
 * Sem produto no grupo não há atalho (`null`). A loja só vale para o super admin (para os outros a tela não a envia).
 */
export function filtroVerTudoDoProduto(g: Pick<GrupoAuditoria, "modeloId" | "rotulo" | "tenantId">): Partial<FiltrosTela> | null {
  if (!g.modeloId) return null;
  return { modeloId: g.modeloId, modeloRotulo: (g.rotulo ?? "").trim(), tenantId: g.tenantId ?? null };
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
