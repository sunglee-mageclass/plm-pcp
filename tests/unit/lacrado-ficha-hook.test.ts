// @vitest-environment happy-dom
// Lacrado — I1 (19/dez), nível do HOOK `useFichaBom` (mesmo harness de `usefichabom-tamanho-em.test.ts`, `habilitada: false`, sem Supabase):
//  (1) os dois `onConfirm` da ficha ("Trocar o Tecido 1 vai apagar a grade" e "Remover variante com grade") conferem o lacre NO MOMENTO em que rodam —
//      o pedido abre com o produto aberto, o lacre chega com o diálogo na tela, "Continuar" não mexe na grade;
//  (2) `desfazerPeloLacre(servidor)`: devolve SÓ a grade/cores travadas ao servidor, fecha o pedido pendente, limpa a marca "grade mexida"
//      e deixa o consumo digitado como está.
import { describe, it, expect, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useFichaBom } from "@/components/planejamento/planejamento-detail/ficha/useFichaBom";
import type { FichaDados } from "@/components/planejamento/planejamento-detail/ficha/useFichaDados";
import type { EstadoBom } from "@/components/planejamento/planejamento-detail/ficha/ficha-calc";
import type { GradeRow } from "@/components/desenvolvimento/modelo-detail/types";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const TAMANHOS = ["PP", "P", "M"];
const dadosMinimos = (): FichaDados => ({
  artigos: [], artigoMap: {}, artigosForro: [], artigosEntretela: [], aviamentos: [], aviamentoMap: {}, etiquetaOpts: [], etiquetaMap: {},
  tamanhos: TAMANHOS, tenantCfg: null, revendaCfg: {} as any, tecidosData: undefined, ocLinksData: undefined, frozenPrecos: {},
  aviamentosData: undefined, etiquetasData: undefined, etiquetasDataRef: { current: undefined } as any, gradesData: undefined, bomFetching: false,
  condicoes: {}, cadExiste: false, cadFetched: false, cadErro: false, cadData: undefined, condicoesProntas: false, catalogosProntos: false,
} as unknown as FichaDados);

function montar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const estado = { atual: null as ReturnType<typeof useFichaBom> | null, lacrado: false };
  function Harness({ lacrado }: { lacrado: boolean }) {
    estado.atual = useFichaBom({ modeloId: null, habilitada: false, dados: dadosMinimos(), tecidosPlanejados: [], proporcoes: {}, setDraftTracked: vi.fn(), gradeLacrada: lacrado });
    return null;
  }
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  const render = (lacrado: boolean) => act(() => { root.render(createElement(QueryClientProvider, { client: qc }, createElement(Harness, { lacrado }))); });
  render(false);
  return { estado, render, desmontar: () => { act(() => { root.unmount(); }); container.remove(); } };
}

const GRADE: GradeRow[] = [{ variante_numero: 1, grades: { PP: 10, P: 20, M: 30 }, grade_total: 60 }];
const idxT1 = (bom: ReturnType<typeof useFichaBom>) => bom.blocks.findIndex((b) => b.tipo === "tecido" && b.numero === 1);

describe("useFichaBom — os dois onConfirm conferem o lacre quando rodam (I1)", () => {
  it("'Trocar o Tecido 1 vai apagar a grade': o lacre chega com o pedido aberto → Continuar NÃO apaga a grade nem troca o tecido", () => {
    const { estado, render, desmontar } = montar();
    act(() => { estado.atual!.aplicarImportacao({ grades: GRADE }, new Set(["grade"])); });
    const i = idxT1(estado.atual!);
    act(() => { estado.atual!.handlers.updateBlock(i, { artigo_id: "A2" }); });
    expect(estado.atual!.confirmGrade?.msg).toContain("Trocar o Tecido 1 vai apagar a grade");
    const confirmar = estado.atual!.confirmGrade!.onConfirm;
    render(true); // Bia fechou o produto com o diálogo na tela
    act(() => { confirmar(); });
    expect(estado.atual!.grades).toEqual(GRADE);
    expect(estado.atual!.blocks[i].artigo_id).toBeNull();
    desmontar();
  });

  it("controle: com o produto ABERTO o mesmo Continuar apaga a grade e troca o tecido (o guarda não pega o caminho normal)", () => {
    const { estado, desmontar } = montar();
    act(() => { estado.atual!.aplicarImportacao({ grades: GRADE }, new Set(["grade"])); });
    const i = idxT1(estado.atual!);
    act(() => { estado.atual!.handlers.updateBlock(i, { artigo_id: "A2" }); });
    act(() => { estado.atual!.confirmGrade!.onConfirm(); });
    expect(estado.atual!.grades).toEqual([]);
    expect(estado.atual!.blocks[i].artigo_id).toBe("A2");
    desmontar();
  });

  it("'Remover variante com grade': o lacre chega com o pedido aberto → Continuar NÃO renumera a grade nem tira a cor", () => {
    const { estado, render, desmontar } = montar();
    const i = idxT1(estado.atual!);
    act(() => { estado.atual!.handlers.updateBlockVariante(i, 0, "v1"); });
    act(() => { estado.atual!.aplicarImportacao({ grades: GRADE }, new Set(["grade"])); });
    act(() => { estado.atual!.handlers.updateBlockVariante(i, 0, null); });
    expect(estado.atual!.confirmGrade?.msg).toContain("possui grade preenchida");
    const confirmar = estado.atual!.confirmGrade!.onConfirm;
    render(true);
    act(() => { confirmar(); });
    expect(estado.atual!.grades).toEqual(GRADE);
    expect(estado.atual!.blocks[i].variantes[0]).toBe("v1");
    desmontar();
  });

  it("controle: tirar uma cor SEM grade com o produto lacrado segue permitido (o guarda mora no onConfirm, não no remapEAplicar)", () => {
    const { estado, render, desmontar } = montar();
    const i = idxT1(estado.atual!);
    act(() => { estado.atual!.handlers.updateBlockVariante(i, 0, "v1"); });
    render(true);
    act(() => { estado.atual!.handlers.updateBlockVariante(i, 0, null); });
    expect(estado.atual!.blocks[i].variantes[0]).toBeNull();
    desmontar();
  });
});

describe("useFichaBom.desfazerPeloLacre — só a parte travada volta ao servidor", () => {
  const servidor = (grades: GradeRow[], blocks: EstadoBom["blocks"]): EstadoBom => ({ blocks, aviamentos: [], etiquetas: [], grades });

  it("célula digitada + consumo: a grade volta, o consumo fica, a marca 'grade mexida' sai e o pedido pendente fecha", () => {
    const { estado, render, desmontar } = montar();
    act(() => { estado.atual!.aplicarImportacao({ grades: GRADE }, new Set(["grade"])); });
    const i = idxT1(estado.atual!);
    const blocoServidor = estado.atual!.blocks;
    act(() => { estado.atual!.handlers.updateGradeCell(1, "PP", 99); });
    act(() => { estado.atual!.handlers.updateBlock(i, { consumo: 3.5 }); });
    act(() => { estado.atual!.handlers.updateBlock(i, { artigo_id: "A2" }); }); // abre o pedido "Trocar o Tecido 1…"
    expect(estado.atual!.confirmGrade).not.toBeNull();
    expect(estado.atual!.flagsRef.current.grade).toBe(true);
    render(true);
    let r!: { grade: boolean; cores: boolean; dialogoCancelado: boolean; digitadoGrade: boolean; digitadoCores: boolean };
    act(() => { r = estado.atual!.desfazerPeloLacre(servidor(GRADE, blocoServidor.map((b) => ({ ...b })))); });
    expect(r).toEqual({ grade: true, cores: false, dialogoCancelado: true, digitadoGrade: true, digitadoCores: false }); // a pessoa tinha digitado a célula
    expect(estado.atual!.grades).toEqual(GRADE);
    expect(estado.atual!.estadoRef.current.grades).toEqual(GRADE); // o espelho síncrono (o Salvar lê este)
    expect(estado.atual!.blocks[i].consumo).toBe(3.5);
    expect(estado.atual!.confirmGrade).toBeNull();
    expect(estado.atual!.flagsRef.current.grade).toBe(false);
    expect(estado.atual!.flagsRef.current.consumo).toBe(true); // o consumo digitado segue marcado
    desmontar();
  });

  it("cor do Tecido 1 trocada: as cores voltam e o consumo digitado fica", () => {
    const { estado, render, desmontar } = montar();
    const i = idxT1(estado.atual!);
    act(() => { estado.atual!.handlers.updateBlockVariante(i, 0, "v1"); });
    act(() => { estado.atual!.aplicarImportacao({ grades: GRADE }, new Set(["grade"])); });
    const blocosServidor = estado.atual!.blocks.map((b) => JSON.parse(JSON.stringify(b)));
    act(() => { estado.atual!.handlers.updateBlockVariante(i, 0, "v9"); }); // trocar a cor com grade (permitido: o produto estava aberto)
    act(() => { estado.atual!.handlers.updateBlock(i, { consumo: 4 }); });
    expect(estado.atual!.blocks[i].variantes[0]).toBe("v9");
    render(true);
    let r!: { grade: boolean; cores: boolean; dialogoCancelado: boolean; digitadoGrade: boolean; digitadoCores: boolean };
    act(() => { r = estado.atual!.desfazerPeloLacre(servidor(GRADE, blocosServidor)); });
    expect(r).toMatchObject({ cores: true, digitadoCores: true, digitadoGrade: false });
    expect(estado.atual!.blocks[i].variantes[0]).toBe("v1");
    expect(estado.atual!.blocks[i].consumo).toBe(4);
    desmontar();
  });

  it("M-b: a pessoa NÃO tocou a grade (só o consumo) e a outra salvou uma grade diferente: a grade da tela vira a do servidor, mas `digitado` é falso (não é mudança dela)", () => {
    const { estado, render, desmontar } = montar();
    act(() => { estado.atual!.aplicarImportacao({ grades: GRADE }, new Set(["grade"])); });
    act(() => { estado.atual!.limparFlags(); }); // a grade que a tela tem veio do servidor: a pessoa não mexeu nela
    const i = idxT1(estado.atual!);
    act(() => { estado.atual!.handlers.updateBlock(i, { consumo: 3.5 }); });
    const outraGrade: GradeRow[] = [{ variante_numero: 1, grades: { PP: 15, P: 20, M: 30 }, grade_total: 65 }];
    render(true);
    let r!: { grade: boolean; cores: boolean; dialogoCancelado: boolean; digitadoGrade: boolean; digitadoCores: boolean };
    act(() => { r = estado.atual!.desfazerPeloLacre(servidor(outraGrade, estado.atual!.blocks.map((b) => ({ ...b })))); });
    expect(r).toEqual({ grade: true, cores: false, dialogoCancelado: false, digitadoGrade: false, digitadoCores: false });
    expect(estado.atual!.grades).toEqual(outraGrade);
    expect(estado.atual!.blocks[i].consumo).toBe(3.5); // o resto fica
    desmontar();
  });

  it("M-b (cores): as cores do Tecido 1 voltaram mas a pessoa NÃO as tocou (`coresMexidas: false`): `cores` vem verdadeiro e `digitado` falso (a outra pessoa trocou a cor, não é mudança dela)", () => {
    const { estado, render, desmontar } = montar();
    const i = idxT1(estado.atual!);
    act(() => { estado.atual!.handlers.updateBlockVariante(i, 0, "v1"); });
    act(() => { estado.atual!.aplicarImportacao({ grades: GRADE }, new Set(["grade"])); });
    const blocosServidor = estado.atual!.blocks.map((b) => JSON.parse(JSON.stringify(b)));
    act(() => { estado.atual!.handlers.updateBlockVariante(i, 0, "v9"); }); // o estado local difere do servidor nas cores
    render(true);
    let r!: { grade: boolean; cores: boolean; dialogoCancelado: boolean; digitadoGrade: boolean; digitadoCores: boolean };
    act(() => { r = estado.atual!.desfazerPeloLacre(servidor(GRADE, blocosServidor), { coresMexidas: false }); });
    expect(r).toEqual({ grade: false, cores: true, dialogoCancelado: false, digitadoGrade: false, digitadoCores: false });
    expect(estado.atual!.blocks[i].variantes[0]).toBe("v1");
    desmontar();
  });

  it("N-1: a pessoa digitou a GRADE e a outra pessoa trocou a cor do Tecido 1 (`coresMexidas: false`): `digitadoGrade` verdadeiro e `digitadoCores` falso — cada parte com o seu", () => {
    const { estado, render, desmontar } = montar();
    const i = idxT1(estado.atual!);
    act(() => { estado.atual!.handlers.updateBlockVariante(i, 0, "v1"); });
    act(() => { estado.atual!.aplicarImportacao({ grades: GRADE }, new Set(["grade"])); });
    const blocosServidor = estado.atual!.blocks.map((b) => JSON.parse(JSON.stringify(b)));
    act(() => { estado.atual!.handlers.updateGradeCell(1, "PP", 99); }); // a pessoa digitou a célula (liga a marca "grade mexida")
    act(() => { estado.atual!.handlers.updateBlockVariante(i, 0, "v9"); }); // a tela difere do servidor nas cores (como se a outra pessoa as tivesse trocado)
    render(true);
    let r!: { grade: boolean; cores: boolean; dialogoCancelado: boolean; digitadoGrade: boolean; digitadoCores: boolean };
    act(() => { r = estado.atual!.desfazerPeloLacre(servidor(GRADE, blocosServidor), { coresMexidas: false }); });
    expect(r).toEqual({ grade: true, cores: true, dialogoCancelado: false, digitadoGrade: true, digitadoCores: false });
    desmontar();
  });

  it("M-b: só havia o pedido de confirmação aberto e a grade já era a do servidor: `dialogoCancelado` sem grade, sem cores e sem `digitado`", () => {
    const { estado, render, desmontar } = montar();
    act(() => { estado.atual!.aplicarImportacao({ grades: GRADE }, new Set(["grade"])); });
    const i = idxT1(estado.atual!);
    const blocosServidor = estado.atual!.blocks.map((b) => JSON.parse(JSON.stringify(b)));
    act(() => { estado.atual!.handlers.updateBlock(i, { artigo_id: "A2" }); }); // abre o pedido "Trocar o Tecido 1…" (o pedido ainda não mexeu em nada)
    expect(estado.atual!.confirmGrade).not.toBeNull();
    act(() => { estado.atual!.limparFlags(); });
    render(true);
    let r!: { grade: boolean; cores: boolean; dialogoCancelado: boolean; digitadoGrade: boolean; digitadoCores: boolean };
    act(() => { r = estado.atual!.desfazerPeloLacre(servidor(GRADE, blocosServidor)); });
    expect(r).toEqual({ grade: false, cores: false, dialogoCancelado: true, digitadoGrade: false, digitadoCores: false });
    expect(estado.atual!.confirmGrade).toBeNull();
    desmontar();
  });

  it("nada diferente do servidor: nada desfeito", () => {
    const { estado, render, desmontar } = montar();
    act(() => { estado.atual!.aplicarImportacao({ grades: GRADE }, new Set(["grade"])); });
    const blocosServidor = estado.atual!.blocks.map((b) => JSON.parse(JSON.stringify(b)));
    render(true);
    let r!: { grade: boolean; cores: boolean; dialogoCancelado: boolean; digitadoGrade: boolean; digitadoCores: boolean };
    act(() => { r = estado.atual!.desfazerPeloLacre(servidor(GRADE, blocosServidor)); });
    expect(r).toEqual({ grade: false, cores: false, dialogoCancelado: false, digitadoGrade: false, digitadoCores: false });
    desmontar();
  });
});
