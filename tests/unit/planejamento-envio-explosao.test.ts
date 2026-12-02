import { describe, it, expect } from "vitest";
import { makeEmptyBlocks } from "@/components/desenvolvimento/modelo-detail/types";
import { emptyDraft, type Draft } from "@/components/planejamento/modelo-shared";
import type { Derivacao, KanbanAutoConfig } from "@/lib/kanban-auto";
import { gateEnvioExplosao, pendenciasEnvioExplosao } from "@/components/planejamento/planejamento-detail/ficha/envio-explosao";

// F3.3 — "Enviar à Explosão" no Sheet unificado: gate por etapa com a posição DERIVADA quando a chave está ligada
// (decisão travada 10; SQL `_explosao_envio_gate(_kanban_status_gate(...))`, F1 20260930140000:842) e a lista
// "Para enviar, falta" (Dev ModeloDetailPanel.tsx:1576-1595) com as seções do Sheet do Planejamento.
const board = [
  { key: "desenho_tecnico", label: "Desenho Técnico" }, { key: "em_modelagem", label: "Em Modelagem" },
  { key: "em_ajuste", label: "Em Ajuste" }, { key: "aprovado", label: "Aprovado" },
];
const cfg = (ligado: boolean): KanbanAutoConfig => ({
  kanban_automatico: ligado, status_kanban: board, kanban_requisitos: {}, kanban_requisitos_excecoes: {},
  revenda_kanban_colunas: [], revenda_kanban_requisitos: {},
});
const deriv = (alvo: string | null, derivavel = true): Derivacao => ({
  derivavel, entrada: "desenho_tecnico", alvo, resultado: "em_ajuste", fixado: true, primeiraFalha: null, faltando: [],
});

describe("gateEnvioExplosao", () => {
  it("chave desligada: status gravado antes da etapa exigida (padrão Aprovado) ⇒ bloqueia e diz a etapa", () => {
    expect(gateEnvioExplosao({ cfg: cfg(false), explosaoEnvioStatus: null, statusCru: "em_ajuste", derivacao: null, condProntas: true }))
      .toEqual({ ok: false, carregando: false, reqLabel: "Aprovado", reprovado: false, motivo: 'Disponível a partir da etapa "Aprovado".' });
  });
  it("chave desligada: na etapa ⇒ libera", () => {
    expect(gateEnvioExplosao({ cfg: cfg(false), explosaoEnvioStatus: null, statusCru: "aprovado", derivacao: null, condProntas: true }).ok).toBe(true);
  });
  it("chave LIGADA: card fixado em coluna manual antes da etapa, mas DERIVADO em Aprovado ⇒ libera (decisão 10)", () => {
    expect(gateEnvioExplosao({ cfg: cfg(true), explosaoEnvioStatus: null, statusCru: "em_ajuste", derivacao: deriv("aprovado"), condProntas: true }).ok).toBe(true);
  });
  it("chave LIGADA: gravado em Aprovado mas DERIVADO antes ⇒ bloqueia", () => {
    expect(gateEnvioExplosao({ cfg: cfg(true), explosaoEnvioStatus: null, statusCru: "aprovado", derivacao: deriv("em_modelagem"), condProntas: true }).ok).toBe(false);
  });
  it("chave LIGADA e condições ainda não carregadas ⇒ 'carregando' (não libera no escuro)", () => {
    expect(gateEnvioExplosao({ cfg: cfg(true), explosaoEnvioStatus: null, statusCru: "aprovado", derivacao: null, condProntas: false }))
      .toEqual({ ok: false, carregando: true, reqLabel: "", reprovado: false, motivo: "" });
  });
  it("antes da Ordem de Criação (sem status) ⇒ bloqueia", () => {
    expect(gateEnvioExplosao({ cfg: cfg(false), explosaoEnvioStatus: null, statusCru: null, derivacao: null, condProntas: true }).ok).toBe(false);
  });
  // Leves L3 (R14 msg reprovado, P-190 A): com a chave LIGADA, Reprovado não tem posição — o motivo é o reprovado (≡ SQL
  // `reprovado_explosao:` do _enviar_modelo_para_cad_core), mesmo com a posição DERIVADA já depois da etapa.
  it("chave LIGADA + card em Reprovado (derivado em Aprovado) ⇒ bloqueia com 'Card reprovado não vai à Explosão.'", () => {
    const boardR = [...board, { key: "reprovado", label: "Reprovado" }];
    const g = gateEnvioExplosao({ cfg: { ...cfg(true), status_kanban: boardR }, explosaoEnvioStatus: null, statusCru: "Reprovado ",
      derivacao: deriv("aprovado"), condProntas: true });
    expect(g).toEqual({ ok: false, carregando: false, reqLabel: "Aprovado", reprovado: true, motivo: "Card reprovado não vai à Explosão." });
  });
  it("chave DESLIGADA + Reprovado depois de Aprovado no board ⇒ também recusa pelo reprovado (L3 fix 2: qualquer chave)", () => {
    const boardR = [...board, { key: "reprovado", label: "Reprovado" }];
    const g = gateEnvioExplosao({ cfg: { ...cfg(false), status_kanban: boardR }, explosaoEnvioStatus: null, statusCru: "reprovado",
      derivacao: null, condProntas: true });
    expect([g.ok, g.reprovado, g.motivo]).toEqual([false, true, "Card reprovado não vai à Explosão."]);
  });
  it("etapa configurada pela loja (explosao_envio_status) vale", () => {
    expect(gateEnvioExplosao({ cfg: cfg(false), explosaoEnvioStatus: "em_modelagem", statusCru: "em_ajuste", derivacao: null, condProntas: true }).ok).toBe(true);
  });
});

describe("pendenciasEnvioExplosao", () => {
  const completo = (): Draft => ({
    ...emptyDraft(), ref: "VEMD0142", nome: "Vestido", estilista_id: "e", categoria_principal_id: "c",
    data_desenho_tecnico: "2026-09-01",
    colaboradores: [{ id: "l1", tipo: "piloteiro", colaborador_id: "p1", data: "2026-09-02", ordem: 0 }],
  });
  const blocosOk = () => makeEmptyBlocks().map((b) => (b.tipo === "tecido" && b.numero === 1 ? { ...b, artigo_id: "a", variantes: ["v1", ...Array(9).fill(null)] } : b));
  const gradesOk = [{ variante_numero: 1, grades: { P: 1 }, grade_total: 1 }];
  it("tudo preenchido ⇒ nada falta", () => {
    expect(pendenciasEnvioExplosao({ draft: completo(), blocks: blocosOk(), grades: gradesOk, rotuloRef: "REF" })).toEqual([]);
  });
  it("cada pendência aponta a seção onde se resolve", () => {
    const d: Draft = {
      ...completo(), ref: "", nome: "",
      colaboradores: [
        { id: "l1", tipo: "piloteiro", colaborador_id: "p1", data: null, ordem: 0 },
        { id: "l2", tipo: "modelista", colaborador_id: "m1", data: null, ordem: 1 }, // modelista não tem data: nunca pendência
        { id: "l3", tipo: "piloteiro", colaborador_id: "p2", data: null, ordem: 2 },
      ],
    };
    const out = pendenciasEnvioExplosao({ draft: d, blocks: makeEmptyBlocks(), grades: [], rotuloRef: "REF" });
    expect(out).toEqual([
      { label: "REF", secao: "codigos" },
      { label: "Nome", secao: "info" },
      { label: "ao menos 1 tecido com variante", secao: "tecidos" },
      { label: "grade preenchida", secao: "grade" },
      { label: "Data Piloteiro 1", secao: "desenvolvimento" },
      { label: "Data Piloteiro 2", secao: "desenvolvimento" }, // numeração DENSA por tipo (o modelista no meio não conta)
    ]);
  });
  it("equipe dinâmica: sem nenhum piloteiro ⇒ 'ao menos 1 piloteiro com data' (a Data do Piloto 1 sempre foi exigida); só modelista não basta", () => {
    const d: Draft = { ...completo(), colaboradores: [{ id: "m", tipo: "modelista", colaborador_id: "m1", data: null, ordem: 0 }] };
    expect(pendenciasEnvioExplosao({ draft: d, blocks: blocosOk(), grades: gradesOk, rotuloRef: "REF" }))
      .toEqual([{ label: "ao menos 1 piloteiro com data", secao: "desenvolvimento" }]);
    expect(pendenciasEnvioExplosao({ draft: { ...completo(), colaboradores: [] }, blocks: blocosOk(), grades: gradesOk, rotuloRef: "REF" }).map((p) => p.label))
      .toEqual(["ao menos 1 piloteiro com data"]);
  });
  it("2 piloteiros: a falta é só da linha SEM data; piloteiro sem pessoa também precisa da data", () => {
    const d: Draft = {
      ...completo(),
      colaboradores: [
        { id: "a", tipo: "piloteiro", colaborador_id: "p1", data: "2026-09-02", ordem: 0 },
        { id: "b", tipo: "piloteiro", colaborador_id: null, data: null, ordem: 1 },
      ],
    };
    expect(pendenciasEnvioExplosao({ draft: d, blocks: blocosOk(), grades: gradesOk, rotuloRef: "REF" }))
      .toEqual([{ label: "Data Piloteiro 2", secao: "desenvolvimento" }]);
  });
  it("tecido selecionado sem variante ⇒ '1 variante em cada tecido/forro/entretela selecionado'", () => {
    const b = blocosOk().map((x) => (x.tipo === "forro" && x.numero === 1 ? { ...x, artigo_id: "f" } : x));
    expect(pendenciasEnvioExplosao({ draft: completo(), blocks: b, grades: gradesOk, rotuloRef: "REF" }))
      .toEqual([{ label: "1 variante em cada tecido/forro/entretela selecionado", secao: "tecidos" }]);
  });
});

describe("pendenciasEnvioExplosao — F3.4 comprado (Dev ModeloDetailPanel.tsx:1577-1595, `campoVisivel`)", () => {
  const minimos = (): Draft => ({ ...emptyDraft(), ref: "ONV0000001", nome: "Vestido", estilista_id: "e", categoria_principal_id: "c" });
  const soVisivel = (vis: string[]) => (k: string) => vis.includes(k);
  it("default do comprado (Tecidos e datas ocultos, Grade visível): só a grade cor × tamanho", () => {
    expect(pendenciasEnvioExplosao({
      draft: minimos(), blocks: makeEmptyBlocks(), grades: [], rotuloRef: "REF",
      campoVisivel: soVisivel(["s3", "s3e", "s4", "s5", "s6"]), secaoGrade: "grade_revenda",
    })).toEqual([{ label: "grade preenchida", secao: "grade_revenda" }]);
  });
  it("com a grade preenchida: nada falta", () => {
    expect(pendenciasEnvioExplosao({
      draft: minimos(), blocks: makeEmptyBlocks(), grades: [{ variante_numero: 1, grades: { "38|P": 1 }, grade_total: 1 }],
      rotuloRef: "REF", campoVisivel: soVisivel(["s4"]), secaoGrade: "grade_revenda",
    })).toEqual([]);
  });
  it("os mínimos (REF, Nome, Estilista, Categoria) valem sempre, mesmo com tudo oculto", () => {
    expect(pendenciasEnvioExplosao({
      draft: { ...minimos(), ref: "", estilista_id: null }, blocks: makeEmptyBlocks(), grades: [], rotuloRef: "REF", campoVisivel: () => false,
    })).toEqual([{ label: "REF", secao: "codigos" }, { label: "Estilista", secao: "info" }]);
  });
  it("sem `campoVisivel`: o fluxo interno de sempre (F3.3)", () => {
    expect(pendenciasEnvioExplosao({ draft: minimos(), blocks: makeEmptyBlocks(), grades: [], rotuloRef: "REF" }).map((p) => p.label))
      .toEqual(["ao menos 1 tecido com variante", "grade preenchida", "Data Desenho Técnico", "ao menos 1 piloteiro com data"]);
  });

  // Fix round T7 (Important, RULING) — módulo da família (Produto Acabado/Produto Importado) desligado: a grade nunca
  // carrega, "grade preenchida" ficaria permanente e o link apontaria pra uma seção que não existe no Sheet.
  describe("gradeIndisponivel — módulo da origem desligado", () => {
    it("troca o texto da pendência de grade e OMITE `secao` (sem link)", () => {
      const out = pendenciasEnvioExplosao({
        draft: minimos(), blocks: makeEmptyBlocks(), grades: [], rotuloRef: "REF",
        campoVisivel: soVisivel(["s4"]), secaoGrade: "grade_revenda",
        gradeIndisponivel: "Grade cor × tamanho indisponível — o módulo Produto Acabado está desligado nesta loja; peça ao administrador.",
      });
      expect(out).toEqual([{ label: "Grade cor × tamanho indisponível — o módulo Produto Acabado está desligado nesta loja; peça ao administrador." }]);
      expect(out[0].secao).toBeUndefined();
    });
    it("tem PRECEDÊNCIA sobre a checagem normal de Σgrade_total, mesmo com grade preenchida (o módulo nunca deixaria isso acontecer, mas a regra é: se veio, prevalece)", () => {
      const out = pendenciasEnvioExplosao({
        draft: minimos(), blocks: makeEmptyBlocks(), grades: [{ variante_numero: 1, grades: { "38|P": 1 }, grade_total: 1 }],
        rotuloRef: "REF", campoVisivel: soVisivel(["s4"]), secaoGrade: "grade_revenda", gradeIndisponivel: "Indisponível.",
      });
      expect(out).toEqual([{ label: "Indisponível." }]);
    });
    it("sem 's4' visível: a pendência nem aparece (a seção da grade está fora do Fluxo de Revenda desta loja)", () => {
      const out = pendenciasEnvioExplosao({
        draft: minimos(), blocks: makeEmptyBlocks(), grades: [], rotuloRef: "REF",
        campoVisivel: soVisivel([]), secaoGrade: "grade_revenda", gradeIndisponivel: "Indisponível.",
      });
      expect(out).toEqual([]);
    });
    it("`gradeIndisponivel` ausente: comportamento de antes (checagem normal com link)", () => {
      const out = pendenciasEnvioExplosao({
        draft: minimos(), blocks: makeEmptyBlocks(), grades: [], rotuloRef: "REF",
        campoVisivel: soVisivel(["s4"]), secaoGrade: "grade_revenda",
      });
      expect(out).toEqual([{ label: "grade preenchida", secao: "grade_revenda" }]);
    });
  });

  // F6 Fluxo 2 — a loja configura condições extras (explosao_requisitos); elas SOMAM à lista fixa.
  // `campoVisivel: () => false` esconde tecido/grade/datas para ISOLAR as condições configuradas.
  describe("requisitos configurados (F6 Fluxo 2)", () => {
    const base = () => ({ draft: minimos(), blocks: makeEmptyBlocks(), grades: [], rotuloRef: "REF", campoVisivel: (() => false) as (k: string) => boolean });

    it("sem requisitos configurados: lista inalterada (opt-in) — draft mínimo completo = nada falta", () => {
      expect(pendenciasEnvioExplosao({ ...base() })).toEqual([]);
    });

    it("cond configurada NÃO satisfeita aparece na lista (label da Condicao, SEM secao)", () => {
      const out = pendenciasEnvioExplosao({ ...base(), explosaoRequisitos: ["peca_teste_aprovada"], satisfeitas: { peca_teste_aprovada: false } });
      const pt = out.find((p) => p.label === "Peça teste aprovada");
      expect(pt).toBeDefined();
      expect(pt?.secao).toBeUndefined();
    });

    it("cond configurada SATISFEITA não aparece", () => {
      const out = pendenciasEnvioExplosao({ ...base(), explosaoRequisitos: ["peca_teste_aprovada"], satisfeitas: { peca_teste_aprovada: true } });
      expect(out.some((p) => p.label === "Peça teste aprovada")).toBe(false);
    });

    it("várias configuradas: só as faltantes entram", () => {
      const out = pendenciasEnvioExplosao({
        ...base(),
        explosaoRequisitos: ["peca_teste_aprovada", "grade_preenchida", "categoria_definida"],
        satisfeitas: { peca_teste_aprovada: true, grade_preenchida: false, categoria_definida: false },
      });
      // peça teste (satisfeita) NÃO entra; grade e categoria (faltando) entram → 2 pendências
      expect(out.some((p) => p.label === "Peça teste aprovada")).toBe(false);
      expect(out.length).toBe(2);
    });

    it("key desconhecida é ignorada (não quebra, some da tradução)", () => {
      const out = pendenciasEnvioExplosao({ ...base(), explosaoRequisitos: ["key_que_nao_existe"], satisfeitas: {} });
      expect(out).toEqual([]);
    });
  });
});
