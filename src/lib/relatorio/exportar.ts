// Impressão + download do Relatório personalizável (lib pura, testada em tests/unit/relatorio-exportar.test.ts).
// Só `baixarRelatorio` toca o navegador (Blob/anchor + xlsx.writeFile) — o resto é função pura.
//
// DECISÕES (spec §8):
//  - Valores de medida saem CRUS (número) no CSV/XLSX: planilha precisa de número, não de "R$ 1.234,50". A unidade vai no RÓTULO da
//    coluna ("Custo previsto (total) (R$)"). % já vem em pontos (12,3 = 12,3%), como no motor. Célula sem valor (null) sai VAZIA.
//  - Não usa `baixarExport`/`montarMatriz` do Exportar dados (que também gravam número como número e só escapam TEXTO): esta lib tem
//    formato próprio (abas Resumo/Detalhe, linha de total, rótulos de medida) e o escape só nos RÓTULOS (texto livre do produto).
//  - SEM subtotais (ou 1 eixo): 1 aba/arquivo "Relatório" = só as FOLHAS (caminho completo em cada linha, uma coluna por eixo)
//    + 1 linha "Total geral" no fim quando o motor mandou o total. CSV.
//  - COM subtotais (2+ eixos): XLSX com 2 abas — "Resumo" (subtotais por nível + Total geral, em árvore indentada) e "Detalhe"
//    (só folhas, sem total). Nunca mistura subtotal com detalhe na mesma coluna: somar uma coluna não dobra o número.
import * as XLSX from "xlsx";
import { DIM_BY_KEY, MEDIDA_BY_KEY, type DimKey, type MedidaKey } from "@/lib/relatorio/catalogo";
import { montarArvore, type NoArvore } from "@/lib/relatorio/arvore";
import { achatarArvore } from "@/lib/relatorio/achatar";
import { formatarMedida, unidadeMedida } from "@/lib/relatorio/formatar";
import { serieGrafico } from "@/lib/relatorio/grafico";
import { EIXOS_TEMPO, type ConfigRelatorio } from "@/lib/relatorio/config";
import type { ResultadoGerado } from "@/lib/relatorio/resultado";
import { nomeArquivoExport, sanitizarTipoArquivo } from "@/lib/nome-arquivo-export";
import { rotuloFiltroTonalidade } from "@/lib/tonalidade";

export const TOTAL_GERAL = "Total geral";

const asMedida = (k: string) => k as MedidaKey;

/** Nome de arquivo: minúsculo, sem acento, hífens. Vazio → "sem-nome". */
export function slugRelatorio(nome?: string | null): string {
  return sanitizarTipoArquivo(nome, 60) || "sem-nome";
}

/** Nome-base padronizado (E6): `relatorio-<slug>-AAAAMMDD-HHMM` (ou `relatorio-AAAAMMDD-HHMM` quando sem título). */
export function nomeArquivoRelatorio(nome?: string | null, agora?: Date, timeZone?: string): string {
  const slug = sanitizarTipoArquivo(nome, 60);
  return nomeArquivoExport(slug ? `relatorio-${slug}` : "relatorio", undefined, agora, timeZone);
}

/** Rótulo da coluna de medida com a unidade (sem duplicar quando o rótulo já a traz, ex.: "% reprovados"). */
export function rotuloMedidaExport(key: string): string {
  const base = MEDIDA_BY_KEY[asMedida(key)]?.rotulo ?? key;
  const u = unidadeMedida(key);
  return u && !base.includes(u) ? `${base} (${u})` : base;
}

/** eixo_k → rótulo do k-ésimo eixo da CONFIG usada na geração; medida → rótulo com unidade. */
export function rotulosColunas(config: ConfigRelatorio): Map<string, string> {
  const m = new Map<string, string>();
  config.eixos.forEach((e, i) => m.set(`eixo_${i + 1}`, DIM_BY_KEY[e as DimKey]?.rotulo ?? e));
  for (const k of config.medidas) m.set(k, rotuloMedidaExport(k));
  return m;
}

/** Nº de eixos do resultado (do motor: chaves + nível). Robusto a árvore truncada, onde a profundidade visível pode ser menor. */
function nEixosDe(r: ResultadoGerado): number {
  return r.dados.linhas.length === 0 ? 0 : Math.max(...r.dados.linhas.map((l) => l.chaves.length + l.nivel));
}

function profundidade(nos: NoArvore[]): number {
  return nos.length === 0 ? 0 : 1 + Math.max(...nos.map((n) => profundidade(n.filhos)));
}

const colunasEixo = (n: number) => Array.from({ length: n }, (_, i) => `eixo_${i + 1}`);

/** Linha-total geral (motor: `chaves: []`), ou null quando o motor não a mandou (1 eixo sem subtotais). */
function linhaTotal(r: ResultadoGerado, nNiveis: number): Record<string, unknown> | null {
  const t = r.dados.linhas.find((l) => l.chaves.length === 0);
  if (!t || nNiveis === 0) return null;
  const linha: Record<string, unknown> = {};
  colunasEixo(nNiveis).forEach((c, i) => { linha[c] = i === 0 ? TOTAL_GERAL : ""; });
  for (const k of r.config.medidas) linha[k] = t.m[k] ?? "";
  return linha;
}

/** Folhas em DFS, com o caminho COMPLETO nas colunas de eixo (uma linha = uma combinação).
 *  FOLHA = nível 0 do motor, NÃO "sem filhos": um subtotal que ficou sem filhos porque o teto de 2.000 linhas cortou as folhas
 *  (nível > 0) fica FORA do Detalhe — entrar com `eixo_N` vazio dobraria a soma da coluna. */
function linhasFolhas(nos: NoArvore[], medidas: MedidaKey[], nNiveis: number): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const visitar = (no: NoArvore, caminho: string[]) => {
    const cam = [...caminho, no.rotulo];
    if (no.nivel === 0) {
      const l: Record<string, unknown> = {};
      colunasEixo(nNiveis).forEach((c, i) => { l[c] = cam[i] ?? ""; });
      for (const k of medidas) l[k] = no.m[k] ?? "";
      out.push(l);
    } else for (const f of no.filhos) visitar(f, cam); // subtotal órfão (sem filhos) não gera linha
  };
  for (const n of nos) visitar(n, []);
  return out;
}

/** Subtotais (nós de nível > 0, mesmo sem filhos por truncamento) em árvore indentada (rótulo na coluna do seu nível) + Total geral. Colunas: nNiveis − 1 eixos. */
function linhasResumo(nos: NoArvore[], r: ResultadoGerado, nNiveis: number): Record<string, unknown>[] {
  const nCol = nNiveis - 1;
  const out: Record<string, unknown>[] = [];
  const visitar = (no: NoArvore, d: number) => {
    if (no.nivel === 0) return;
    const l: Record<string, unknown> = {};
    colunasEixo(nCol).forEach((c, i) => { l[c] = i === d ? no.rotulo : ""; });
    for (const k of r.config.medidas) l[k] = no.m[k] ?? "";
    out.push(l);
    for (const f of no.filhos) visitar(f, d + 1);
  };
  for (const n of nos) visitar(n, 0);
  const t = linhaTotal(r, nCol);
  if (t) out.push(t);
  return out;
}

export type AbaExport = { nome: string; colunas: string[]; linhas: Record<string, unknown>[] };
const AVISO_TRUNCADO = "Mostrando as primeiras 2.000 linhas — refine o período ou os filtros para ver o restante.";

/** Avisos do motor (+ o de truncamento) que precisam acompanhar o arquivo e a impressão: sem eles o número parece completo. */
export function avisosRelatorio(r: ResultadoGerado): string[] {
  return [...(r.dados.truncado ? [AVISO_TRUNCADO] : []), ...r.dados.avisos];
}

export type PlanoExport = { formato: "csv" | "xlsx"; abas: AbaExport[]; rotulos: Map<string, string>; keysValidas: Set<string> };

/** Decide o formato e monta as abas (ver DECISÕES no topo). */
export function planoExport(r: ResultadoGerado): PlanoExport {
  const nos = montarArvore(r.dados.linhas);
  const nNiveis = Math.max(profundidade(nos), nEixosDe(r));
  const rotulos = rotulosColunas(r.config);
  const medidas = r.config.medidas;
  const temSubtotais = nNiveis >= 2 && nos.some((n) => n.nivel > 0 && Object.keys(n.m).length > 0);
  const avisos = avisosRelatorio(r);

  const colsDetalhe = [...colunasEixo(nNiveis), ...medidas];
  const keysValidas = new Set<string>([...colsDetalhe]);
  const detalhe = linhasFolhas(nos, medidas, nNiveis);

  if (temSubtotais) {
    const abas: AbaExport[] = [
      { nome: "Resumo", colunas: [...colunasEixo(nNiveis - 1), ...medidas], linhas: linhasResumo(nos, r, nNiveis) },
      { nome: "Detalhe", colunas: colsDetalhe, linhas: detalhe },
    ];
    if (avisos.length > 0) {
      rotulos.set("aviso", "Aviso"); keysValidas.add("aviso");
      abas.push({ nome: "Avisos", colunas: ["aviso"], linhas: avisos.map((aviso) => ({ aviso })) });
    }
    return { formato: "xlsx", rotulos, keysValidas, abas };
  }
  const total = linhaTotal(r, nNiveis);
  // CSV: avisos como linhas "Aviso: …" no fim, na 1ª coluna.
  const linhasAviso = avisos.map((t) => ({ eixo_1: `Aviso: ${t}` }));
  return {
    formato: "csv", rotulos, keysValidas,
    abas: [{ nome: "Relatório", colunas: colsDetalhe, linhas: [...detalhe, ...(total ? [total] : []), ...linhasAviso] }],
  };
}

/** Rótulo (texto livre do produto) que começa com = + - @ tab CR vira texto no Excel/Sheets (CSV/formula injection). */
function escaparTexto(v: string): string {
  return /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
}

/** Matriz da aba: 1ª linha = cabeçalho (rótulos); corpo com NÚMERO cru nas medidas e texto escapado nos eixos. Vazio → "". */
export function matrizAba(aba: AbaExport, rotulos: Map<string, string>, keysValidas: Set<string>): (string | number)[][] {
  const cols = aba.colunas.filter((k) => keysValidas.has(k));
  const cab = cols.map((k) => rotulos.get(k) ?? k);
  const corpo = aba.linhas.map((l) => cols.map((k) => {
    const v = l[k];
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (v == null || v === "") return "";
    return escaparTexto(String(v));
  }));
  return [cab, ...corpo];
}

/** CSV pt-BR p/ Excel: separador ";" (o Excel BR não abre "," em colunas), decimal ",", aspas quando preciso, BOM p/ acentos. */
export function matrizParaCsv(m: (string | number)[][]): string {
  const cel = (v: string | number) => {
    // 6 casas: evita 33,333333333333336 e notação científica (1e-7 → 0).
    const s = typeof v === "number" ? String(Number(v.toFixed(6))).replace(".", ",") : v;
    return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + m.map((l) => l.map(cel).join(";")).join("\r\n") + "\r\n";
}

/** Baixa o arquivo (CSV com 1 aba; XLSX com Resumo/Detalhe). Só roda no navegador. */
export function baixarRelatorio(r: ResultadoGerado, nome?: string | null, timeZone?: string): void {
  const plano = planoExport(r);
  const base = nomeArquivoRelatorio(nome, undefined, timeZone);
  if (plano.formato === "csv") {
    const csv = matrizParaCsv(matrizAba(plano.abas[0], plano.rotulos, plano.keysValidas));
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = `${base}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return;
  }
  const wb = XLSX.utils.book_new();
  for (const aba of plano.abas) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(matrizAba(aba, plano.rotulos, plano.keysValidas)), aba.nome);
  }
  XLSX.writeFile(wb, `${base}.xlsx`);
}

// ───────────────────────── Impressão ─────────────────────────

const dataBR = (iso?: string) => (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split("-").reverse().join("/") : "");

const BASES_PERIODO: Record<ConfigRelatorio["periodo"]["base"], string> = {
  mes_ano_card: "Mês/ano do card",
  data_lancamento: "Data de lançamento (planejada)",
  data_lancamento_real: "Data de lançamento real",
  created_at: "Data de criação",
};
const ROTULO_FILTRO: [keyof ConfigRelatorio["filtros"], string][] = [
  ["colecoes", "Coleção"], ["subcolecoes", "Subcoleção"], ["linhas", "Linha"], ["grupos", "Grupo"], ["categorias", "Categoria"],
  ["estilistas", "Estilista"], ["etapas", "Etapa"], ["origens", "Origem"], ["tonalidades", "Tonalidade"],
];

/** Resumo curto de eixos, período e filtros p/ o subtítulo da impressão. */
export function resumoFiltros(config: ConfigRelatorio): string {
  const partes: string[] = [];
  partes.push(`Agrupado por ${config.eixos.map((e) => DIM_BY_KEY[e as DimKey]?.rotulo ?? e).join(" › ")}`);
  const p = config.periodo;
  const de = dataBR(p.de), ate = dataBR(p.ate);
  const per = de && ate ? `de ${de} a ${ate}` : de ? `a partir de ${de}` : ate ? `até ${ate}` : "";
  partes.push(`${BASES_PERIODO[p.base]}${per ? ` ${per}` : ": todo o período"}`);
  for (const [k, rot] of ROTULO_FILTRO) {
    const raw = config.filtros[k] as string[] | undefined;
    if (!raw?.length) continue;
    const v = k === "tonalidades" ? raw.map(rotuloFiltroTonalidade) : raw;
    partes.push(`${rot}: ${v.length <= 3 ? v.join(", ") : `${v.slice(0, 3).join(", ")} +${v.length - 3}`}`);
  }
  const f = config.filtros;
  if (f.lancado === "sim") partes.push("Só lançados");
  if (f.lancado === "nao") partes.push("Só não lançados");
  if (f.incluir_reprovados) partes.push("Inclui reprovados");
  if (f.versoes === "ultima") partes.push("Só última versão");
  return partes.join(" · ");
}

export type TabelaImpressao = {
  colunas: { key: string; label: string; align?: "left" | "right" }[];
  /** Células já FORMATADAS (moeda, %, ×). `negrito` = subtotal/total. */
  linhas: { cel: Record<string, string>; negrito: boolean }[];
};

/** Tabela achatada (árvore indentada por coluna de eixo) com medidas formatadas + linha "Total geral" quando existir. */
export function tabelaImpressao(r: ResultadoGerado): TabelaImpressao {
  const nos = montarArvore(r.dados.linhas);
  const nNiveis = Math.max(profundidade(nos), nEixosDe(r));
  const medidas = r.config.medidas;
  const rot = rotulosColunas(r.config);
  const colunas = [
    ...colunasEixo(nNiveis).map((k) => ({ key: k, label: rot.get(k) ?? k, align: "left" as const })),
    ...medidas.map((k) => ({ key: k, label: rot.get(k) ?? k, align: "right" as const })),
  ];
  // Mesma ordem DFS do achatarArvore → o i-ésimo nó diz se a linha i é subtotal (tem filhos).
  const pai: boolean[] = [];
  const dfs = (n: NoArvore) => { pai.push(n.nivel > 0); n.filhos.forEach(dfs); };
  nos.forEach(dfs);

  const fmt = (l: Record<string, unknown>): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const c of colunasEixo(nNiveis)) out[c] = String(l[c] ?? "");
    for (const k of medidas) out[k] = formatarMedida(k, typeof l[k] === "number" ? (l[k] as number) : null);
    return out;
  };
  const linhas = achatarArvore(nos, medidas).map((l, i) => ({ cel: fmt(l), negrito: pai[i] === true }));
  const total = linhaTotal(r, nNiveis);
  if (total) linhas.push({ cel: fmt(total), negrito: true });
  return { colunas, linhas };
}

/** Série do gráfico impresso (barras): 1º nível, mesma regra de Top N da tela; null quando "tabela" ou sem dados. */
export function serieImpressao(r: ResultadoGerado): { medida: MedidaKey; horizontal: boolean; dados: { nome: string; valor: number }[] } | null {
  const { config } = r;
  if (config.grafico.tipo === "tabela") return null;
  const medida = config.grafico.medida && config.medidas.includes(config.grafico.medida) ? config.grafico.medida : config.medidas[0];
  if (!medida) return null;
  const eixoTempo = (EIXOS_TEMPO as string[]).includes(config.eixos[0]);
  const dados = serieGrafico(montarArvore(r.dados.linhas), medida, eixoTempo ? undefined : (config.grafico.top ?? 10), eixoTempo);
  if (dados.length === 0 || dados.every((d) => d.valor === 0)) return null;
  return { medida, horizontal: config.grafico.tipo === "barras_horizontais", dados };
}
