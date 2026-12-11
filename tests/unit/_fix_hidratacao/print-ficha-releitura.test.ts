// @vitest-environment happy-dom
// P-57 no PrintFicha COMPARTILHADO (Sheet, lista de PCP › Serviços): um pedido de impressão só imprime com a ficha PRONTA e SEM leitura em andamento.
// `isReady` vale "toda leitura ativa tem dado" — inclusive o dado VELHO do cache durante a releitura. Montada no 1º clique (card ainda não enviado) a
// ficha cai em cima do cache da sessão anterior do Sheet (staleTime 0, gcTime 5 min): imprimia o BOM antigo, ou uma ficha PARCIAL quando o CAD nasceu
// no meio. Agora:
//   - pedido novo: espera `isReady && !atualizando` (nenhuma das leituras que entram no isReady está sendo (re)lida);
//   - impressão já disparada (piso de 400 ms / espera das imagens) que vê uma leitura voltar a carregar: cancela e REARMA o mesmo pedido — imprime
//     UMA vez quando a ficha estiver pronta de novo (nunca 0, nunca 2); depois que `window.print()` saiu, releitura nenhuma reimprime;
//   - dado perdido por ERRO: aviso com "Tentar de novo", desiste, nunca imprime sozinha depois de recuperar.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), message: vi.fn() }));
vi.mock("@/integrations/supabase/client", async () => {
  const { FAKE } = await import("./fake-supabase");
  return { supabase: FAKE.supabase };
});
vi.mock("@/hooks/useAuth", () => {
  const AUTH = {
    user: { id: "u1", email: "qa@teste" }, session: null, isAdmin: true, isSuperAdmin: false, isTenantAdmin: true, permissions: [],
    canView: () => true, canEdit: () => true, loading: false, signOut: async () => {},
  };
  return { useAuth: () => AUTH };
});
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));
vi.mock("sonner", () => ({ toast: Object.assign((..._a: unknown[]) => {}, toastMock), Toaster: () => null }));

import { act, createElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FAKE } from "./fake-supabase";
import { montar, esperar, aguardar } from "./dom-helpers";
import { PrintFicha } from "@/components/producao/PrintFicha";

let desmontar: (() => Promise<void>) | null = null;
const imprimir = vi.fn();
const novoQc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const texto = () => document.body.textContent ?? "";
const erroComRetry = () => toastMock.error.mock.calls.find((c) => c[1]?.action?.label === "Tentar de novo");
/** Invalida e (por padrão) espera a releitura terminar; `semEsperar` dispara a releitura e segue (p/ leituras SEGURADAS). */
const invalidaFt = (qc: QueryClient, chave?: string[], semEsperar = false) =>
  act(async () => {
    const p = qc.invalidateQueries(chave ? { queryKey: chave } : { predicate: (q) => String(q.queryKey[0]).startsWith("ft-") });
    if (!semEsperar) await p;
  });
const VT = (o: number, cor: string | null) => ({ nome_variante: null, codigo_variante: `C${o}`, cor: cor ? { nome: cor } : null, apelido: null });

function semear(enviadoCad = false) {
  FAKE.linhas.users = [{ id: "u1", tenant_id: "t1" }];
  FAKE.linhas.modelos = [{ id: "m1", nome: "CAMISETA", ref: "TPSM0051", tenant_id: "t1", origem: "interno", enviado_cad: enviadoCad }];
  FAKE.linhas.modelo_grades = [{ modelo_id: "m1", variante_numero: 1, grades: { "38|P": 10, "40|M": 20 }, grade_total: 30 }];
  FAKE.linhas.etiquetas = [{ id: "e1", tenant_id: "t1", formato_tamanho: "nenhum", tamanho_vinculado: null, variantes_etiqueta: [] }];
}
// sem foto e sem etiqueta de lavagem: o printWithImages só espera o piso de 400 ms
function semearBom() {
  FAKE.linhas.modelo_tecidos = [{
    id: "mt1", modelo_id: "m1", artigo_id: "a1", numero: 1, tipo: "tecido", consumo: 1.5, loss_percent: 0, custo_previsto: 0,
    artigos: { nome: "VISCOSE LISA", composicao: "100% VISCOSE", etiqueta_lavagem_urls: [], largura_estimada: 1.5, categoria_tecido_id: null },
    modelo_tecido_variantes: [{ id: "mv1", modelo_tecido_id: "mt1", variante_tecido_id: "v1", ordem: 1, multiplicador: 1, complementa_variante_ids: null, variantes_tecido: VT(1, "OFF WHITE") }],
  }];
  FAKE.linhas.modelo_etiquetas = [{ id: "me1", modelo_id: "m1", etiqueta_id: "e1", cor_id: null, consumo: 2, numero: 1, etiquetas: { nome: "KIT ESSENTIALS", tamanho: null }, cor: null }];
  FAKE.linhas.modelo_aviamentos = [{ id: "ma1", modelo_id: "m1", aviamento_id: "av1", numero: 1, consumo: 0.1, aviamentos: { codigo_nome: "LASTEX", preco: 2 }, variante: null }];
}
function semearCad() {
  FAKE.linhas.cad = [{ id: "c1", modelo_id: "m1" }];
  FAKE.linhas.cad_tecidos = [{
    id: "ct1", cad_id: "c1", artigo_id: "a1", numero: 1, tipo: "tecido", consumo_cad: 1.5, loss_percent_cad: 0, custo_cad: 0, tamanho_folha: 2,
    artigos: { nome: "VISCOSE CAD", composicao: "100% CAD", etiqueta_lavagem_urls: [], largura_estimada: 1.5, categoria_tecido_id: null },
    cad_tecido_variantes: [{ id: "cv1", variante_tecido_id: "v1", ordem: 1, multiplicador: 1, quantidade_folhas: 4, metragem_planejada: 12, metragem_enviada: 12, complementa_variante_ids: null, variantes_tecido: VT(1, "OFF WHITE") }],
  }];
  FAKE.linhas.cad_etiquetas = [{ id: "ce1", cad_id: "c1", etiqueta_id: "e1", cor_id: null, consumo: 2, quantidade_planejada: 60, quantidade_enviar: 60, enviar_por_tamanho: {}, etiquetas: { nome: "ETIQUETA CAD", tamanho: null }, cor: null }];
  FAKE.linhas.cad_aviamentos = [{ id: "ca1", cad_id: "c1", numero: 1, aviamento_id: "av9", consumo: 1, quantidade_enviar: 70, quantidade_separar: 70, aviamentos: { codigo_nome: "BOTAO CAD", preco: 1 }, variante: null }];
}

beforeEach(() => {
  FAKE.reset();
  imprimir.mockReset();
  (window as any).print = imprimir;
  Object.values(toastMock).forEach((f) => f.mockClear());
});
afterEach(async () => { await desmontar?.(); desmontar = null; document.body.innerHTML = ""; });

const prov = (qc: QueryClient, el: any) => createElement(QueryClientProvider, { client: qc }, el);
const pf = (qc: QueryClient, token: number) => prov(qc, createElement(PrintFicha, { modeloId: "m1", kind: "tecnica", token }));
/** O que está no documento no instante do window.print(). */
const noPapel = { v: "" };
const gravaPapel = () => imprimir.mockImplementation(() => { noPapel.v = texto(); });

/** Sessão anterior do Sheet: clicou, imprimiu (cache ft-* aquecido) e fechou o Sheet (PrintFicha desmonta; o cache fica ~5 min). */
async function sessaoAnterior(qc: QueryClient) {
  const m = await montar(pf(qc, 1));
  await aguardar(() => imprimir.mock.calls.length === 1, "impressão da sessão anterior", 6000);
  await esperar(300);
  await m.desmontar();
  imprimir.mockReset();
}

describe("pedido NOVO sobre cache velho: espera a releitura (nada de imprimir o dado antigo)", () => {
  it("o BOM salvo mudou entre as sessões: o 1º clique imprime o BOM NOVO, só depois da releitura, 1×", async () => {
    semear(); semearBom();
    const qc = novoQc();
    await sessaoAnterior(qc);
    FAKE.linhas.modelo_aviamentos[0].aviamentos = { codigo_nome: "ELASTICO NOVO", preco: 2 };
    await invalidaFt(qc);
    const soltar = FAKE.segurar("modelo_aviamentos"); // a releitura leva bem mais que o piso de 400 ms
    gravaPapel();
    const m = await montar(pf(qc, 1));
    desmontar = m.desmontar;
    await esperar(1300);
    expect(imprimir).not.toHaveBeenCalled(); // antes: já tinha impresso o LASTEX antigo aos ~400 ms
    soltar();
    await aguardar(() => imprimir.mock.calls.length === 1, "impressão depois da releitura", 6000);
    await esperar(800);
    expect(imprimir).toHaveBeenCalledTimes(1);
    expect(noPapel.v).toContain("ELASTICO NOVO");
    expect(noPapel.v).not.toContain("LASTEX");
  });

  it("o CAD nasceu entre as sessões (Salvar depois da Ordem): sai a ficha COMPLETA do CAD, não uma parcial sem as listas", async () => {
    semear(); semearBom();
    const qc = novoQc();
    await sessaoAnterior(qc);
    semearCad();
    await invalidaFt(qc);
    const s1 = FAKE.segurar("cad_tecidos"); const s2 = FAKE.segurar("cad_aviamentos"); const s3 = FAKE.segurar("cad_etiquetas");
    gravaPapel();
    const m = await montar(pf(qc, 1));
    desmontar = m.desmontar;
    await esperar(1300);
    expect(imprimir).not.toHaveBeenCalled();
    s1(); s2(); s3();
    await aguardar(() => imprimir.mock.calls.length === 1, "impressão com o CAD completo", 6000);
    await esperar(800);
    expect(imprimir).toHaveBeenCalledTimes(1);
    for (const t of ["VISCOSE CAD", "BOTAO CAD", "ETIQUETA CAD"]) expect(noPapel.v, t).toContain(t);
    expect(noPapel.v).not.toContain("LASTEX");
  });

  it("sem releitura em andamento (cache fresco, nada a reler): imprime no piso de 400 ms, como antes — 1×", async () => {
    semear(); semearBom();
    const m = await montar(pf(novoQc(), 1));
    desmontar = m.desmontar;
    await aguardar(() => imprimir.mock.calls.length === 1, "impressão", 6000);
    await esperar(900);
    expect(imprimir).toHaveBeenCalledTimes(1);
  });
});

describe("impressão JÁ disparada (piso de 400 ms) que vê uma leitura voltar a carregar: cancela e rearma — 1× quando pronta de novo", () => {
  it("releitura no meio da espera (ex.: Enviar à Explosão invalidando ft-*): não imprime com o documento mudando; imprime UMA vez depois", async () => {
    semear(); semearBom();
    const qc = novoQc();
    gravaPapel();
    const m = await montar(pf(qc, 1));
    desmontar = m.desmontar;
    await aguardar(() => texto().includes("LASTEX"), "ficha na tela (a impressão está no piso de 400 ms)", 4000);
    const soltar = FAKE.segurar("modelos");
    await invalidaFt(qc, ["ft-modelo", "m1"], true); // uma leitura volta a carregar DENTRO da janela de espera
    await esperar(1300); // passa do piso: o disparo antigo teria impresso
    expect(imprimir).not.toHaveBeenCalled();
    soltar();
    await aguardar(() => imprimir.mock.calls.length === 1, "impressão rearmada", 6000);
    await esperar(1000);
    expect(imprimir).toHaveBeenCalledTimes(1); // nem 0, nem 2
    expect(noPapel.v).toContain("LASTEX");
  });

  it("depois que o window.print() saiu, releitura nenhuma reimprime (ex.: o foco volta da caixa de impressão e o RQ relê)", async () => {
    semear(); semearBom();
    const qc = novoQc();
    const m = await montar(pf(qc, 1));
    desmontar = m.desmontar;
    await aguardar(() => imprimir.mock.calls.length === 1, "impressão", 6000);
    await invalidaFt(qc);
    await esperar(1500);
    expect(imprimir).toHaveBeenCalledTimes(1);
  });

  it("o CAD nasce com a impressão em espera E uma das leituras novas falha: aviso 'Tentar de novo', desiste, NUNCA imprime sozinha ao recuperar; novo clique imprime", async () => {
    semear(); semearBom();
    const qc = novoQc();
    const m = await montar(pf(qc, 1));
    desmontar = m.desmontar;
    await aguardar(() => texto().includes("LASTEX"), "ficha do BOM na tela", 4000);
    semearCad();
    FAKE.falhar("cad_tecidos", 1);
    await invalidaFt(qc);
    await aguardar(() => !!erroComRetry(), "aviso de erro", 6000);
    expect(imprimir).not.toHaveBeenCalled();
    await act(async () => { erroComRetry()![1].action.onClick(); });
    await esperar(1500);
    expect(imprimir).not.toHaveBeenCalled(); // recuperou: não imprime sozinha
    await act(async () => { m.root.render(pf(qc, 2)); });
    await aguardar(() => imprimir.mock.calls.length === 1, "impressão no novo clique", 6000);
    await esperar(600);
    expect(imprimir).toHaveBeenCalledTimes(1);
  });
});
