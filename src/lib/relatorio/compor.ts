// src/lib/relatorio/compor.ts
// Lib pura (SEM JSX): transforma o documento + resultados gerados em seções de impressão, na ORDEM dos blocos.
import { createElement, type ReactNode } from "react";
import { avisosRelatorio, matrizAba, planoExport, resumoFiltros, tabelaImpressao } from "@/lib/relatorio/exportar";
import { formatarMedida } from "@/lib/relatorio/formatar";
import { MEDIDA_BY_KEY } from "@/lib/relatorio/catalogo";
import type { RelSecao, RelKpi } from "@/components/shared/RelatorioPrint";
import type { ResultadoGerado } from "@/lib/relatorio/resultado";
import type { DocumentoRelatorio } from "@/lib/relatorio/documento";

export type ResultadosPorBloco = Map<string, ResultadoGerado>;

const LINHAS_POR_SECAO = 38;

function kpisDoBloco(r: ResultadoGerado): RelKpi[] {
  const total = r.dados.linhas.find((l) => l.chaves.length === 0);
  if (!total) return [];
  return r.config.medidas.map((k) => ({
    label: MEDIDA_BY_KEY[k]?.rotulo ?? k,
    valor: formatarMedida(k, total.m[k]),
  }));
}

/** renderGrafico vem de fora para manter este módulo sem JSX (testável). */
export function secoesDoDocumento(
  doc: DocumentoRelatorio,
  resultados: ResultadosPorBloco,
  renderGrafico: (r: ResultadoGerado) => ReactNode,
): RelSecao[] {
  const out: RelSecao[] = [];
  doc.blocos.forEach((bloco, i) => {
    const r = resultados.get(bloco.id);
    if (!r) return; // bloco ainda não gerado → não entra na impressão
    const tituloBloco = bloco.titulo?.trim() || `Bloco ${i + 1}`;
    const avisos = avisosRelatorio(r);
    const descricao = [resumoFiltros(r.config), ...avisos.map((a) => `Aviso: ${a}`)].filter(Boolean).join(" · ");
    // Seção-título do bloco: carrega o gráfico + KPIs do bloco.
    const kpis = kpisDoBloco(r);
    out.push({
      titulo: tituloBloco,
      descricao: descricao || undefined,
      grafico: renderGrafico(r),
      // KPIs do bloco viram linhas simples de rótulo→valor na própria seção-título.
      colunas: kpis.length ? [{ key: "k", label: "Indicador" }, { key: "v", label: "Valor", align: "right" }] : undefined,
      linhas: kpis.length ? kpis.map((kpi) => ({ k: kpi.label, v: kpi.valor })) : undefined,
    });
    // Seções da tabela em árvore, fatiadas.
    const tab = tabelaImpressao(r);
    for (let off = 0; off < tab.linhas.length; off += LINHAS_POR_SECAO) {
      const fatia = tab.linhas.slice(off, off + LINHAS_POR_SECAO);
      out.push({
        titulo: off === 0 ? `${tituloBloco} — tabela` : `${tituloBloco} — tabela (continuação)`,
        colunas: tab.colunas.map((c) => ({ key: c.key, label: c.label, align: c.align })),
        // negrito (subtotal/total) via <strong> — createElement mantém o módulo sem JSX
        linhas: fatia.map((l) =>
          Object.fromEntries(Object.entries(l.cel).map(([k, v]) => [k, l.negrito ? createElement("strong", null, v) : v])),
        ),
        zebra: true,
      });
    }
  });
  return out;
}

export type AbaDocumento = { nome: string; matriz: (string | number)[][] };

function nomeAbaSeguro(bruto: string, usados: Set<string>): string {
  // XLSX: máx 31 chars, sem : \ / ? * [ ]
  const base = bruto.replace(/[:\\/?*[\]]/g, " ").slice(0, 31).trim() || "Aba";
  let nome = base;
  let n = 2;
  while (usados.has(nome)) {
    const sufixo = ` ${n}`;
    nome = base.slice(0, 31 - sufixo.length) + sufixo;
    n++;
  }
  usados.add(nome);
  return nome;
}

/** Abas do XLSX multi-aba, na ORDEM dos blocos. Rótulos/keys são os de CADA bloco (sem Map/Set global). */
export function abasDoDocumento(doc: DocumentoRelatorio, resultados: ResultadosPorBloco): AbaDocumento[] {
  const out: AbaDocumento[] = [];
  const usados = new Set<string>();
  doc.blocos.forEach((bloco, i) => {
    const r = resultados.get(bloco.id);
    if (!r) return;
    const plano = planoExport(r);
    const rotulo = bloco.titulo?.trim() || `Bloco ${i + 1}`;
    for (const aba of plano.abas) {
      const nome = nomeAbaSeguro(`B${i + 1} ${rotulo} ${aba.nome}`, usados);
      out.push({ nome, matriz: matrizAba(aba, plano.rotulos, plano.keysValidas) });
    }
  });
  return out;
}

/** CSV é mono-aba: só documento com 1 bloco e 1 aba de plano (sem subtotais). */
export function podeCsv(doc: DocumentoRelatorio, resultados: ResultadosPorBloco): boolean {
  if (doc.blocos.length !== 1) return false;
  const r = resultados.get(doc.blocos[0].id);
  if (!r) return false;
  return planoExport(r).formato === "csv";
}
