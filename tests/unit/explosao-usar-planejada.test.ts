// @vitest-environment happy-dom
// loss-geral T15 (decisões E2/E3) — Explosão: "Usar planejada" nos aviamentos e nos insumos + o aviso de "o que falta conferir".
// Aqui: as funções PURAS (arredondar a planejada, quem a ação preenche, nomes das linhas vazias, textos) e as 2 SEÇÕES isoladas (botões,
// destaque âmbar). A tela inteira (Salvar, diálogo do Enviar, erro do servidor) está em `_fix_hidratacao/explosao-usar-planejada-tela.test.ts`.
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement } from "react";
import { fmtNum } from "@/lib/format";
import {
  listaFaltam,
  nomesSemConferencia,
  planejadaParaUsar,
  planejadasParaPreencher,
  rotuloLinhaAviamento,
  rotuloLinhaInsumo,
  textoFaltamConferir,
  valorDoGrupo,
} from "@/lib/explosao-conferencia";
import type { AviGrupo, AviVarLinha } from "@/lib/explosao-aviamentos";
import { chaveVarianteAviamento } from "@/lib/explosao-aviamentos";
import { ExplosaoAviamentosSection } from "@/components/producao/explosao/ExplosaoAviamentosSection";
import { ExplosaoInsumosSection, type InsumoLinha } from "@/components/producao/explosao/ExplosaoInsumosSection";
import { readFileSync } from "node:fs";
import { AREAS_POR_TABELA } from "../fixtures/audit-campos-sensiveis";
import { OPCOES_AREA } from "@/lib/auditoria/areas";
import { montar, clicar } from "./_fix_hidratacao/dom-helpers";

describe("planejadaParaUsar — a necessária (com perda) arredondada em 2 casas", () => {
  it("os casos do pedido", () => {
    expect(planejadaParaUsar(172.536)).toBe(172.54);
    expect(planejadaParaUsar(48.048)).toBe(48.05);
    expect(planejadaParaUsar(0)).toBe(0);
    expect(planejadaParaUsar(null)).toBeNull(); // BOM ainda carregando: a ação não roda
    expect(planejadaParaUsar(undefined)).toBeNull();
  });
  it("o número que entra no campo é o que a tela já mostra na coluna 'Qtd necessária' (inclusive em empate de meio centavo)", () => {
    for (const x of [172.536, 48.048, 1.005, 2.675, 0.125, 10, 3.14159, 1234.565, 0.004, 0.005, 105, 99.995]) {
      const p = planejadaParaUsar(x)!;
      expect(fmtNum(p), `x=${x}`).toBe(fmtNum(x));
      // e o servidor (numeric(10,2), meio para cima) grava exatamente o que a tela mandou
      expect(Number(`${Math.round(Number(`${p}e2`))}e-2`)).toBe(p);
    }
  });
  it("NaN, infinito e negativo nunca viram número calado", () => {
    expect(planejadaParaUsar(Number.NaN)).toBeNull();
    expect(planejadaParaUsar(Number.POSITIVE_INFINITY)).toBeNull();
    expect(planejadaParaUsar(-3)).toBe(0); // o campo nunca guarda negativo
  });
  it("número minúsculo (notação exponencial) não quebra", () => {
    expect(planejadaParaUsar(1e-9)).toBe(0);
  });
});

describe("valorDoGrupo — a soma do par repetido não deixa ruído de ponto flutuante (T5 M1)", () => {
  it("0,10 + 0,20 = 0,30 (e não 0,30000000000000004)", () => {
    expect(valorDoGrupo([0.1, 0.2])).toBe(0.3);
    expect(valorDoGrupo(["0.10", "0.20"])).toBe(0.3);
  });
  it("vazio continua vazio e o 0 continua 0", () => {
    expect(valorDoGrupo([null, null])).toBeNull();
    expect(valorDoGrupo([0, null])).toBe(0);
    expect(valorDoGrupo([164.32])).toBe(164.32);
  });
});

describe("planejadasParaPreencher — o que cada ação escreve", () => {
  const itens = [
    { chave: "a", necessaria: 172.536 },
    { chave: "b", necessaria: 0 },
    { chave: "c", necessaria: null }, // BOM carregando
    { chave: "d", necessaria: 10, conferivel: false }, // grupo sem linha no CAD: não há onde gravar
    { chave: "e", necessaria: 7.5, conferivel: true },
  ];
  it("'em tudo': só as linhas conferíveis com necessária conhecida; a necessária 0 entra como 0 (conferido)", () => {
    expect(planejadasParaPreencher(itens)).toEqual({ a: 172.54, b: 0, e: 7.5 });
  });
  it("'por linha': a mesma função com só a linha clicada — só ela muda", () => {
    expect(planejadasParaPreencher([itens[0]])).toEqual({ a: 172.54 });
    expect(planejadasParaPreencher([itens[2]])).toEqual({}); // necessária null: nada roda
    expect(planejadasParaPreencher([itens[3]])).toEqual({}); // não conferível: nada roda
  });
  it("sobrescreve o que já estava (como o tecido): quem usa faz {...antes, ...isto}", () => {
    const antes: Record<string, number | null> = { a: 5, e: null, z: 9 };
    expect({ ...antes, ...planejadasParaPreencher(itens) }).toEqual({ a: 172.54, b: 0, e: 7.5, z: 9 });
  });
});

describe("nomesSemConferencia — quais linhas faltam, na ordem da tela (aviamentos e depois insumos)", () => {
  const avi = [
    {
      aviamento_nome: "ELÁSTICO 2CM",
      linhas: [
        { variante_aviamento_id: "v1", label: "Preto", aSeparar: null as number | null, semLinhaCad: false },
        { variante_aviamento_id: "v2", label: "Branco", aSeparar: 3, semLinhaCad: false },
      ],
    },
    {
      aviamento_nome: "BOTÃO",
      linhas: [
        { variante_aviamento_id: null, label: "Sem variante", aSeparar: null, semLinhaCad: false },
        { variante_aviamento_id: "v9", label: "Dourado", aSeparar: null, semLinhaCad: true }, // sem linha no CAD: não conta
        { variante_aviamento_id: "v8", label: "Prata", aSeparar: 0, semLinhaCad: false }, // 0 é conferido
      ],
    },
  ];
  const ins = [
    { etiqueta_nome: "ETIQUETA X", cor_label: "Branco", aEnviar: null as number | null },
    { etiqueta_nome: "MARCA", cor_label: null, aEnviar: null },
    { etiqueta_nome: "LAVAGEM", cor_label: "Preto", aEnviar: 0 },
    { etiqueta_nome: "TAMANHO", cor_label: null, aEnviar: null, porTamanho: true }, // "por tamanho" preenchido: o servidor deixa passar
  ];
  it("devolve 'nome · variante' / 'nome · cor' (sem o · quando não há variante/cor)", () => {
    expect(nomesSemConferencia(avi, ins)).toEqual(["ELÁSTICO 2CM · Preto", "BOTÃO", "ETIQUETA X · Branco", "MARCA"]);
  });
  it("tudo conferido = lista vazia", () => {
    expect(nomesSemConferencia([{ aviamento_nome: "A", linhas: [{ variante_aviamento_id: null, label: "x", aSeparar: 0, semLinhaCad: false }] }], [{ etiqueta_nome: "E", aEnviar: 0 }])).toEqual([]);
    expect(nomesSemConferencia([], [])).toEqual([]);
  });
  it("os rótulos avulsos (a tela usa os mesmos para resolver o DETAIL do servidor)", () => {
    expect(rotuloLinhaAviamento("ELÁSTICO 2CM", "v1", "Preto")).toBe("ELÁSTICO 2CM · Preto");
    expect(rotuloLinhaAviamento("BOTÃO", null, "Sem variante")).toBe("BOTÃO");
    expect(rotuloLinhaInsumo("ETIQUETA X", "Branco")).toBe("ETIQUETA X · Branco");
    expect(rotuloLinhaInsumo("MARCA", undefined)).toBe("MARCA");
    expect(rotuloLinhaInsumo("MARCA", "")).toBe("MARCA");
  });
});

describe("textoFaltamConferir e listaFaltam — o texto do diálogo do Enviar", () => {
  it("plural calculado (nada de 'linha(s)')", () => {
    expect(textoFaltamConferir(1)).toBe("Falta conferir 1 linha");
    expect(textoFaltamConferir(2)).toBe("Faltam conferir 2 linhas");
    expect(textoFaltamConferir(12)).toBe("Faltam conferir 12 linhas");
  });
  it("até 8 nomes aparecem todos; acima, os 8 primeiros e 'e mais N'", () => {
    const nomes = Array.from({ length: 12 }, (_, i) => `L${i + 1}`);
    expect(listaFaltam(nomes.slice(0, 8))).toEqual({ itens: nomes.slice(0, 8), resto: 0 });
    expect(listaFaltam(nomes.slice(0, 3))).toEqual({ itens: ["L1", "L2", "L3"], resto: 0 });
    expect(listaFaltam(nomes)).toEqual({ itens: nomes.slice(0, 8), resto: 4 });
    expect(listaFaltam(nomes.slice(0, 9))).toEqual({ itens: nomes.slice(0, 8), resto: 1 });
    expect(listaFaltam([])).toEqual({ itens: [], resto: 0 });
  });
});

// ── as 2 seções, isoladas ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
let desmontar: (() => Promise<void>) | null = null;
afterEach(async () => { await desmontar?.(); desmontar = null; document.body.innerHTML = ""; });

const linhaAvi = (p: Partial<AviVarLinha> & { key: string }): AviVarLinha => ({
  variante_aviamento_id: p.key === "__sem__" ? null : p.key, label: p.key === "__sem__" ? "Sem variante" : `Var ${p.key}`, cor: null,
  consumo: 1, consumoComLoss: 1, quantidade: 10, quantidadeBase: 10, aSeparar: null, semLinhaCad: false, ...p,
});
const grupo = (id: string, nome: string, linhas: AviVarLinha[]): AviGrupo => ({
  aviamento_id: id, aviamento_nome: nome, linhas, totalQtd: linhas.reduce((s, l) => s + l.quantidade, 0), totalSeparar: 0,
});
const botoes = (rotulo: string) => Array.from(document.querySelectorAll<HTMLButtonElement>("button")).filter((b) => (b.textContent ?? "").trim() === rotulo);

describe("ExplosaoAviamentosSection — botões 'Usar planejada'", () => {
  const grupos = [
    grupo("av1", "ELÁSTICO", [linhaAvi({ key: "v1", quantidade: 105 }), linhaAvi({ key: "v2", quantidade: 20, aSeparar: 5 })]),
    grupo("av2", "BOTÃO", [linhaAvi({ key: "__sem__", quantidade: 33, semLinhaCad: true })]),
  ];
  const abrir = async (editing: boolean, extra: Record<string, unknown> = {}) => {
    const onLinha = vi.fn();
    const onTudo = vi.fn();
    const m = await montar(createElement(ExplosaoAviamentosSection, {
      grupos, gradeTotalGeral: 100, editing, onSepararChange: () => {}, onUsarPlanejadaLinha: onLinha, onUsarPlanejadaTudo: onTudo, ...extra,
    } as any));
    desmontar = m.desmontar;
    return { onLinha, onTudo };
  };

  it("fora da edição não há botão nenhum", async () => {
    await abrir(false);
    expect(botoes("Usar planejada")).toHaveLength(0);
    expect(botoes("Usar planejada em tudo")).toHaveLength(0);
  });

  it("em edição: 1 botão por linha + 'Usar planejada em tudo' no cabeçalho; a linha chama com a CHAVE do grupo; a sem linha no CAD vem desabilitada", async () => {
    const { onLinha, onTudo } = await abrir(true);
    expect(botoes("Usar planejada em tudo")).toHaveLength(1);
    const porLinha = botoes("Usar planejada");
    expect(porLinha).toHaveLength(3);
    expect(porLinha.map((b) => b.disabled)).toEqual([false, false, true]);
    await clicar(porLinha[1]);
    expect(onLinha).toHaveBeenCalledTimes(1);
    expect(onLinha).toHaveBeenCalledWith(chaveVarianteAviamento("av1", "v2"));
    await clicar(porLinha[2]); // desabilitado: não chama
    expect(onLinha).toHaveBeenCalledTimes(1);
    await clicar(botoes("Usar planejada em tudo")[0]);
    expect(onTudo).toHaveBeenCalledTimes(1);
  });

  it("necessária desconhecida (null): o botão da linha fica desabilitado e não chama", async () => {
    const g = [grupo("av1", "ELÁSTICO", [linhaAvi({ key: "v1", quantidade: null as any })])];
    const onLinha = vi.fn();
    const m = await montar(createElement(ExplosaoAviamentosSection, { grupos: g, gradeTotalGeral: 1, editing: true, onSepararChange: () => {}, onUsarPlanejadaLinha: onLinha, onUsarPlanejadaTudo: () => {} } as any));
    desmontar = m.desmontar;
    const b = botoes("Usar planejada")[0];
    expect(b.disabled).toBe(true);
    await clicar(b);
    expect(onLinha).not.toHaveBeenCalled();
  });

  it("destaque: depois da 1ª tentativa de envio a linha VAZIA ganha aria-invalid e o âmbar; a conferida (inclusive 0) e a sem linha no CAD, não", async () => {
    const g = [grupo("av1", "ELÁSTICO", [linhaAvi({ key: "v1" }), linhaAvi({ key: "v2", aSeparar: 0 }), linhaAvi({ key: "v3", aSeparar: 4 }), linhaAvi({ key: "v4", semLinhaCad: true })])];
    const m = await montar(createElement(ExplosaoAviamentosSection, { grupos: g, gradeTotalGeral: 1, editing: true, destacarVazias: true, onSepararChange: () => {}, onUsarPlanejadaLinha: () => {}, onUsarPlanejadaTudo: () => {} } as any));
    desmontar = m.desmontar;
    const campos = Array.from(document.querySelectorAll<HTMLInputElement>('td[data-label="A separar/enviar"] input'));
    expect(campos).toHaveLength(4);
    expect(campos.map((c) => c.getAttribute("aria-invalid"))).toEqual(["true", null, null, null]);
    expect(campos[0].className).toContain("border-warning");
    expect(campos[1].className).not.toContain("border-warning");
  });

  it("sem a 1ª tentativa de envio, nada fica destacado", async () => {
    await abrir(true);
    expect(document.querySelectorAll('[aria-invalid="true"]')).toHaveLength(0);
  });
});

const linhaIns = (p: Partial<InsumoLinha> & { id: string }): InsumoLinha => ({
  etiqueta_nome: `Etq ${p.id}`, cor: null, cor_label: null, consumo: 1, quantidade: 50, tamanhoVinculado: null, foraDaGrade: false, aEnviar: null, ...p,
});

describe("ExplosaoInsumosSection — botões 'Usar planejada'", () => {
  it("em edição: por linha (chama com o id) e em tudo; necessária null desabilita só aquela linha", async () => {
    const onLinha = vi.fn();
    const onTudo = vi.fn();
    const linhas = [linhaIns({ id: "e1" }), linhaIns({ id: "e2", quantidade: null }), linhaIns({ id: "e3", aEnviar: 0, quantidade: 0 })];
    const m = await montar(createElement(ExplosaoInsumosSection, { linhas, gradeTotalGeral: 10, editing: true, onEnviarChange: () => {}, onUsarPlanejadaLinha: onLinha, onUsarPlanejadaTudo: onTudo } as any));
    desmontar = m.desmontar;
    const porLinha = botoes("Usar planejada");
    expect(porLinha.map((b) => b.disabled)).toEqual([false, true, false]);
    await clicar(porLinha[0]);
    await clicar(porLinha[1]);
    expect(onLinha.mock.calls).toEqual([["e1"]]);
    await clicar(botoes("Usar planejada em tudo")[0]);
    expect(onTudo).toHaveBeenCalledTimes(1);
  });

  it("fora da edição não há botão; e o destaque âmbar só vem com `destacarVazias`", async () => {
    const linhas = [linhaIns({ id: "e1" }), linhaIns({ id: "e2", aEnviar: 3 })];
    const m = await montar(createElement(ExplosaoInsumosSection, { linhas, gradeTotalGeral: 10, editing: false, destacarVazias: true, onEnviarChange: () => {}, onUsarPlanejadaLinha: () => {}, onUsarPlanejadaTudo: () => {} } as any));
    desmontar = m.desmontar;
    expect(botoes("Usar planejada")).toHaveLength(0);
    expect(botoes("Usar planejada em tudo")).toHaveLength(0);
    expect(document.querySelectorAll('[aria-invalid="true"]')).toHaveLength(0); // leitura: não há campo
  });

  it("em edição com `destacarVazias`: só a linha VAZIA conferível (o insumo com 'por tamanho' preenchido não é cobrado)", async () => {
    const linhas = [linhaIns({ id: "e1" }), linhaIns({ id: "e2", aEnviar: 3 }), linhaIns({ id: "e3", aEnviar: 0 }), linhaIns({ id: "e4", porTamanho: true })];
    const m = await montar(createElement(ExplosaoInsumosSection, { linhas, gradeTotalGeral: 10, editing: true, destacarVazias: true, onEnviarChange: () => {}, onUsarPlanejadaLinha: () => {}, onUsarPlanejadaTudo: () => {} } as any));
    desmontar = m.desmontar;
    const campos = Array.from(document.querySelectorAll<HTMLInputElement>("input[data-colab-path]"));
    expect(campos.map((c) => c.getAttribute("aria-invalid"))).toEqual(["true", null, null, null]);
  });
});

describe("Auditoria — a Explosão é achável pelo filtro de Área (o nome que o banco grava na entidade)", () => {
  // Task 8: a lista `ENTIDADES` (texto) saiu da tela nova; o filtro é por Área (pela tabela). 'Explosão' (entidade) grava na tabela `cad` → área `explosao`, rotulada "Explosão".
  it("a área 'Explosão' existe no filtro e a tabela `cad` cai nela; as migrations 420000/430000 gravam `_audit_evento_secao(..., 'Explosão', 'cad', ...)`", () => {
    expect(OPCOES_AREA).toContainEqual({ value: "explosao", label: "Explosão" });
    expect(AREAS_POR_TABELA.cad).toBe("explosao");
    expect(AREAS_POR_TABELA.cad_tecidos).toBe("explosao");
    for (const mig of ["20261231420000_explosao_conferencia.sql", "20261231430000_explosao_gravadores.sql"]) {
      const sql = readFileSync(process.cwd() + "/supabase/migrations/" + mig, "utf8");
      expect(sql, mig).toContain("_audit_evento_secao(");
      expect(sql, mig).toContain("'Explosão', 'cad'");
    }
  });
});
