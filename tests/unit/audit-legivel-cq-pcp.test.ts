// @vitest-environment happy-dom
// CQ do PCP (Deploy F, Tarefa 12) — a Auditoria da tela e o Excel mostram o CQ do PCP em português: a frase da ação ("Confirmou CQ do PCP"), o estado (Pendente/Confirmado), o motivo
// ("Expedição desfeita"), as medidas de → para por linha e tamanho, o nome da entidade e os 4 interruptores da Config da Loja. Os dados abaixo têm o formato REAL que o banco grava
// (`_audit_acao` das migrations 999900 e 999920; conferido numa transação revertida na cópia local com `auditoria_listar`), lidos pelo leitor de verdade (`lerListar`).
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { montar } from "./_fix_hidratacao/dom-helpers";
import {
  CAMPO_LABEL,
  campoLabel,
  descricaoLegivel,
  ehCampoOculto,
  nomeDaEntidade,
  rotuloDaAcaoCqPcp,
  rotuloDaAcaoCqPcpPorDados,
  textoComNomesDoMural,
  valLegivel,
} from "@/lib/audit-legivel";
import { paresDaLinha, paresDoCqPcpNoHistorico, partesDaDescricao, tamanhoNaAuditoria, tituloDoGrupo } from "@/lib/auditoria/agrupar";
import { linhasDoExcel, COLUNAS_EXCEL } from "@/lib/auditoria/exportar";
import { lerListar, type GrupoAuditoria, type LinhaAuditoria } from "@/lib/auditoria/leitor";
import { textoDoPar } from "@/lib/auditoria/ficha";
import { rotuloColuna } from "@/lib/config-loja-colab";
import { secaoDoEvento } from "@/lib/historico-filtros";

// o detalhe lê os nomes (cor, pessoa…) por um gancho que fala com o banco: aqui não há nada a resolver
vi.mock("@/components/auditoria/useAuditoria", () => ({
  useNomesDasLinhas: () => ({ nomes: {}, carregando: false, erro: null, tentarDeNovo: () => {} }),
}));
import { AuditoriaDetalhe } from "@/components/auditoria/AuditoriaDetalhe";

const MODELO = "39ea6ce1-cbeb-4d4c-8692-5ce1ca17b448";
const ctx = { nomes: {} as Record<string, string>, fuso: "America/Sao_Paulo" };
const BUSTO = (...medidas: [string, number][]) => ({ chave: "busto", rotulo: "BUSTO", manual: false, medidas: medidas.map(([tam, cm]) => ({ tam, cm })) });
const GOLA = (...medidas: [string, number][]) => ({ chave: "m-gola", rotulo: "GOLA", manual: true, medidas: medidas.map(([tam, cm]) => ({ tam, cm })) });

/** Uma linha da `auditoria_listar` (formato da 650000) para o CQ do PCP. */
function linhaBruta(o: Record<string, unknown> = {}) {
  return {
    id: "l1", quando: "2026-12-29T01:23:13.266122+00:00", acao: "editar", entidade: "CQ do PCP", tabela: "producao_cq_pcp", registro_id: MODELO, descricao: "Confirmou CQ do PCP",
    dados: {}, verbo: "editou", area: "pcp_servicos", rotulo: "REF 4821", modelo_id: MODELO, origem: "pessoa", motivo: null, user_id: "u1", user_nome: "cq editor", tenant_id: "t1", oculto: false, descricao_resumida: false, ...o,
  };
}
function grupoDe(linhas: Record<string, unknown>[], extra: Record<string, unknown> = {}): GrupoAuditoria {
  const raw = {
    chave: "s:x|u1|t1|1", quando: "2026-12-29T01:23:13.266122+00:00", pessoa: { user_id: "u1", nome: "cq editor", removida: false }, origem: "pessoa", motivo: null,
    verbo: "editou", area: "pcp_servicos", rotulo: "REF 4821", modelo_id: MODELO, tenant_id: "t1", loja_nome: "Loja Teste", qtd: linhas.length, linhas_truncadas: false, linhas, ...extra,
  };
  return lerListar({ grupos: [raw], proximo_cursor: null, mascarado: false }).grupos[0];
}
const resumo = (l: Pick<LinhaAuditoria, "dados" | "tabela">) => paresDaLinha(l, ctx).map((p) => `${p.rotulo}: ${p.de ?? "·"} → ${p.para}`);

const L_CONFIRMOU = linhaBruta({
  descricao: "Confirmou CQ do PCP",
  dados: { status: { de: "pendente", para: "confirmado" }, linhas: { de: [BUSTO(["38|P", 92])], para: [BUSTO(["38|P", 92.5])] } },
});
const L_CONFIRMOU_PRIMEIRA_VEZ = linhaBruta({ dados: { status: { de: null, para: "confirmado" }, linhas: { de: null, para: [BUSTO(["38|P", 92.5])] } } });
const L_REABRIU = linhaBruta({ descricao: "Reabriu CQ do PCP", dados: { status: { de: "confirmado", para: "pendente" } } });
const L_REABRIU_EXPEDICAO = linhaBruta({
  descricao: "Reabriu CQ do PCP (Expedicao desfeita)",
  dados: { status: { de: "confirmado", para: "pendente" }, motivo: { de: null, para: "expedicao_desfeita" } },
});
const L_SALVOU = linhaBruta({ descricao: "Salvou CQ do PCP", verbo: "salvou", dados: { linhas: { de: null, para: [BUSTO(["38|P", 92.5])] } } });

describe("frases: as 4 descrições do CQ do PCP saem legíveis", () => {
  it("as 3 frases iguais ficam como o banco escreveu e a 4ª ganha o acento de 'Expedição'", () => {
    expect(descricaoLegivel("Salvou CQ do PCP")).toBe("Salvou CQ do PCP");
    expect(descricaoLegivel("Confirmou CQ do PCP")).toBe("Confirmou CQ do PCP");
    expect(descricaoLegivel("Reabriu CQ do PCP")).toBe("Reabriu CQ do PCP");
    expect(descricaoLegivel("Reabriu CQ do PCP (Expedicao desfeita)")).toBe("Reabriu CQ do PCP (Expedição desfeita)");
    expect(partesDaDescricao("Reabriu CQ do PCP (Expedicao desfeita)")).toEqual({ inicio: "Reabriu CQ do PCP (Expedição desfeita)", detalhe: null });
  });
  it("é FRASE INTEIRA: um texto parecido de outra origem não muda", () => {
    expect(descricaoLegivel("Reabriu CQ do PCP (Expedicao desfeita) agora")).toBe("Reabriu CQ do PCP (Expedicao desfeita) agora");
    expect(descricaoLegivel("Editou Parcela — Expedicao desfeita")).toBe("Editou Parcela — Expedicao desfeita");
  });
});

describe("rotuloDaAcaoCqPcp: o texto da ação, só para a tabela do CQ do PCP", () => {
  it("devolve a frase das 4 ações (a 4ª com acento) quando a tabela é a do CQ do PCP", () => {
    expect(rotuloDaAcaoCqPcp({ tabela: "producao_cq_pcp", descricao: "Salvou CQ do PCP" })).toBe("Salvou CQ do PCP");
    expect(rotuloDaAcaoCqPcp({ tabela: "producao_cq_pcp", descricao: "Confirmou CQ do PCP" })).toBe("Confirmou CQ do PCP");
    expect(rotuloDaAcaoCqPcp({ tabela: "producao_cq_pcp", descricao: "Reabriu CQ do PCP" })).toBe("Reabriu CQ do PCP");
    expect(rotuloDaAcaoCqPcp({ tabela: "producao_cq_pcp", descricao: "Reabriu CQ do PCP (Expedicao desfeita)" })).toBe("Reabriu CQ do PCP (Expedição desfeita)");
  });
  it("devolve null no resto: outra tabela com a mesma frase, frase desconhecida, linha de exclusão, vazio e ausente", () => {
    expect(rotuloDaAcaoCqPcp({ tabela: "modelos", descricao: "Confirmou CQ do PCP" })).toBeNull();
    expect(rotuloDaAcaoCqPcp({ tabela: "producao_cq_pcp", descricao: "Excluiu producao_cq_pcp" })).toBeNull();
    expect(rotuloDaAcaoCqPcp({ tabela: "producao_cq_pcp", descricao: "Confirmou CQ do PCP — algo a mais" })).toBeNull();
    expect(rotuloDaAcaoCqPcp({ tabela: "producao_cq_pcp", descricao: null })).toBeNull();
    expect(rotuloDaAcaoCqPcp({ tabela: null, descricao: "Salvou CQ do PCP" })).toBeNull();
    expect(rotuloDaAcaoCqPcp({})).toBeNull();
    expect(rotuloDaAcaoCqPcp({ tabela: "producao_cq_pcp", descricao: "constructor" })).toBeNull();
  });
});

describe("titulo_do_grupo: o título da gravação do CQ do PCP", () => {
  it("grupo do Confirmar e do Reabrir: a frase, não 'Editou'", () => {
    expect(tituloDoGrupo(grupoDe([L_CONFIRMOU]))).toBe("Confirmou CQ do PCP");
    expect(tituloDoGrupo(grupoDe([L_REABRIU]))).toBe("Reabriu CQ do PCP");
    expect(tituloDoGrupo(grupoDe([L_REABRIU_EXPEDICAO]))).toBe("Reabriu CQ do PCP (Expedição desfeita)");
  });
  it("grupo do Salvar rascunho (verbo 'salvou'): a frase 'Salvou CQ do PCP'", () => {
    expect(tituloDoGrupo(grupoDe([L_SALVOU], { verbo: "salvou" }))).toBe("Salvou CQ do PCP");
  });
  it("vários Confirmar no mesmo grupo (mesma frase em todas as linhas) continuam com a frase", () => {
    expect(tituloDoGrupo(grupoDe([L_CONFIRMOU, { ...L_CONFIRMOU, id: "l2" }]))).toBe("Confirmou CQ do PCP");
  });
  it("grupo MISTO (frases diferentes, ou CQ do PCP junto de outra tabela, ou o grupo cortado pelo banco): o título de sempre, nunca uma frase só de uma das linhas", () => {
    expect(tituloDoGrupo(grupoDe([L_CONFIRMOU, L_REABRIU]))).toBe("Editou");
    expect(tituloDoGrupo(grupoDe([L_CONFIRMOU, L_REABRIU, L_SALVOU], { verbo: "salvou" }))).toBe("Salvou");
    const outra = linhaBruta({ id: "o1", entidade: "Modelo", tabela: "modelos", descricao: 'Editou Modelo "Camisa"', dados: { nome: { de: "a", para: "b" } } });
    expect(tituloDoGrupo(grupoDe([L_CONFIRMOU, outra]))).toBe("Editou");
    expect(tituloDoGrupo(grupoDe([L_CONFIRMOU], { qtd: 5 }))).toBe("Editou");
    expect(tituloDoGrupo(grupoDe([L_CONFIRMOU], { linhas_truncadas: true }))).toBe("Editou");
  });
  it("outras_tabelas_iguais (título): grupo 'editou' de outra tabela, sem linhas ou só com o verbo segue 'Editou'/'Salvou'", () => {
    const outra = linhaBruta({ id: "o1", entidade: "Modelo", tabela: "modelos", descricao: 'Editou Modelo "Camisa"', dados: { nome: { de: "a", para: "b" } } });
    expect(tituloDoGrupo(grupoDe([outra]))).toBe("Editou");
    expect(tituloDoGrupo(grupoDe([], { qtd: 0 }))).toBe("Editou");
    expect(tituloDoGrupo({ verbo: "salvou" })).toBe("Salvou");
    expect(tituloDoGrupo({ verbo: "algo_novo" })).toBe("Outra ação");
  });
});

describe("excel_acao: a coluna Ação do Excel traz a frase", () => {
  const COL_ACAO = COLUNAS_EXCEL.indexOf("Ação");
  const COL_ENTIDADE = COLUNAS_EXCEL.indexOf("Entidade");
  const COL_DESC = COLUNAS_EXCEL.indexOf("Descrição");
  const COL_ALT = COLUNAS_EXCEL.indexOf("Alterações");
  const linhasExcel = (ls: Record<string, unknown>[], extra: Record<string, unknown> = {}) => linhasDoExcel([grupoDe(ls, extra)], ctx);

  it("Confirmar, Reabrir, Reabrir por Expedição desfeita e Salvar: a frase na coluna Ação, a entidade e a descrição legíveis", () => {
    const [confirmou, reabriu, expedicao, salvou] = linhasExcel([L_CONFIRMOU, L_REABRIU, L_REABRIU_EXPEDICAO, L_SALVOU]);
    expect(confirmou[COL_ACAO]).toBe("Confirmou CQ do PCP");
    expect(reabriu[COL_ACAO]).toBe("Reabriu CQ do PCP");
    expect(expedicao[COL_ACAO]).toBe("Reabriu CQ do PCP (Expedição desfeita)");
    expect(salvou[COL_ACAO]).toBe("Salvou CQ do PCP");
    for (const l of [confirmou, reabriu, expedicao, salvou]) {
      expect(l[COL_ENTIDADE]).toBe("CQ do PCP");
      expect(l.join(" | ")).not.toContain("producao_cq_pcp");
    }
    expect(expedicao[COL_DESC]).toBe("Reabriu CQ do PCP (Expedição desfeita)");
    expect(confirmou[COL_ALT]).toBe("Status: Pendente → Confirmado | BUSTO 38/P: 92 → 92,5 cm");
    expect(expedicao[COL_ALT]).toBe("Status: Confirmado → Pendente | Motivo: — → Expedição desfeita");
  });
  it("outras_tabelas_iguais (Excel): a linha 'editou' de outra tabela segue 'Editou' (e 'salvou', 'Salvou')", () => {
    const outra = linhaBruta({ id: "o1", entidade: "Modelo", tabela: "modelos", descricao: 'Editou Modelo "Camisa"', dados: { nome: { de: "a", para: "b" } } });
    const salvouOutra = linhaBruta({ id: "o2", entidade: "Modelo", tabela: "modelos", descricao: "Salvou", verbo: "salvou", dados: { nome: { de: "a", para: "b" } } });
    const [a, b] = linhasExcel([outra, salvouOutra]);
    expect(a[COL_ACAO]).toBe("Editou");
    expect(b[COL_ACAO]).toBe("Salvou");
  });
});

describe("selo_do_detalhe: AuditoriaDetalhe (render) mostra a frase no selo", () => {
  async function detalhe(linhas: Record<string, unknown>[], extra: Record<string, unknown> = {}) {
    const m = await montar(createElement(AuditoriaDetalhe, { grupo: grupoDe(linhas, extra), fuso: ctx.fuso, onFiltrar: () => {} }));
    const itens = Array.from(m.container.querySelectorAll("ul.space-y-3 > li"));
    return { m, itens, texto: m.container.textContent ?? "" };
  }
  const contar = (t: string, frase: string) => t.split(frase).length - 1;

  it("o selo diz 'Confirmou CQ do PCP' (e não 'Editou'), sem repetir a frase ao lado; mostra o estado e as medidas", async () => {
    const { m, itens, texto } = await detalhe([L_CONFIRMOU]);
    try {
      expect(itens).toHaveLength(1);
      expect(contar(texto, "Confirmou CQ do PCP")).toBe(1);
      expect(texto).not.toContain("Editou");
      expect(texto).toContain("Status:");
      expect(texto).toContain("Pendente");
      expect(texto).toContain("Confirmado");
      expect(texto).toContain("BUSTO 38/P:");
      expect(texto).toContain("92,5 cm");
      expect(texto).not.toContain("producao_cq_pcp");
    } finally {
      await m.desmontar();
    }
  });
  it("Reabriu e Reabriu por Expedição desfeita: o selo traz a frase de cada uma; Salvou, a dele", async () => {
    const a = await detalhe([L_REABRIU]);
    const b = await detalhe([L_REABRIU_EXPEDICAO]);
    const c = await detalhe([L_SALVOU], { verbo: "salvou" });
    try {
      expect(contar(a.texto, "Reabriu CQ do PCP")).toBe(1);
      expect(contar(b.texto, "Reabriu CQ do PCP (Expedição desfeita)")).toBe(1);
      expect(b.texto).toContain("Expedição desfeita");
      expect(b.texto).not.toContain("Expedicao");
      expect(contar(c.texto, "Salvou CQ do PCP")).toBe(1);
      expect(c.texto).not.toContain("Editou");
      // o primeiro rascunho não tem estado: nenhuma linha de Status vazia
      expect(c.texto).not.toContain("Status");
    } finally {
      await a.m.desmontar();
      await b.m.desmontar();
      await c.m.desmontar();
    }
  });
  it("outras_tabelas_iguais (selo): a linha 'editou' de outra tabela segue 'Editou' e mantém o texto do começo ao lado", async () => {
    const outra = linhaBruta({ id: "o1", entidade: "Modelo", tabela: "modelos", descricao: 'Editou Modelo "Camisa"', dados: { nome: { de: "a", para: "b" } } });
    const { m, texto } = await detalhe([outra]);
    try {
      expect(texto).toContain("Editou");
      expect(texto).toContain('Editou Modelo "Camisa"');
    } finally {
      await m.desmontar();
    }
  });
});

describe("legivel_confirmou / legivel_reabriu_por_expedicao: o estado e o motivo", () => {
  it("legivel_confirmou: 'Status: Pendente → Confirmado' vem ANTES das medidas, que saem 'BUSTO 38/P: 92 → 92,5 cm'", () => {
    expect(resumo({ tabela: "producao_cq_pcp", dados: lerDadosDe(L_CONFIRMOU) })).toEqual(["Status: Pendente → Confirmado", "BUSTO 38/P: 92 → 92,5 cm"]);
  });
  it("Confirmar na primeira vez: o estado nasce de '—' (nada antes) e a medida nova sai '— → 92,5 cm'", () => {
    expect(resumo({ tabela: "producao_cq_pcp", dados: lerDadosDe(L_CONFIRMOU_PRIMEIRA_VEZ) })).toEqual(["Status: — → Confirmado", "BUSTO 38/P: — → 92,5 cm"]);
  });
  it("Reabrir: 'Status: Confirmado → Pendente' e nenhuma linha de medida (o banco não manda `linhas`)", () => {
    expect(resumo({ tabela: "producao_cq_pcp", dados: lerDadosDe(L_REABRIU) })).toEqual(["Status: Confirmado → Pendente"]);
  });
  it("legivel_reabriu_por_expedicao: 'Motivo: — → Expedição desfeita' (o código `expedicao_desfeita` nunca aparece)", () => {
    const t = resumo({ tabela: "producao_cq_pcp", dados: lerDadosDe(L_REABRIU_EXPEDICAO) });
    expect(t).toEqual(["Status: Confirmado → Pendente", "Motivo: — → Expedição desfeita"]);
    expect(t.join(" ")).not.toContain("expedicao_desfeita");
  });
  it("primeiro rascunho salvo: 'Salvou CQ do PCP' + as medidas, SEM linha de status", () => {
    const t = resumo({ tabela: "producao_cq_pcp", dados: lerDadosDe(L_SALVOU) });
    expect(t).toEqual(["BUSTO 38/P: — → 92,5 cm"]);
    expect(t.join(" ")).not.toMatch(/status/i);
  });
  it("controle: 'status' e 'motivo' de OUTRAS tabelas não mudam (parcela aberta → paga; motivo digitado do Mural)", () => {
    expect(resumo({ tabela: "parcelas", dados: lerDadosDe(linhaBruta({ dados: { status: { de: "aberta", para: "paga" } } })) })).toEqual(["Status: aberta → paga"]);
    expect(resumo({ tabela: "parcelas", dados: lerDadosDe(linhaBruta({ dados: { status: { de: "pendente", para: "confirmado" } } })) })).toEqual(["Status: pendente → confirmado"]);
    expect(resumo({ tabela: "mural_pedidos_troca", dados: lerDadosDe(linhaBruta({ dados: { motivo: { de: null, para: "expedicao_desfeita" } } })) })).toEqual(["Motivo: — → expedicao_desfeita"]);
    // sem a tabela (chamada antiga com só `dados`) nada muda
    expect(paresDaLinha({ dados: lerDadosDe(L_CONFIRMOU) }, ctx).map((p) => p.para)).toContain("confirmado");
  });
  it("valor de estado que o site não conhece passa como veio (nunca some nem vira erro)", () => {
    expect(resumo({ tabela: "producao_cq_pcp", dados: lerDadosDe(linhaBruta({ dados: { status: { de: "pendente", para: "em_revisao" } } })) })).toEqual(["Status: pendente → em_revisao"]);
  });
});

describe("legivel_linhas_de_para: as medidas por linha e tamanho", () => {
  const medidas = (de: unknown, para: unknown) => resumo({ tabela: "producao_cq_pcp", dados: lerDadosDe(linhaBruta({ dados: { linhas: { de, para } } })) });

  it("legivel_linhas_de_para: 'BUSTO 38/P: 92 → 92,5 cm' (o número com vírgula) e medida nova '— → 92,5 cm'", () => {
    expect(medidas([BUSTO(["38|P", 92])], [BUSTO(["38|P", 92.5])])).toEqual(["BUSTO 38/P: 92 → 92,5 cm"]);
    expect(medidas([BUSTO(["38|P", 92])], [BUSTO(["38|P", 92], ["40|M", 95.25])])).toEqual(["BUSTO 40/M: — → 95,25 cm"]);
  });
  it("só o que mudou: tamanho igual não entra; várias linhas e tamanhos saem na ordem do 'para'", () => {
    expect(medidas([BUSTO(["38|P", 92], ["40|M", 94]), GOLA(["38|P", 10])], [BUSTO(["38|P", 93], ["40|M", 94]), GOLA(["38|P", 10.5], ["40|M", 11])])).toEqual([
      "BUSTO 38/P: 92 → 93 cm",
      "GOLA 38/P: 10 → 10,5 cm",
      "GOLA 40/M: — → 11 cm",
    ]);
  });
  it("medida que sumiu: 'BUSTO 40/M: 95 cm → —' (a unidade fica no último número que aparece)", () => {
    expect(medidas([BUSTO(["38|P", 92], ["40|M", 95])], [BUSTO(["38|P", 92])])).toEqual(["BUSTO 40/M: 95 cm → —"]);
  });
  it("linha manual nova, removida e renomeada: nunca sai vazio", () => {
    expect(medidas([BUSTO(["38|P", 92])], [BUSTO(["38|P", 92]), GOLA(["38|P", 10.5])])).toEqual(["GOLA 38/P: — → 10,5 cm"]);
    expect(medidas([BUSTO(["38|P", 92]), GOLA(["38|P", 10.5])], [BUSTO(["38|P", 92])])).toEqual(["GOLA 38/P: 10,5 cm → —"]);
    expect(medidas([BUSTO(["38|P", 92]), GOLA()], [BUSTO(["38|P", 92]), GOLA(), { ...GOLA(), chave: "m-manga", rotulo: "MANGA" }])).toEqual(["MANGA: — → linha adicionada"]);
    expect(medidas([BUSTO(["38|P", 92]), GOLA()], [BUSTO(["38|P", 92])])).toEqual(["GOLA: linha existente → —"]);
    expect(medidas([GOLA(["38|P", 10])], [{ ...GOLA(["38|P", 10]), rotulo: "GOLA ALTA" }])).toEqual(["Nome da linha: GOLA → GOLA ALTA"]);
  });
  it("tamanho (Debugger E2): a chave do banco '38|P' sai 'BUSTO 38/P' (os DOIS nomes); chave sem '|' (UN, ou legado '38') fica como está", () => {
    expect(medidas([BUSTO(["38|P", 92])], [BUSTO(["38|P", 92.5])])).toEqual(["BUSTO 38/P: 92 → 92,5 cm"]);
    expect(medidas(null, [BUSTO(["UN", 95])])).toEqual(["BUSTO UN: — → 95 cm"]);
    expect(medidas(null, [BUSTO(["38", 95])])).toEqual(["BUSTO 38: — → 95 cm"]);
    expect(tamanhoNaAuditoria("38|P")).toBe("38/P");
    expect(tamanhoNaAuditoria("UN")).toBe("UN");
    // o `campo` do par (a chave do React) segue com a chave crua e única
    const campos = paresDaLinha({ tabela: "producao_cq_pcp", dados: lerDadosDe(linhaBruta({ dados: { linhas: { de: null, para: [BUSTO(["38|P", 92], ["40|M", 94])] } } })) }, ctx).map((p) => p.campo);
    expect(new Set(campos).size).toBe(campos.length);
    expect(campos.every((c) => c.includes("|"))).toBe(true);
  });
  const FIXAS_VAZIAS = () => [
    { chave: "ombro_a_ombro", rotulo: "OMBRO A OMBRO", manual: false, medidas: [] },
    BUSTO(),
    { chave: "cintura", rotulo: "CINTURA", manual: false, medidas: [] },
    { chave: "quadril", rotulo: "QUADRIL", manual: false, medidas: [] },
    { chave: "comprimento_total", rotulo: "COMPRIMENTO TOTAL", manual: false, medidas: [] },
  ];
  it("linha FIXA vazia (Debugger S7a): o 1º Salvar não mostra as fixas sem medida como 'linha adicionada'; só a medida digitada aparece", () => {
    const comMedida = FIXAS_VAZIAS().map((l) => (l.chave === "busto" ? BUSTO(["38|P", 92.5]) : l));
    expect(medidas(null, comMedida)).toEqual(["BUSTO 38/P: — → 92,5 cm"]);
    // nenhuma medida digitada (só uma linha manual vazia): a manual aparece, as fixas não
    expect(medidas(null, [...FIXAS_VAZIAS(), GOLA()])).toEqual(["GOLA: — → linha adicionada"]);
    // as fixas vazias saindo (registro novo sem elas) também não geram "linha existente → —"
    expect(medidas(FIXAS_VAZIAS(), [GOLA()])).toEqual(["GOLA: — → linha adicionada"]);
    // linha MANUAL vazia saindo continua aparecendo
    expect(medidas([...FIXAS_VAZIAS(), GOLA()], FIXAS_VAZIAS())).toEqual(["GOLA: linha existente → —"]);
    // nada de novo no 1º Salvar com tudo vazio: nenhuma linha (a ordem das 5 fixas não é "alterada")
    expect(medidas(null, FIXAS_VAZIAS())).toEqual([]);
  });
  it("mudou só a ordem das linhas: um aviso, não uma linha vazia; nada mudou de verdade: nenhuma linha", () => {
    expect(medidas([BUSTO(["38|P", 92]), GOLA(["38|P", 10])], [GOLA(["38|P", 10]), BUSTO(["38|P", 92])])).toEqual(["Medidas: · → ordem das linhas alterada"]);
    expect(medidas([], [])).toEqual([]);
    expect(medidas(null, [])).toEqual([]);
  });
  it("o rótulo manual digitado NUNCA vira o nome do campo técnico: rótulo com travessão, dois-pontos e '_at' sai como texto", () => {
    const esquisita = { chave: "m-x", rotulo: "Cava — a enviar: criado_at", manual: true, medidas: [{ tam: "38", cm: 5 }] };
    expect(medidas(null, [esquisita])).toEqual(["Cava — a enviar: criado_at 38: — → 5 cm"]);
  });
  it("cada medida tem um `campo` próprio (é a chave do React na lista)", () => {
    const pares = paresDaLinha({ tabela: "producao_cq_pcp", dados: lerDadosDe(linhaBruta({ dados: { linhas: { de: null, para: [BUSTO(["38|P", 92], ["40|M", 94]), GOLA(["38|P", 10])] } } })) }, ctx);
    expect(new Set(pares.map((p) => p.campo)).size).toBe(pares.length);
    expect(pares).toHaveLength(3);
  });
  it("valor escondido pelo banco (quem não pode ver) continua escondido, no campo todo", () => {
    const oculto = lerDadosDe(linhaBruta({ dados: { linhas: { de: null, para: null, oculto: true } } }));
    expect(paresDaLinha({ tabela: "producao_cq_pcp", dados: oculto }, ctx).map((p) => [p.rotulo, p.oculto])).toEqual([["Linhas", true]]);
    const dentro = lerDadosDe(linhaBruta({ dados: { linhas: { de: [BUSTO(["38|P", 92])], para: [{ ...BUSTO(["38|P", 92.5]), medidas: [{ tam: "38", cm: { de: null, para: null, oculto: true } }] }] } } }));
    const pares = paresDaLinha({ tabela: "producao_cq_pcp", dados: dentro }, ctx);
    expect(pares).toHaveLength(1);
    expect(pares[0].para).toBe("sem permissão para ver valores");
  });
  it("formato que o site não entende cai no texto de sempre (sem lançar)", () => {
    for (const estranho of ["texto", 5, { a: 1 }, [1, 2], [{ chave: "x" }], [{ chave: "a", rotulo: "A", medidas: "não" }], [{ chave: "a", rotulo: "A", medidas: [{ tam: "38", cm: "92" }] }]]) {
      const t = medidas(null, estranho);
      expect(t).toHaveLength(1);
      expect(t[0]).toMatch(/^Linhas: — → /);
    }
  });
  it("o texto do Excel junta o rótulo, o antes e o depois (mesma frase da tela)", () => {
    const p = paresDaLinha({ tabela: "producao_cq_pcp", dados: lerDadosDe(L_CONFIRMOU) }, ctx);
    expect(p.map((x) => textoDoPar("alterado", x))).toEqual(["Status: Pendente → Confirmado", "BUSTO 38/P: 92 → 92,5 cm"]);
  });
});

describe("legivel_excluiu: a exclusão do CQ do PCP não mostra o nome técnico da tabela", () => {
  it("entidade 'producao_cq_pcp' (o gatilho de campo grava o nome da tabela) vira 'CQ do PCP'; a ação do banco já grava 'CQ do PCP'", () => {
    expect(nomeDaEntidade("producao_cq_pcp")).toBe("CQ do PCP");
    expect(nomeDaEntidade("CQ do PCP", "producao_cq_pcp")).toBe("CQ do PCP");
  });
  it("'Excluiu producao_cq_pcp' vira 'Excluiu CQ do PCP' (nunca o nome da tabela), na descrição e no texto livre", () => {
    expect(descricaoLegivel("Excluiu producao_cq_pcp")).toBe("Excluiu CQ do PCP");
    expect(partesDaDescricao("Excluiu producao_cq_pcp").inicio).toBe("Excluiu CQ do PCP");
    expect(textoComNomesDoMural("Criou producao_cq_pcp")).toBe("Criou CQ do PCP");
    expect(descricaoLegivel("Excluiu producao_cq_pcp").includes("producao_cq_pcp")).toBe(false);
  });
  it("a ficha do excluído (formato real do `_audit_ficha`): rótulos legíveis, data e hora no fuso da loja, medidas por linha; sem o id do modelo nem o id da pessoa", () => {
    const ficha = {
      linhas: { de: [BUSTO(["38|P", 93], ["40|M", 95.25]), GOLA(["38|P", 10.5])], para: null },
      status: { de: "confirmado", para: null },
      modelo_id: { de: MODELO, para: null },
      confirmado_em: { de: "2026-12-29T01:23:13.266122+00:00", para: null },
      confirmado_por: { de: "e968db38-73b0-485a-94e0-9488913aff7e", para: null },
      confirmado_por_nome: { de: "cq editor", para: null },
      reaberto_em: { de: "2026-12-30T12:00:00+00:00", para: null },
      reaberto_por: { de: "e968db38-73b0-485a-94e0-9488913aff7e", para: null },
      reaberto_por_nome: { de: "outra pessoa", para: null },
    };
    const t = paresDaLinha({ tabela: "producao_cq_pcp", dados: lerDadosDe(linhaBruta({ acao: "excluir", verbo: "excluiu", descricao: "Excluiu producao_cq_pcp", entidade: "producao_cq_pcp", dados: ficha })) }, ctx)
      .map((p) => textoDoPar("excluido", p));
    expect(t).toEqual([
      "Status: Confirmado",
      "BUSTO 38/P: 93 cm",
      "BUSTO 40/M: 95,25 cm",
      "GOLA 38/P: 10,5 cm",
      "Confirmado em: 28/12/2026 22:23",
      "Confirmado por: cq editor",
      "Reaberto em: 30/12/2026 09:00",
      "Reaberto por: outra pessoa",
    ]);
    expect(t.join(" ")).not.toMatch(/e968db38|39ea6ce1|modelo/i);
  });
  it("os campos da ficha ganham rótulo e os ids somem", () => {
    expect(campoLabel("confirmado_por_nome")).toBe("Confirmado por");
    expect(campoLabel("reaberto_por_nome")).toBe("Reaberto por");
    expect(campoLabel("confirmado_em")).toBe("Confirmado em");
    expect(campoLabel("reaberto_em")).toBe("Reaberto em");
    expect(ehCampoOculto("confirmado_por")).toBe(true);
    expect(ehCampoOculto("reaberto_por")).toBe(true);
    expect(ehCampoOculto("confirmado_por_nome")).toBe(false);
    expect(ehCampoOculto("confirmado_em")).toBe(false);
  });
});

describe("config_loja_cq_pcp_legivel: os 4 interruptores da Config da Loja na Auditoria", () => {
  const CHAVES = ["cq_pcp_pp", "cq_pcp_pa", "cq_pcp_pi", "cq_pcp_acessorios"] as const;
  it("rótulos iguais aos da tela da Config da Loja (`rotuloColuna`)", () => {
    expect(campoLabel("cq_pcp_pp")).toBe("CQ do PCP — PP (Produção Própria)");
    expect(campoLabel("cq_pcp_pa")).toBe("CQ do PCP — PA (Produto Acabado)");
    expect(campoLabel("cq_pcp_pi")).toBe("CQ do PCP — PI (Produto Importado)");
    expect(campoLabel("cq_pcp_acessorios")).toBe("CQ do PCP — Acessórios");
    for (const k of CHAVES) {
      expect(CAMPO_LABEL[k], k).toBe(rotuloColuna(k));
      expect(campoLabel(k), k).toBe(rotuloColuna(k));
    }
  });
  it("booleano sai 'Sim'/'Não', nunca 'true'/'false' (o `false` não some)", () => {
    for (const k of CHAVES) {
      expect(valLegivel(k, true, {}), k).toBe("Sim");
      expect(valLegivel(k, false, {}), k).toBe("Não");
    }
  });
  it("na Auditoria da Configuração da Loja: 'CQ do PCP — Acessórios: Sim → Não'", () => {
    const l = lerDadosDe(linhaBruta({ entidade: "Configuração da Loja", tabela: "tenant_config", dados: { cq_pcp_acessorios: { de: true, para: false }, cq_pcp_pp: { de: false, para: true } } }));
    expect(resumo({ tabela: "tenant_config", dados: l })).toEqual(["CQ do PCP — Acessórios: Sim → Não", "CQ do PCP — PP (Produção Própria): Não → Sim"]);
  });
});

/** Os `dados` da linha, lidos pelo leitor de verdade (o formato do site, não o cru do banco). */
function lerDadosDe(raw: Record<string, unknown>): LinhaAuditoria["dados"] {
  return grupoDe([raw]).linhas[0].dados;
}


// ── Histórico do produto (rodada de correção 1): a RPC `historico_modelo` NÃO manda `tabela` nem `descricao`, só `entidade`, `acao` (sempre 'editar' no CQ) e `dados`. A frase da ação sai do que mudou. ──
describe("historico_cq_pcp_acao: a frase da ação pela entidade + dados", () => {
  const dadosDe = (l: Record<string, unknown>) => l.dados;
  it("status.para = confirmado → 'Confirmou CQ do PCP' (com ou sem as medidas, 1ª vez ou não)", () => {
    expect(rotuloDaAcaoCqPcpPorDados("CQ do PCP", dadosDe(L_CONFIRMOU))).toBe("Confirmou CQ do PCP");
    expect(rotuloDaAcaoCqPcpPorDados("CQ do PCP", dadosDe(L_CONFIRMOU_PRIMEIRA_VEZ))).toBe("Confirmou CQ do PCP");
    expect(rotuloDaAcaoCqPcpPorDados("CQ do PCP", { status: { de: "pendente", para: "confirmado" } })).toBe("Confirmou CQ do PCP");
  });
  it("status.para = pendente → 'Reabriu CQ do PCP'", () => {
    expect(rotuloDaAcaoCqPcpPorDados("CQ do PCP", dadosDe(L_REABRIU))).toBe("Reabriu CQ do PCP");
  });
  it("motivo = expedicao_desfeita → 'Reabriu CQ do PCP (Expedição desfeita)' (o motivo vale mais que o status)", () => {
    expect(rotuloDaAcaoCqPcpPorDados("CQ do PCP", dadosDe(L_REABRIU_EXPEDICAO))).toBe("Reabriu CQ do PCP (Expedição desfeita)");
    // motivo que o site não conhece + status pendente = reabriu comum, nunca a frase da Expedição
    expect(rotuloDaAcaoCqPcpPorDados("CQ do PCP", { status: { de: "confirmado", para: "pendente" }, motivo: { de: null, para: "outro_motivo" } })).toBe("Reabriu CQ do PCP");
  });
  it("só `linhas` (sem status) → 'Salvou CQ do PCP'", () => {
    expect(rotuloDaAcaoCqPcpPorDados("CQ do PCP", dadosDe(L_SALVOU))).toBe("Salvou CQ do PCP");
  });
  it("tudo o que não é uma das 4 ações do CQ dá `null` (vale o rótulo de sempre): outra entidade, tabela crua, dados vazios ou fora do desenho, status que não se lê", () => {
    const confirmou = { status: { de: "pendente", para: "confirmado" } };
    expect(rotuloDaAcaoCqPcpPorDados("Tecidos", confirmou)).toBeNull(); // o mesmo `status` em outra entidade não vira frase do CQ
    expect(rotuloDaAcaoCqPcpPorDados("Parcela", confirmou)).toBeNull();
    expect(rotuloDaAcaoCqPcpPorDados("producao_cq_pcp", confirmou)).toBeNull(); // linha do gatilho (exclusão), não é uma das ações
    expect(rotuloDaAcaoCqPcpPorDados("cq do pcp", confirmou)).toBeNull();
    expect(rotuloDaAcaoCqPcpPorDados(null, confirmou)).toBeNull();
    expect(rotuloDaAcaoCqPcpPorDados(undefined, confirmou)).toBeNull();
    for (const d of [null, undefined, {}, [], "Confirmou", 7, { rev: { de: 1, para: 2 } }]) expect(rotuloDaAcaoCqPcpPorDados("CQ do PCP", d), String(JSON.stringify(d))).toBeNull();
    // status presente mas ilegível ou desconhecido: não se afirma nada (nunca "Salvou" para o que pode ter sido um Confirmar)
    expect(rotuloDaAcaoCqPcpPorDados("CQ do PCP", { status: { de: null, para: null, oculto: true }, linhas: { de: null, para: [] } })).toBeNull();
    expect(rotuloDaAcaoCqPcpPorDados("CQ do PCP", { status: { de: "pendente", para: "outro" } })).toBeNull();
  });
});

describe("historico_cq_pcp_pares: os campos de um evento do CQ no Histórico, legíveis (as mesmas frases da Auditoria)", () => {
  const campos = (l: Record<string, unknown>) => Object.entries(l.dados as Record<string, unknown>) as [string, unknown][];
  const texto = (l: Record<string, unknown>) => paresDoCqPcpNoHistorico(campos(l), ctx).map((p) => `${p.rotulo}: ${p.de ?? "·"} → ${p.para}`);
  it("Confirmou: o estado primeiro, depois as medidas que mudaram por linha e tamanho", () => {
    expect(texto(L_CONFIRMOU)).toEqual(["Status: Pendente → Confirmado", "BUSTO 38/P: 92 → 92,5 cm"]);
  });
  it("Reabriu e Reabriu por Expedição desfeita: estado e motivo em texto (o código `expedicao_desfeita` nunca aparece)", () => {
    expect(texto(L_REABRIU)).toEqual(["Status: Confirmado → Pendente"]);
    expect(texto(L_REABRIU_EXPEDICAO)).toEqual(["Status: Confirmado → Pendente", "Motivo: — → Expedição desfeita"]);
  });
  it("Salvou (1º rascunho): só as medidas, sem linha de status", () => {
    expect(texto(L_SALVOU)).toEqual(["BUSTO 38/P: — → 92,5 cm"]);
  });
  it("campo escondido pelo banco vira o aviso (nunca '—'); `modelo_id` e os ids da ficha não aparecem", () => {
    const pares = paresDoCqPcpNoHistorico([["linhas", { de: null, para: null, oculto: true }], ["modelo_id", { de: "x", para: null }], ["confirmado_por", { de: "u1", para: null }]], ctx);
    expect(pares.map((p) => [p.rotulo, p.oculto])).toEqual([["Linhas", true]]);
  });
  it("valor que o site não conhece cai no texto de sempre (nunca lança, nunca some)", () => {
    expect(paresDoCqPcpNoHistorico([["status", { de: "pendente", para: "outro" }]], ctx).map((p) => p.rotulo)).toEqual(["Status"]);
    expect(paresDoCqPcpNoHistorico([["linhas", { de: 7, para: "lixo" }]], ctx)[0].rotulo).toBe("Linhas");
  });
});

describe("historico_cq_pcp_secao: a seção do evento no Histórico", () => {
  it("a entidade 'CQ do PCP' é a seção 'CQ do PCP' (e a tabela crua do gatilho ganha o mesmo nome)", () => {
    expect(secaoDoEvento({ tipo: "audit", entidade: "CQ do PCP", dados: {} })).toBe("CQ do PCP");
    expect(secaoDoEvento({ tipo: "audit", entidade: "producao_cq_pcp", dados: {} })).toBe("CQ do PCP");
  });
  it("controle: as outras seções não mudam (Mural, outra entidade, etapa)", () => {
    expect(secaoDoEvento({ tipo: "audit", entidade: "Tecidos", dados: {} })).toBe("Tecidos");
    expect(secaoDoEvento({ tipo: "audit", entidade: "Mural", dados: { pedido_id: { de: null, para: "x" } } })).toBe("Pedido de troca de lançamento");
    expect(secaoDoEvento({ tipo: "etapa", entidade: "Etapa", dados: null })).toBe("Etapa");
  });
});
