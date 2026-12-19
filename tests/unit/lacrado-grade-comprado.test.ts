// @vitest-environment happy-dom
// Lacrado — I1 (19/dez), a grade cor × tamanho do COMPRADO (revenda/importado): OUTRA pessoa fecha o produto com célula digitada e NÃO salva. A grade trava e o Salvar seria recusado;
// `recarregarDoServidor()` devolve a grade ao que o servidor tem AGORA (relê, semeia de novo, baseline e `rev` de leitura acompanham) e diz se a tela tinha algo diferente.
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/integrations/supabase/client", async () => ({ supabase: (await import("./_fix_hidratacao/fake-supabase")).FAKE.supabase }));

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FAKE } from "./_fix_hidratacao/fake-supabase";
import { aguardar } from "./_fix_hidratacao/dom-helpers";
import { useGradeComprado } from "@/components/planejamento/planejamento-detail/useGradeComprado";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const PPP = "34|PPP";

function montarHook(opts: { moduloOn?: boolean; revAtual?: number } = {}) {
  const revRef = { current: opts.revAtual ?? 5 as number | null };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ref = { atual: null as ReturnType<typeof useGradeComprado> | null };
  function Harness() {
    ref.atual = useGradeComprado({ modeloId: "m1", isEdit: true, origem: "revenda", moduloOn: opts.moduloOn ?? true, grupos: [], tenantIdAtivo: "t1", revRef });
    return null;
  }
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => { root.render(createElement(QueryClientProvider, { client: qc }, createElement(Harness))); });
  return { ref, revRef, desmontar: () => { act(() => { root.unmount(); }); container.remove(); } };
}

describe("useGradeComprado.recarregarDoServidor — o lacre chegou com a grade do comprado mexida (I1)", () => {
  beforeEach(() => {
    FAKE.linhas.tenant_config = [{ tenant_id: "t1", tamanhos_grade: [PPP] }];
    FAKE.linhas.produtos_acabados = [];
    FAKE.linhas.modelo_grades = [{ id: "g1", modelo_id: "m1", variante_numero: 1, grades: { [PPP]: 5 }, grade_total: 5 }];
  });

  it("célula digitada e não salva: volta ao valor do servidor, o 'não salvo' some e o `rev` de leitura passa a ser o de agora", async () => {
    const { ref, revRef, desmontar } = montarHook();
    await aguardar(() => ref.atual!.gradeSeeded && ref.atual!.gradeRevenda[1]?.[PPP] === 5, "grade semeada");
    act(() => { ref.atual!.setCelulaGradeRevenda(1, PPP, 77); });
    expect(ref.atual!.gradeRevenda[1][PPP]).toBe(77);
    expect(ref.atual!.gradeRevendaDirty).toBe(true);
    revRef.current = 6; // o `rev` do card subiu com o fechamento da outra pessoa
    let mudou = false;
    await act(async () => { mudou = await ref.atual!.recarregarDoServidor(); });
    expect(mudou).toBe(true);
    expect(ref.atual!.gradeRevenda[1][PPP]).toBe(5);
    expect(ref.atual!.gradeRevendaDirty).toBe(false);
    expect(ref.atual!.gradeRevendaRevRef.current).toBe(6);
    desmontar();
  });

  it("a outra pessoa salvou a grade antes de fechar: a tela fica com a grade DELA (a que o servidor tem) e sem 'não salvo'", async () => {
    const { ref, desmontar } = montarHook();
    await aguardar(() => ref.atual!.gradeSeeded && ref.atual!.gradeRevenda[1]?.[PPP] === 5, "grade semeada");
    act(() => { ref.atual!.setCelulaGradeRevenda(1, PPP, 77); });
    FAKE.linhas.modelo_grades[0].grades = { [PPP]: 9 };
    FAKE.linhas.modelo_grades[0].grade_total = 9;
    await act(async () => { await ref.atual!.recarregarDoServidor(); });
    expect(ref.atual!.gradeRevenda[1][PPP]).toBe(9);
    expect(ref.atual!.gradeRevendaDirty).toBe(false);
    desmontar();
  });

  it("M-f: o produto foi REABERTO enquanto a releitura esperava — não devolve nada: a célula digitada fica e devolve false", async () => {
    const { ref, desmontar } = montarHook();
    await aguardar(() => ref.atual!.gradeSeeded && ref.atual!.gradeRevenda[1]?.[PPP] === 5, "grade semeada");
    act(() => { ref.atual!.setCelulaGradeRevenda(1, PPP, 77); });
    FAKE.linhas.modelo_grades[0].grades = { [PPP]: 9 };
    FAKE.linhas.modelo_grades[0].grade_total = 9;
    let mudou = true;
    await act(async () => { mudou = await ref.atual!.recarregarDoServidor(() => false); });
    expect(mudou).toBe(false);
    expect(ref.atual!.gradeRevenda[1][PPP]).toBe(77);
    expect(ref.atual!.gradeRevendaDirty).toBe(true);
    desmontar();
  });

  it("M-f: o produto segue lacrado depois da espera — devolve como sempre", async () => {
    const { ref, desmontar } = montarHook();
    await aguardar(() => ref.atual!.gradeSeeded && ref.atual!.gradeRevenda[1]?.[PPP] === 5, "grade semeada");
    act(() => { ref.atual!.setCelulaGradeRevenda(1, PPP, 77); });
    FAKE.linhas.modelo_grades[0].grades = { [PPP]: 9 };
    FAKE.linhas.modelo_grades[0].grade_total = 9;
    let mudou = false;
    await act(async () => { mudou = await ref.atual!.recarregarDoServidor(() => true); });
    expect(mudou).toBe(true);
    expect(ref.atual!.gradeRevenda[1][PPP]).toBe(9);
    desmontar();
  });

  it("nada diferente do servidor: devolve false (quem chama não avisa ninguém)", async () => {
    const { ref, desmontar } = montarHook();
    await aguardar(() => ref.atual!.gradeSeeded && ref.atual!.gradeRevenda[1]?.[PPP] === 5, "grade semeada");
    let mudou = true;
    await act(async () => { mudou = await ref.atual!.recarregarDoServidor(); });
    expect(mudou).toBe(false);
    expect(ref.atual!.gradeRevenda[1][PPP]).toBe(5);
    desmontar();
  });

  it("módulo da origem desligado (o hook fica inerte): não lê nada e devolve false", async () => {
    const { ref, desmontar } = montarHook({ moduloOn: false });
    const antes = FAKE.chamadas.filter((c) => c.tabela === "modelo_grades").length;
    let mudou = true;
    await act(async () => { mudou = await ref.atual!.recarregarDoServidor(); });
    expect(mudou).toBe(false);
    expect(FAKE.chamadas.filter((c) => c.tabela === "modelo_grades").length).toBe(antes);
    desmontar();
  });
});
