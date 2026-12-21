// Helpers PUROS da seção "SLA por produto e etapa" na aba Dashboard › Leadtime (Deploy D Item 5 — E2).
// Sem React, sem Supabase: reaproveita os dados já entregues pelas RPCs `dashboard_leadtime` e
// `dashboard_leadtime_itens` (`idealDias` de `tenant_config.leadtime` + `sub1_sla` na etapa `slaServico`).
// Só `baixarLeadtimeSlaExcel` dispara o download no navegador via import dinâmico de `xlsx`.
import { normalizeKanbanStatuses, DEFAULT_STATUSES } from "@/lib/kanban-status";
import { nomeArquivoExport } from "@/lib/nome-arquivo-export";

export interface EtapaSlaConfig {
  etapa: string;
  label?: string | null;
  tipo?: string | null;
  idealDias?: number | null;
  sub?: number | null;
}

export interface EtapaSlaColuna {
  etapa: string;
  label: string;
  tipo: "macro" | "kanban" | "servico";
  /** SLA ideal configurado (dias); null = sem SLA fixo (ex.: compra). */
  idealDias: number | null;
  /** true quando esta etapa usa o SLA da Subcategoria 1 (`sub1_sla`) por produto. */
  usaSlaSub1: boolean;
}

export interface ItemLeadtimeRaw {
  modelo_id: string;
  ref?: string | null;
  nome?: string | null;
  versao?: number | null;
  origem?: string | null;
  colecao?: string | null;
  subcolecao?: string | null;
  semana?: string | null;
  sub1?: string | null;
  sub1_sla?: number | null;
  duracoes?: Record<string, unknown> | null;
}

export interface CelulaEtapaSla {
  /** Dias corridos gastos pelo produto na etapa; null = não passou / sem medição. */
  dias: number | null;
  /** SLA aplicável ao produto nesta etapa (`sub1_sla` na etapa `slaServico` quando houver, senão `idealDias`); null = sem SLA. */
  sla: number | null;
  /** `dias - sla` (positivo = atraso); null quando sem `dias` ou sem `sla`. */
  desvio: number | null;
  /** true quando `dias != null && sla != null && sla > 0 && dias > sla`. */
  atrasado: boolean;
}

export interface LinhaProdutoSla {
  modeloId: string;
  ref: string;
  nome: string;
  versao: number | null;
  colecao: string;
  subcolecao: string;
  origem: "interno" | "revenda" | "importado";
  origemLabel: string;
  sub1: string;
  etapas: Record<string, CelulaEtapaSla>;
  /** Soma dos dias corridos de TODAS as colunas medidas neste produto, com ou sem SLA (null se nenhuma). */
  totalDias: number | null;
  /** Soma dos dias só das colunas medidas que TÊM SLA > 0 — a mesma base de `totalSla` e `totalDesvio` (null se nenhuma). */
  totalDiasComSla: number | null;
  /** Soma dos SLAs das colunas medidas que possuem SLA > 0 (null se nenhuma). */
  totalSla: number | null;
  /** Desvio do produto = `totalDiasComSla − totalSla` (positivo = atraso; null se nenhuma coluna com SLA). */
  totalDesvio: number | null;
  /** true se pelo menos uma etapa do produto ultrapassou o SLA. */
  temAtraso: boolean;
  /** Quantidade de etapas em atraso neste produto. */
  qtdAtrasos: number;
}

export interface ResumoEtapaSla {
  etapa: string;
  label: string;
  tipo: "macro" | "kanban" | "servico";
  usaSlaSub1: boolean;
  produtos: number;
  mediaReal: number | null;
  /** Média dos dias só dos produtos que TÊM SLA nesta etapa (mesma base do SLA ideal e do desvio); null sem SLA. */
  mediaRealComSla: number | null;
  slaIdeal: number | null;
  desvioMedio: number | null;
  pctNoPrazo: number | null;
  atrasados: number;
  avaliadosSla: number;
  /** true quando a etapa é gargalo (atraso médio > 0 ou destaque principal abaixo da meta). */
  gargalo: boolean;
  /** true para a etapa de pior gargalo (destaque principal). */
  gargaloPrincipal: boolean;
}

export interface TotaisRodapeSla {
  /** Média do "Total (dias)" (todas as etapas medidas, com ou sem SLA) dos produtos com algum dia medido. */
  mediaTotalDias: number | null;
  /** Média do total só das etapas COM SLA; mesma base (produtos com SLA) do `mediaSlaTotal` e do `desvioTotalMedio`. */
  mediaTotalDiasComPrazo: number | null;
  mediaSlaTotal: number | null;
  /** `mediaTotalDiasComPrazo − mediaSlaTotal`, calculado dos valores já arredondados para a conta fechar na tela. */
  desvioTotalMedio: number | null;
}

export interface FiltroLinhasSla {
  busca?: string;
  soComAtraso?: boolean;
}

export interface AbasLeadtimeSla {
  abaProdutos: {
    nome: "SLA por produto";
    linhas: (string | number)[][];
    colWidths: number[];
  };
  abaResumo: {
    nome: "Resumo por etapa";
    linhas: (string | number)[][];
    colWidths: number[];
  };
}

const PROD_ORDER = ["cad_corte", "servicos", "cq", "direcionamento", "lancamento"] as const;
const MAX_CELULA = 32000;

function round1(n: number): number {
  const r = Math.round(n * 10) / 10;
  return Object.is(r, -0) ? 0 : r;
}

function normalizarBusca(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function normalizarOrigemLeadtime(origem: string | null | undefined): "interno" | "revenda" | "importado" {
  if (origem === "revenda" || origem === "importado") return origem;
  return "interno";
}

/** Rótulo de origem alinhado com as sub-abas do Leadtime (Interno / Acabado / Importado). */
export function rotuloOrigemLeadtime(origem: string | null | undefined): string {
  switch (normalizarOrigemLeadtime(origem)) {
    case "revenda":
      return "Acabado";
    case "importado":
      return "Importado";
    default:
      return "Interno";
  }
}

function numeroFinito(raw: unknown): number | null {
  if (raw == null || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function celulaTextoSegura(valor: string | null | undefined): string {
  let t = typeof valor === "string" ? valor : "";
  if (t.length > MAX_CELULA) t = `${t.slice(0, MAX_CELULA)}…`;
  return /^[=+\-@\t\r]/.test(t) ? `'${t}` : t;
}

/** Formata dias corridos no padrão pt-BR com 1 casa decimal (ex.: `4,2 d`). */
export function fmtDiasSla(dias: number | null | undefined): string {
  if (dias == null || !Number.isFinite(dias)) return "—";
  return `${dias.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} d`;
}

/** Formata desvio médio em dias com sinal explícito (`+1,5 d`, `−0,8 d`, `0,0 d`). */
export function fmtDesvioSla(desvio: number | null | undefined): string {
  if (desvio == null || !Number.isFinite(desvio)) return "—";
  if (Math.abs(desvio) < 0.05) return "0,0 d";
  const abs = Math.abs(desvio).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return desvio > 0 ? `+${abs} d` : `−${abs} d`;
}

/**
 * Resolve a lista de colunas de etapas na ordem de FLUXO (Planejamento → Kanban na ordem do quadro →
 * Produção / Serviços), filtrando só as etapas com medição em pelo menos 1 item da origem/filtro atual.
 * Para comprados (`revenda` / `importado`), inclui `compra` (sem SLA fixo) quando presente.
 */
export function resolverColunasEtapasSla(
  etapasConfig: readonly EtapaSlaConfig[],
  itens: readonly ItemLeadtimeRaw[],
  opts: {
    slaServico?: string | null;
    kanbanOrder?: unknown;
    origem?: "interno" | "revenda" | "importado";
  } = {},
): EtapaSlaColuna[] {
  const { slaServico = null, kanbanOrder, origem = "interno" } = opts;

  const etapasPresentes = new Set<string>();
  for (const it of itens) {
    const dur = it?.duracoes;
    if (!dur || typeof dur !== "object") continue;
    for (const [k, raw] of Object.entries(dur)) {
      if (numeroFinito(raw) !== null) etapasPresentes.add(k);
    }
  }

  const kanbanCols = normalizeKanbanStatuses(kanbanOrder);
  const kanbanIdx = new Map<string, number>(kanbanCols.map((s, i) => [`kanban:${s.key}`, i]));
  const kanbanLabelByKey = new Map<string, string>();
  for (const s of kanbanCols) kanbanLabelByKey.set(s.key, s.label);
  for (const s of DEFAULT_STATUSES) if (!kanbanLabelByKey.has(s.key)) kanbanLabelByKey.set(s.key, s.label);

  const labelKanban = (etapa: string, fallback?: string | null): string => {
    const key = etapa.startsWith("kanban:") ? etapa.slice("kanban:".length) : etapa;
    return kanbanLabelByKey.get(key) ?? (fallback || key);
  };

  const ordKb = (etapa: string) => (kanbanIdx.has(etapa) ? kanbanIdx.get(etapa)! : 999);
  const ordProd = (e: EtapaSlaConfig) =>
    String(e.etapa).startsWith("servico_cat:")
      ? 1 + (Number(e.sub) || 0) / 1000
      : PROD_ORDER.indexOf(e.etapa as (typeof PROD_ORDER)[number]) < 0
        ? 999
        : PROD_ORDER.indexOf(e.etapa as (typeof PROD_ORDER)[number]);

  const toCol = (e: EtapaSlaConfig): EtapaSlaColuna => {
    const tipo: "macro" | "kanban" | "servico" =
      e.tipo === "kanban" || e.etapa.startsWith("kanban:")
        ? "kanban"
        : e.tipo === "servico" || e.etapa.startsWith("servico_cat:")
          ? "servico"
          : "macro";
    const idealNum = numeroFinito(e.idealDias);
    const idealDias = e.etapa === "compra" || idealNum == null || idealNum <= 0 ? null : round1(idealNum);
    const label = tipo === "kanban" ? labelKanban(e.etapa, e.label) : String(e.label || e.etapa);
    return {
      etapa: e.etapa,
      label,
      tipo,
      idealDias,
      usaSlaSub1: slaServico != null && e.etapa === slaServico,
    };
  };

  const unicas = new Map<string, EtapaSlaConfig>();
  for (const e of etapasConfig ?? []) {
    if (!e?.etapa || unicas.has(e.etapa)) continue;
    unicas.set(e.etapa, e);
  }
  const lista = [...unicas.values()];

  const comDado = (e: EtapaSlaConfig) => etapasPresentes.has(e.etapa);

  const saida: EtapaSlaColuna[] = [];

  if (origem !== "interno" && etapasPresentes.has("compra")) {
    saida.push({
      etapa: "compra",
      label: "Compra (OC → recebimento)",
      tipo: "macro",
      idealDias: null,
      usaSlaSub1: false,
    });
  }

  if (origem === "interno") {
    for (const e of lista.filter((x) => x.etapa === "planejamento" && comDado(x))) {
      saida.push(toCol(e));
    }

    const kb = lista
      .filter((x) => (x.tipo === "kanban" || x.etapa.startsWith("kanban:")) && comDado(x))
      .sort((a, b) => {
        const diff = ordKb(a.etapa) - ordKb(b.etapa);
        if (diff !== 0) return diff;
        return labelKanban(a.etapa, a.label).localeCompare(labelKanban(b.etapa, b.label), "pt-BR");
      });
    for (const e of kb) saida.push(toCol(e));
  }

  const prod = lista
    .filter(
      (x) =>
        x.etapa !== "planejamento" &&
        x.etapa !== "compra" &&
        !(x.tipo === "kanban" || x.etapa.startsWith("kanban:")) &&
        comDado(x),
    )
    .sort((a, b) => {
      const diff = ordProd(a) - ordProd(b);
      if (diff !== 0) return diff;
      return String(a.label || a.etapa).localeCompare(String(b.label || b.etapa), "pt-BR");
    });
  for (const e of prod) saida.push(toCol(e));

  return saida;
}

/**
 * Monta as linhas produto × etapa (dias corridos, SLA aplicável, desvio e indicador de atraso).
 * Ordena pelo maior total de dias primeiro (desempate por REF/nome).
 */
export function calcularLinhasSla(
  itens: readonly ItemLeadtimeRaw[],
  colunas: readonly EtapaSlaColuna[],
): LinhaProdutoSla[] {
  const linhas: LinhaProdutoSla[] = [];

  for (const it of itens) {
    const dur = (it?.duracoes ?? {}) as Record<string, unknown>;
    const sub1SlaNum = numeroFinito(it?.sub1_sla);
    const sub1SlaValido = sub1SlaNum != null && sub1SlaNum > 0 ? round1(sub1SlaNum) : null;

    const etapas: Record<string, CelulaEtapaSla> = {};
    let somaDias = 0;
    let qtdMedicoes = 0;
    let somaDiasComSla = 0;
    let somaSla = 0;
    let qtdComSla = 0;
    let qtdAtrasos = 0;

    for (const col of colunas) {
      const sla = col.usaSlaSub1 && sub1SlaValido != null ? sub1SlaValido : col.idealDias;
      const rawDias = numeroFinito(dur[col.etapa]);

      if (rawDias === null) {
        etapas[col.etapa] = { dias: null, sla, desvio: null, atrasado: false };
        continue;
      }

      const dias = round1(Math.max(0, rawDias));
      const desvio = sla != null && sla > 0 ? round1(dias - sla) : null;
      const atrasado = sla != null && sla > 0 && dias > sla;

      etapas[col.etapa] = { dias, sla, desvio, atrasado };
      somaDias += dias;
      qtdMedicoes++;
      if (sla != null && sla > 0) {
        somaDiasComSla += dias;
        somaSla += sla;
        qtdComSla++;
      }
      if (atrasado) qtdAtrasos++;
    }

    const origem = normalizarOrigemLeadtime(it.origem);
    linhas.push({
      modeloId: String(it.modelo_id),
      ref: String(it.ref ?? "").trim(),
      nome: String(it.nome ?? "").trim(),
      versao: it.versao != null && Number.isFinite(Number(it.versao)) ? Number(it.versao) : null,
      colecao: String(it.colecao ?? "").trim(),
      subcolecao: String(it.subcolecao ?? "").trim(),
      origem,
      origemLabel: rotuloOrigemLeadtime(origem),
      sub1: String(it.sub1 ?? "").trim(),
      etapas,
      totalDias: qtdMedicoes > 0 ? round1(somaDias) : null,
      totalDiasComSla: qtdComSla > 0 ? round1(somaDiasComSla) : null,
      totalSla: qtdComSla > 0 ? round1(somaSla) : null,
      // Desvio = Σdias das etapas COM SLA − ΣSLA dessas mesmas etapas (etapa sem SLA, ex.: compra, não entra).
      totalDesvio: qtdComSla > 0 ? round1(round1(somaDiasComSla) - round1(somaSla)) : null,
      temAtraso: qtdAtrasos > 0,
      qtdAtrasos,
    });
  }

  return linhas.sort((a, b) => {
    const td = (b.totalDias ?? -1) - (a.totalDias ?? -1);
    if (td !== 0) return td;
    return (a.ref || a.nome).localeCompare(b.ref || b.nome, "pt-BR");
  });
}

/** Filtra linhas por busca livre (REF, nome, coleção, subcoleção) e toggle "Só com atraso". */
export function filtrarLinhasSla(
  linhas: readonly LinhaProdutoSla[],
  filtro: FiltroLinhasSla,
): LinhaProdutoSla[] {
  const termo = filtro.busca ? normalizarBusca(filtro.busca) : "";
  const soAtraso = Boolean(filtro.soComAtraso);

  return linhas.filter((l) => {
    if (soAtraso && !l.temAtraso) return false;
    if (!termo) return true;
    const alvo = normalizarBusca(`${l.ref} ${l.nome} ${l.colecao} ${l.subcolecao}`);
    return alvo.includes(termo);
  });
}

/**
 * Calcula o resumo por etapa (produtos, média real, SLA ideal, desvio médio, % no prazo)
 * e identifica os gargalos, ordenado pelo pior atraso médio e depois menor `% no prazo`.
 */
export function calcularResumoEtapasSla(
  colunas: readonly EtapaSlaColuna[],
  linhas: readonly LinhaProdutoSla[],
): ResumoEtapaSla[] {
  const resumos: ResumoEtapaSla[] = colunas.map((col) => {
    let n = 0;
    let somaDias = 0;
    let avaliadosSla = 0;
    let somaDiasComSla = 0;
    let somaSla = 0;
    let atrasados = 0;

    for (const l of linhas) {
      const c = l.etapas[col.etapa];
      if (!c || c.dias == null) continue;
      n++;
      somaDias += c.dias;
      if (c.sla != null && c.sla > 0) {
        avaliadosSla++;
        somaDiasComSla += c.dias;
        somaSla += c.sla;
        if (c.atrasado) atrasados++;
      }
    }

    const mediaReal = n > 0 ? round1(somaDias / n) : null;
    const mediaRealComSla = avaliadosSla > 0 ? round1(somaDiasComSla / avaliadosSla) : null;
    const slaIdeal =
      avaliadosSla > 0
        ? col.usaSlaSub1
          ? round1(somaSla / avaliadosSla)
          : col.idealDias ?? round1(somaSla / avaliadosSla)
        : col.idealDias;
    // Derivado dos 2 valores já arredondados e exibidos (média com SLA − SLA ideal) para a conta fechar na tela;
    // com SLA fixo na etapa dá o mesmo que a média de (dias − SLA), só difere em até 0,1 com SLA misto por Sub1.
    const desvioMedio =
      avaliadosSla > 0 && mediaRealComSla != null && slaIdeal != null ? round1(mediaRealComSla - slaIdeal) : null;
    const pctNoPrazo = avaliadosSla > 0 ? Math.round((100 * (avaliadosSla - atrasados)) / avaliadosSla) : null;

    return {
      etapa: col.etapa,
      label: col.label,
      tipo: col.tipo,
      usaSlaSub1: col.usaSlaSub1,
      produtos: n,
      mediaReal,
      mediaRealComSla,
      slaIdeal,
      desvioMedio,
      pctNoPrazo,
      atrasados,
      avaliadosSla,
      gargalo: false,
      gargaloPrincipal: false,
    };
  });

  // Ordena pelo pior atraso médio (desc) e depois menor % no prazo (asc); etapas sem SLA ficam no fim.
  resumos.sort((a, b) => {
    const aHas = a.desvioMedio != null;
    const bHas = b.desvioMedio != null;
    if (aHas !== bHas) return aHas ? -1 : 1;
    if (aHas && bHas && a.desvioMedio !== b.desvioMedio) {
      return b.desvioMedio! - a.desvioMedio!;
    }
    const aPct = a.pctNoPrazo ?? 101;
    const bPct = b.pctNoPrazo ?? 101;
    if (aPct !== bPct) return aPct - bPct;
    const aMed = a.mediaReal ?? -1;
    const bMed = b.mediaReal ?? -1;
    if (aMed !== bMed) return bMed - aMed;
    return a.label.localeCompare(b.label, "pt-BR");
  });

  // Marca gargalos: toda etapa com desvio médio > 0 é gargalo (e a pior é o gargalo principal).
  // Se nenhuma tiver desvio médio > 0, mas houver etapa abaixo da meta (% no prazo < 100%),
  // destaca a pior como gargalo principal.
  const comAtrasoMedio = resumos.filter((r) => r.avaliadosSla > 0 && r.desvioMedio != null && r.desvioMedio > 0);
  if (comAtrasoMedio.length > 0) {
    for (const r of comAtrasoMedio) r.gargalo = true;
    comAtrasoMedio[0].gargaloPrincipal = true;
  } else {
    const abaixoMeta = resumos.filter((r) => r.avaliadosSla > 0 && r.pctNoPrazo != null && r.pctNoPrazo < 100);
    if (abaixoMeta.length > 0) {
      abaixoMeta[0].gargalo = true;
      abaixoMeta[0].gargaloPrincipal = true;
    }
  }

  return resumos;
}

/**
 * Médias globais da coluna "Total (dias)" no rodapé da tela e da aba 1 do Excel.
 * `mediaTotalDias` vale para todos os produtos com algum dia medido (soma TODAS as etapas). Já o total só das
 * etapas com prazo, o SLA ideal e o desvio usam a MESMA base (produtos com pelo menos 1 etapa com SLA), então
 * `mediaTotalDiasComPrazo − mediaSlaTotal = desvioTotalMedio` fecha nos valores exibidos.
 */
export function calcularTotaisRodapeSla(linhas: readonly LinhaProdutoSla[]): TotaisRodapeSla {
  let nDias = 0;
  let somaDias = 0;
  let nSla = 0;
  let somaDiasComPrazo = 0;
  let somaSla = 0;

  for (const l of linhas) {
    if (l.totalDias != null) {
      nDias++;
      somaDias += l.totalDias;
    }
    if (l.totalSla != null && l.totalSla > 0 && l.totalDiasComSla != null) {
      nSla++;
      somaDiasComPrazo += l.totalDiasComSla;
      somaSla += l.totalSla;
    }
  }

  const mediaTotalDiasComPrazo = nSla > 0 ? round1(somaDiasComPrazo / nSla) : null;
  const mediaSlaTotal = nSla > 0 ? round1(somaSla / nSla) : null;
  return {
    mediaTotalDias: nDias > 0 ? round1(somaDias / nDias) : null,
    mediaTotalDiasComPrazo,
    mediaSlaTotal,
    desvioTotalMedio:
      mediaTotalDiasComPrazo != null && mediaSlaTotal != null ? round1(mediaTotalDiasComPrazo - mediaSlaTotal) : null,
  };
}

/** Nome padronizado do Excel de SLA Leadtime (E6): `leadtime-sla-AAAAMMDD-HHMM.xlsx` no fuso da loja. */
export function nomeArquivoLeadtimeSla(agora?: Date, timeZone?: string): string {
  return nomeArquivoExport("leadtime-sla", "xlsx", agora, timeZone);
}

/**
 * Monta as 2 abas do Excel:
 *  1. `SLA por produto`: REF, Produto, Coleção, Subcoleção, Origem, `<Etapa> (dias)` na ordem do fluxo,
 *     `Total (dias) — todas as etapas`, e no rodapé 4 linhas: `Média (dias)`, `Média nas etapas com prazo (dias)`,
 *     `SLA ideal (dias)` e `Desvio médio (dias)` (a 2ª menos a 3ª dá a 4ª).
 *  2. `Resumo por etapa`: ordenada pelo pior atraso médio / menor % no prazo, com `Gargalo` ("Sim"/"Não").
 *
 * `linhas` são as linhas da aba 1 (podem estar escondidas por "Só com atraso"). `linhasBase` são os produtos
 * do resumo (só a busca vale, "Só com atraso" não): é nelas que se calcula o rodapé da coluna Total, para
 * ficar na mesma base das médias por etapa. Sem `linhasBase`, usa `linhas`.
 */
export function montarAbasLeadtimeSla(
  colunas: readonly EtapaSlaColuna[],
  linhas: readonly LinhaProdutoSla[],
  resumo: readonly ResumoEtapaSla[],
  linhasBase?: readonly LinhaProdutoSla[],
): AbasLeadtimeSla {
  const resumoByEtapa = new Map(resumo.map((r) => [r.etapa, r] as const));
  const totais = calcularTotaisRodapeSla(linhasBase ?? linhas);

  const cabProdutos: string[] = [
    "REF",
    "Produto",
    "Coleção",
    "Subcoleção",
    "Origem",
    ...colunas.map((c) => `${c.label} (dias)`),
    "Total (dias) — todas as etapas",
  ];

  const corpoProdutos: (string | number)[][] = linhas.map((l) => [
    celulaTextoSegura(l.ref),
    celulaTextoSegura(l.nome),
    celulaTextoSegura(l.colecao),
    celulaTextoSegura(l.subcolecao),
    celulaTextoSegura(l.origemLabel),
    ...colunas.map((c) => {
      const d = l.etapas[c.etapa]?.dias;
      return d != null ? d : "";
    }),
    l.totalDias != null ? l.totalDias : "",
  ]);

  const rodapeMedia: (string | number)[] = [
    "Média (dias)",
    "",
    "",
    "",
    "",
    ...colunas.map((c) => {
      const m = resumoByEtapa.get(c.etapa)?.mediaReal;
      return m != null ? m : "";
    }),
    totais.mediaTotalDias != null ? totais.mediaTotalDias : "",
  ];

  const rodapeMediaComPrazo: (string | number)[] = [
    "Média nas etapas com prazo (dias)",
    "",
    "",
    "",
    "",
    ...colunas.map((c) => {
      const m = resumoByEtapa.get(c.etapa)?.mediaRealComSla;
      return m != null ? m : "";
    }),
    totais.mediaTotalDiasComPrazo != null ? totais.mediaTotalDiasComPrazo : "",
  ];

  const rodapeSla: (string | number)[] = [
    "SLA ideal (dias)",
    "",
    "",
    "",
    "",
    ...colunas.map((c) => {
      const s = resumoByEtapa.get(c.etapa)?.slaIdeal;
      return s != null ? s : "";
    }),
    totais.mediaSlaTotal != null ? totais.mediaSlaTotal : "",
  ];

  const rodapeDesvio: (string | number)[] = [
    "Desvio médio (dias)",
    "",
    "",
    "",
    "",
    ...colunas.map((c) => {
      const d = resumoByEtapa.get(c.etapa)?.desvioMedio;
      return d != null ? d : "";
    }),
    totais.desvioTotalMedio != null ? totais.desvioTotalMedio : "",
  ];

  const cabResumo: string[] = [
    "Etapa",
    "Produtos",
    "Média real (dias)",
    "SLA ideal (dias)",
    "Desvio médio (dias)",
    "% no prazo",
    "Gargalo",
  ];

  const corpoResumo: (string | number)[][] = resumo.map((r) => [
    celulaTextoSegura(r.label),
    r.produtos,
    r.mediaReal != null ? r.mediaReal : "",
    r.slaIdeal != null ? r.slaIdeal : "",
    r.desvioMedio != null ? r.desvioMedio : "",
    r.pctNoPrazo != null ? r.pctNoPrazo : "",
    r.gargalo ? "Sim" : "Não",
  ]);

  return {
    abaProdutos: {
      nome: "SLA por produto",
      linhas: [cabProdutos, ...corpoProdutos, rodapeMedia, rodapeMediaComPrazo, rodapeSla, rodapeDesvio],
      colWidths: [14, 30, 18, 16, 12, ...colunas.map((c) => Math.max(15, c.label.length + 8)), 30],
    },
    abaResumo: {
      nome: "Resumo por etapa",
      linhas: [cabResumo, ...corpoResumo],
      colWidths: [28, 12, 18, 16, 20, 13, 12],
    },
  };
}

/** Gera o `.xlsx` com 2 abas e dispara o download usando o padrão `leadtime-sla-AAAAMMDD-HHMM.xlsx`. */
export async function baixarLeadtimeSlaExcel(params: {
  colunas: readonly EtapaSlaColuna[];
  /** Linhas da aba "SLA por produto" (já sem as escondidas por "Só com atraso"). */
  linhas: readonly LinhaProdutoSla[];
  resumo: readonly ResumoEtapaSla[];
  /** Produtos do resumo (sem o filtro "Só com atraso"), base do rodapé da coluna Total. */
  linhasBase?: readonly LinhaProdutoSla[];
  timeZone?: string;
  nomeArquivo?: string;
}): Promise<string> {
  const nomeArquivo = params.nomeArquivo ?? nomeArquivoLeadtimeSla(undefined, params.timeZone);
  const { abaProdutos, abaResumo } = montarAbasLeadtimeSla(
    params.colunas,
    params.linhas,
    params.resumo,
    params.linhasBase,
  );
  const XLSX = await import("xlsx");
  const wb = XLSX.utils.book_new();

  const wsProdutos = XLSX.utils.aoa_to_sheet(abaProdutos.linhas);
  wsProdutos["!cols"] = abaProdutos.colWidths.map((wch) => ({ wch }));
  XLSX.utils.book_append_sheet(wb, wsProdutos, abaProdutos.nome);

  const wsResumo = XLSX.utils.aoa_to_sheet(abaResumo.linhas);
  wsResumo["!cols"] = abaResumo.colWidths.map((wch) => ({ wch }));
  XLSX.utils.book_append_sheet(wb, wsResumo, abaResumo.nome);

  XLSX.writeFile(wb, nomeArquivo);
  return nomeArquivo;
}
