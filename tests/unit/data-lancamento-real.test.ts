// @vitest-environment happy-dom
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { describe, it, expect, afterEach } from "vitest";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";

import {
  TEXTO_LANCAR_DATA,
  bloqueiosLancar,
  aplicarDataLancamentoNoPatch,
  aplicarDataLancamentoRealNoPatch,
} from "@/lib/lancar";
import {
  DatasLancamentoBadges,
  passaPeriodoLancamento,
} from "@/components/expedicao/DatasLancamentoBadges";
import { CONDICAO_BY_KEY } from "@/lib/kanban-condicoes";
import { ALVO_DA_CONDICAO } from "@/lib/corvo/alvos";
import { PAGINA_DA_CONDICAO } from "@/lib/corvo/permissao";
import { CONDICOES_SECAO_SHEET, selosSecoesSheet } from "@/components/planejamento/planejamento-detail/ficha/selos-secoes";
import { byKey, colunaEditavelNoProduto, COLUNAS_PRODUTO } from "@/lib/produto-grade/colunas";
import { controleDaColuna, textoDaCelula } from "@/lib/produto-grade/celulas";
import { montarPayloadProduto, produtoParaDraft } from "@/lib/produto-grade/salvar";
import { mapearColagemProduto } from "@/lib/produto-grade/colar-tsv";
import { montarLinhas, type ModeloGradeEntrada } from "@/lib/produto-grade/linhas";
import { MAPA_EXPORT, adaptarExportProdutoDetalhado } from "@/lib/import/export-adapter";
import { validarConfig, CONFIG_PADRAO } from "@/lib/relatorio/config";
import { resumoFiltros } from "@/lib/relatorio/exportar";
import { campoLabel } from "@/lib/audit-legivel";
import { mensagemErro } from "@/lib/erro-mensagem";
import { emptyDraft, draftFromModeloRow } from "@/components/planejamento/modelo-shared";

let root: Root | null = null;
afterEach(() => {
  if (root) {
    act(() => root!.unmount());
    root = null;
  }
  document.body.innerHTML = "";
});

function renderDom(el: React.ReactElement): HTMLElement {
  const host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(el));
  return host;
}

describe("Deploy C Item 4 — Data de lançamento REAL (regras puras + UI)", () => {
  it("lancar.ts: exige Data de Lançamento Real e patch de BulkEdit trata planejada e real independentemente", () => {
    expect(TEXTO_LANCAR_DATA).toBe("Preencha a Data de Lançamento Real.");
    expect(
      bloqueiosLancar({ cqExigido: false, cqLiberado: false, moAprovada: true, temData: false }),
    ).toEqual([TEXTO_LANCAR_DATA]);

    const patch: Record<string, unknown> = {};
    aplicarDataLancamentoNoPatch(patch, false, "2026-11-01");
    aplicarDataLancamentoRealNoPatch(patch, false, "2026-11-10");
    expect(patch).toEqual({});

    aplicarDataLancamentoNoPatch(patch, true, "2026-11-01");
    aplicarDataLancamentoRealNoPatch(patch, true, "2026-11-10");
    expect(patch).toEqual({ data_lancamento: "2026-11-01", data_lancamento_real: "2026-11-10" });

    const patchLimpar: Record<string, unknown> = {};
    aplicarDataLancamentoRealNoPatch(patchLimpar, true, "");
    expect(patchLimpar).toEqual({ data_lancamento_real: null });
    expect("data_lancamento" in patchLimpar).toBe(false);
  });

  it("erro-mensagem traduz a recusa 42501 do servidor para Data de Lançamento Real", () => {
    expect(
      mensagemErro({ code: "42501", message: "Informe a Data de Lançamento Real." }, "Fallback"),
    ).toBe("Informe a Data de Lançamento Real.");
  });

  it("modelo-shared nasce com data_lancamento_real = null (nunca auto-preenchida) e hidrata do servidor", () => {
    expect(emptyDraft().data_lancamento_real).toBeNull();
    expect(draftFromModeloRow({ data_lancamento: "2026-10-01" }).data_lancamento_real).toBeNull();
    expect(
      draftFromModeloRow({ data_lancamento: "2026-10-01", data_lancamento_real: "2026-10-15" }),
    ).toMatchObject({ data_lancamento: "2026-10-01", data_lancamento_real: "2026-10-15" });
  });

  it("Expedição › Lançamentos: renderiza badges Planejado (borda amarela) e Real (borda verde)", () => {
    const host = renderDom(
      createElement(DatasLancamentoBadges, { planejada: "2026-11-05", real: "2026-11-12" }),
    );
    const plan = host.querySelector<HTMLElement>('[data-badge-data="planejada"]');
    const real = host.querySelector<HTMLElement>('[data-badge-data="real"]');
    expect(plan).not.toBeNull();
    expect(real).not.toBeNull();
    expect(plan!.textContent).toBe("Planejado: 05/11/2026");
    expect(plan!.className).toContain("border-amber-400");
    expect(plan!.className).toContain("bg-amber-50/70");
    expect(real!.textContent).toBe("Real: 12/11/2026");
    expect(real!.className).toContain("border-emerald-500");
    expect(real!.className).toContain("bg-emerald-50/70");
  });

  it("Expedição › Lançamentos: omite badge ausente e não renderiza nada quando ambas são nulas", () => {
    const soReal = renderDom(createElement(DatasLancamentoBadges, { planejada: null, real: "2026-12-01" }));
    expect(soReal.querySelector('[data-badge-data="planejada"]')).toBeNull();
    expect(soReal.querySelector('[data-badge-data="real"]')?.textContent).toBe("Real: 01/12/2026");

    act(() => root!.unmount());
    root = null;
    document.body.innerHTML = "";

    const vazio = renderDom(createElement(DatasLancamentoBadges, { planejada: null, real: null }));
    expect(vazio.querySelector('[data-testid="lancamento-datas-badges"]')).toBeNull();
  });

  it("Expedição › Lançamentos: passaPeriodoLancamento filtra por base Real (padrão) ou Planejada", () => {
    const card = { data_lancamento: "2026-10-05", data_lancamento_real: "2026-11-20" };
    expect(passaPeriodoLancamento(card, "real", "2026-11-01", "2026-11-30")).toBe(true);
    expect(passaPeriodoLancamento(card, "real", "2026-10-01", "2026-10-31")).toBe(false);
    expect(passaPeriodoLancamento(card, "planejada", "2026-10-01", "2026-10-31")).toBe(true);
    expect(passaPeriodoLancamento(card, "planejada", "2026-11-01", "2026-11-30")).toBe(false);
    expect(passaPeriodoLancamento({ data_lancamento: null, data_lancamento_real: null }, "real", "", "")).toBe(true);
    expect(passaPeriodoLancamento({ data_lancamento: "2026-10-05", data_lancamento_real: null }, "real", "2026-10-01", "")).toBe(false);
  });

  it("Kanban + Corvo + Selos + Auditoria cobrem data_lancamento_real_preenchida e rótulos", () => {
    expect(CONDICAO_BY_KEY.get("data_lancamento_preenchida")?.label).toBe("Data de Lançamento (planejada) preenchida");
    expect(CONDICAO_BY_KEY.get("data_lancamento_real_preenchida")?.label).toBe("Data de Lançamento Real preenchida");
    expect(ALVO_DA_CONDICAO.data_lancamento_real_preenchida).toEqual({
      tipo: "campo",
      secao: "lancamento",
      alvo: "data_lancamento_real_preenchida",
    });
    expect(PAGINA_DA_CONDICAO.data_lancamento_real_preenchida).toEqual({ qualquer: ["criacao_planejamento"] });
    expect(CONDICOES_SECAO_SHEET.lancamento).toEqual([
      "data_lancamento_preenchida",
      "data_lancamento_real_preenchida",
    ]);
    expect(campoLabel("data_lancamento")).toBe("Data de lançamento (planejada)");
    expect(campoLabel("data_lancamento_real")).toBe("Data de lançamento real");

    const selos = selosSecoesSheet({
      requeridas: new Set(),
      satisfeitas: null,
      podeVerCustos: false,
      infoCompleta: true,
      infoVazia: false,
      desenvolvimentoCompleto: false,
      desenvolvimentoVazia: true,
      modelistaCompleto: false,
      modelistaVazia: true,
      preco: null,
      maoObraAviso: null,
      anexos: { fotoModelo: false, fotoReferencia: false, desenho: false, croqui: false },
      lancamento: { lancado: false, data: "2026-10-05", dataReal: "2026-10-18" },
    });
    expect(selos.lancamento).toEqual({ tone: "muted", texto: "18/10/2026" });
  });

  it("Produto Grade: coluna data_lancamento_real editável ao lado de data_lancamento, respeita permissão e colagem TSV", () => {
    const idxPlan = COLUNAS_PRODUTO.findIndex((c) => c.key === "data_lancamento");
    const idxReal = COLUNAS_PRODUTO.findIndex((c) => c.key === "data_lancamento_real");
    expect(idxReal).toBe(idxPlan + 1);

    const colReal = byKey("data_lancamento_real")!;
    expect(colReal.tipo).toBe("date");
    expect(colReal.dono).toBe("planejamento");
    expect(controleDaColuna(colReal, true)).toBe("date");

    const modelo: ModeloGradeEntrada = {
      id: "m1", rev: 1, nome: "Vestido", ref: "VE01", estilista_id: null, linha_id: null,
      colecao: null, colecao_id: null, colecao_rotulo: null, subcolecao: null, semana: null,
      mes_id: null, ano_id: null, categoria_principal_id: null, subcategoria1_id: null, subcategoria2_id: null,
      status_planejamento: "em_planejamento", status_desenvolvimento: null, ordem_criacao_enviada: false,
      enviado_cad: false, versao: 1, origem: "interno", descricao_produto: null, ncm: null, titulo_pagina: null,
      peso_kg: null, comprimento_cm: null, largura_cm: null, altura_cm: null,
      preco_venda: null, preco_anterior: null, preco_atacado: null, tamanho_tipo: "letra",
      observacoes_gerais: null, observacoes_mao_obra: null,
      data_lancamento: "2026-11-01", data_lancamento_real: "2026-11-15", lancado: false,
    };

    expect(colunaEditavelNoProduto(colReal, modelo, (k) => k === "criacao_planejamento", null)).toBe(true);
    expect(colunaEditavelNoProduto(colReal, modelo, () => false, null)).toBe(false);

    const [linha] = montarLinhas([modelo]);
    expect(textoDaCelula(linha, colReal, () => null)).toBe("15/11/2026");

    const { payload } = montarPayloadProduto(
      { data_lancamento_real: "2026-12-03" },
      { modelo, canEdit: (k) => k === "criacao_planejamento", estado: null, integracaoPronta: true, acessorio: false },
    );
    expect(payload).toEqual({ data_lancamento_real: "2026-12-03" });

    const { payload: semPerm, omitidas } = montarPayloadProduto(
      { data_lancamento_real: "2026-12-03" },
      { modelo, canEdit: () => false, estado: null, integracaoPronta: true, acessorio: false },
    );
    expect(semPerm).toEqual({});
    expect(omitidas).toEqual([{ key: "data_lancamento_real", rotulo: "Data de lançamento real", motivo: "nao_edita" }]);

    // Colagem TSV (BR dd/mm/aaaa e inválida)
    const opcoesVazias = {
      estilistas: [], linhas: [], meses: [], anos: [], grupos: [], categorias: [],
      subcategorias1: [], subcategorias2: [], colecoes: [], subcolecoesPorColecao: new Map(),
      semanas: [], tamanhoTipos: [],
    };
    const resOk = mapearColagemProduto(
      { linhaIdx: 0, colIdx: 0 },
      [["20/12/2026"]],
      {
        linhas: [linha],
        colunas: [colReal],
        opcoes: opcoesVazias,
        otbOn: false,
        readOnly: false,
        integracaoPronta: true,
        canEdit: (k) => k === "criacao_planejamento",
        estadoDe: () => null,
        valorDe: () => produtoParaDraft(modelo),
      },
    );
    expect(resOk.patches).toEqual([{ linhaIdx: 0, modeloId: "m1", campos: { data_lancamento_real: "2026-12-20" } }]);

    const resInvalida = mapearColagemProduto(
      { linhaIdx: 0, colIdx: 0 },
      [["31/02/2026"]],
      {
        linhas: [linha],
        colunas: [colReal],
        opcoes: opcoesVazias,
        otbOn: false,
        readOnly: false,
        integracaoPronta: true,
        canEdit: (k) => k === "criacao_planejamento",
        estadoDe: () => null,
        valorDe: () => produtoParaDraft(modelo),
      },
    );
    expect(resInvalida.patches).toEqual([]);
    expect(resInvalida.ignoradas[0]?.motivo).toBe("numero-invalido");
  });

  it("Exportar / Importar aceita rótulo legado 'Data de lançamento' + novos '(planejada)' e 'real' como somente leitura", () => {
    expect(MAPA_EXPORT["Data de lançamento"]).toBeNull();
    expect(MAPA_EXPORT["Data de lançamento (planejada)"]).toBeNull();
    expect(MAPA_EXPORT["Data de lançamento real"]).toBeNull();

    const r = adaptarExportProdutoDetalhado({
      SKU: [
        ["Nome", "REF / SKU", "Origem", "Data de lançamento", "Data de lançamento (planejada)", "Data de lançamento real"],
        ["Blusa", "REF01", "revenda", "01/10/2026", "02/10/2026", "10/10/2026"],
      ],
    });
    expect(r.colunasDesconhecidas).toEqual([]);
    expect(r.linhas).toHaveLength(1);
    expect(r.linhas[0]._exportSoLeitura?.["Data de lançamento"]).toBe("01/10/2026");
    expect(r.linhas[0]._exportSoLeitura?.["Data de lançamento (planejada)"]).toBe("02/10/2026");
    expect(r.linhas[0]._exportSoLeitura?.["Data de lançamento real"]).toBe("10/10/2026");
  });

  it("Relatórios: validarConfig aceita periodo.base = 'data_lancamento_real' e resumoFiltros exibe o rótulo", () => {
    const cfg = {
      ...CONFIG_PADRAO,
      periodo: { base: "data_lancamento_real" as const, de: "2026-11-01", ate: "2026-11-30" },
    };
    expect(validarConfig(cfg).ok).toBe(true);
    expect(resumoFiltros(cfg)).toContain("Data de lançamento real de 01/11/2026 a 30/11/2026");
  });

  it("Card do Planejamento (ModeloCard): exibe 'Lançamento planejado' acima de 'Lançamento real'", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/routes/_authenticated/criacao.planejamento.tsx", "utf8");
    const iPlan = src.indexOf(">Lançamento planejado<");
    const iReal = src.indexOf(">Lançamento real<");
    expect(iPlan).toBeGreaterThan(-1);
    expect(iReal).toBeGreaterThan(iPlan);
    expect(src.slice(iPlan, iReal)).toContain("data_lancamento");
  });
});
