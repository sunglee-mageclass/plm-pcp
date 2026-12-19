// @vitest-environment happy-dom
// Rodada 1 / I1 (regra do dono "Sheet = Serviços" + P-57): o botão "Ficha Técnica" do detalhe de PCP › Serviços espera a MESMA prontidão
// da ficha (`useFichaData`: isReady/leituraErro/refazerLeitura) — antes só esperava os tamanhos vinculados e imprimia calado, com
// "Variante N" e sem Insumos, se a origem/BOM ainda não tinha chegado ou tinha falhado. Nunca imprime com dado parcial.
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
import { montar, esperar, aguardar, clicar } from "./dom-helpers";
import { BotaoFichaTecnica } from "@/components/producao/cad/BotaoFichaTecnica";

let desmontar: (() => Promise<void>) | null = null;
const novoQc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const btns = () => Array.from(document.querySelectorAll<HTMLButtonElement>("button"));
const porTexto = (t: string) => btns().find((b) => (b.textContent ?? "").includes(t)) ?? null;
const botao = () => porTexto("Ficha Técnica");
const TITULO = "Carregando os dados da ficha…";

function semear(origem: "interno" | "revenda") {
  FAKE.linhas.users = [{ id: "u1", tenant_id: "t1" }];
  FAKE.linhas.modelos = [{ id: "m1", nome: "CAMISETA", ref: "TPSM0059", tenant_id: "t1", origem }];
  FAKE.linhas.modelo_grades = [{ modelo_id: "m1", variante_numero: 1, grades: { "40|M": 10 }, grade_total: 10 }];
  FAKE.linhas.etiquetas = [{ id: "e1", tenant_id: "t1", formato_tamanho: "nenhum", tamanho_vinculado: null, variantes_etiqueta: [] }];
  if (origem === "revenda") {
    FAKE.linhas.produtos_acabados = [{ id: "pa1", modelo_id: "m1", variantes: [{ ordem: 1, cor: { nome: "OFF WHITE" }, apelido: { nome: "OFF WHITE" } }] }];
    FAKE.linhas.modelo_etiquetas = [{ id: "me1", modelo_id: "m1", etiqueta_id: "e1", cor_id: null, consumo: 2, numero: 1, etiquetas: { nome: "KIT", tamanho: null }, cor: null }];
    FAKE.linhas.modelo_aviamentos = [{ id: "ma1", modelo_id: "m1", aviamento_id: "av1", numero: 1, consumo: 0.1, aviamentos: { codigo_nome: "LASTEX", preco: 2 }, variante: null }];
  } else {
    FAKE.linhas.cad = [{ id: "c1", modelo_id: "m1" }];
    FAKE.linhas.cad_etiquetas = [{ id: "ce1", cad_id: "c1", etiqueta_id: "e1", cor_id: null, consumo: 3, quantidade_planejada: 9, quantidade_enviar: 9, enviar_por_tamanho: {}, etiquetas: { nome: "ETIQUETA CAD", tamanho: null }, cor: null }];
    FAKE.linhas.cad_aviamentos = [{ id: "ca1", cad_id: "c1", numero: 1, aviamento_id: "av9", consumo: 1, quantidade_enviar: 10, quantidade_separar: 10, aviamentos: { codigo_nome: "BOTAO CAD", preco: 1 }, variante: null }];
  }
}
const montarBotao = async (onImprimir = vi.fn(), disabled = false) => {
  const m = await montar(createElement(QueryClientProvider, { client: novoQc() }, createElement(BotaoFichaTecnica, { onImprimir, modeloId: "m1", disabled })));
  desmontar = m.desmontar;
  return onImprimir;
};

beforeEach(() => { FAKE.reset(); Object.values(toastMock).forEach((f) => f.mockClear()); });
afterEach(async () => { await desmontar?.(); desmontar = null; document.body.innerHTML = ""; });

describe("BotaoFichaTecnica (PCP › Serviços) — mesma prontidão da ficha", () => {
  it("tudo carregado: habilita e o clique chama onImprimir 1×", async () => {
    semear("revenda");
    const onImprimir = await montarBotao();
    await aguardar(() => botao()?.disabled === false, "habilitou", 4000);
    expect(botao()!.title).toBe("");
    await clicar(botao()!);
    expect(onImprimir).toHaveBeenCalledTimes(1);
  });

  // Cada leitura SEGURADA: desabilitado com o motivo no title (nunca imprime com dado parcial); solta => habilita (sem imprimir sozinho).
  const PENDENTES: { nome: string; origem: "interno" | "revenda"; tabela: string }[] = [
    { nome: "modelo (origem)", origem: "revenda", tabela: "modelos" },
    { nome: "produto espelho (rótulo da grade)", origem: "revenda", tabela: "produtos_acabados" },
    { nome: "BOM de insumos (comprado, CAD vazio)", origem: "revenda", tabela: "modelo_etiquetas" },
    { nome: "BOM de aviamentos (comprado, CAD vazio)", origem: "revenda", tabela: "modelo_aviamentos" },
    { nome: "aviamentos do CAD", origem: "interno", tabela: "cad_aviamentos" },
    { nome: "insumos do CAD", origem: "interno", tabela: "cad_etiquetas" },
    { nome: "observações", origem: "interno", tabela: "modelo_observacoes" },
    { nome: "grade do modelo", origem: "interno", tabela: "modelo_grades" },
  ];
  for (const P of PENDENTES) {
    it(`${P.nome} [${P.tabela}] pendente: desabilitado com title '${TITULO}'; solta => habilita; nunca imprime sozinho`, async () => {
      semear(P.origem);
      const soltar = FAKE.segurar(P.tabela);
      const onImprimir = await montarBotao();
      await esperar(300);
      expect(botao()!.disabled).toBe(true);
      expect(botao()!.title).toBe(TITULO);
      expect(porTexto("Tentar de novo")).toBeNull(); // carregando não é erro
      soltar();
      await aguardar(() => botao()?.disabled === false, "habilitou depois da leitura", 5000);
      expect(onImprimir).not.toHaveBeenCalled();
    });
  }

  // Falha da 1ª carga: aviso "Não foi possível carregar os dados." + "Tentar de novo" (botão continua desabilitado); tentar de novo recupera
  // e habilita SEM imprimir sozinho.
  const FALHAS: { nome: string; origem: "interno" | "revenda"; tabela: string; n: number }[] = [
    { nome: "modelo (origem)", origem: "revenda", tabela: "modelos", n: 1 },
    { nome: "produto espelho (retry:1 = 2 leituras)", origem: "revenda", tabela: "produtos_acabados", n: 2 },
    // `modelo_etiquetas` é lida por 2 queries (itens do BOM + PERDA, loss-geral T4), cada uma com 2 tentativas = 4 leituras
    { nome: "BOM de insumos (retry:1 = 4 leituras: itens + perda)", origem: "revenda", tabela: "modelo_etiquetas", n: 4 },
    { nome: "insumos do CAD", origem: "interno", tabela: "cad_etiquetas", n: 1 },
    { nome: "observações", origem: "interno", tabela: "modelo_observacoes", n: 1 },
  ];
  for (const F of FALHAS) {
    it(`falha em ${F.nome} [${F.tabela}]: aviso + 'Tentar de novo', botão travado; recupera e habilita sem imprimir sozinho`, async () => {
      semear(F.origem);
      FAKE.falhar(F.tabela, F.n);
      const onImprimir = await montarBotao();
      await aguardar(() => !!porTexto("Tentar de novo"), "erro com retry", 8000);
      expect(document.body.textContent).toContain("Não foi possível carregar os dados.");
      expect(botao()!.disabled).toBe(true);
      await clicar(porTexto("Tentar de novo")!);
      await aguardar(() => botao()?.disabled === false, "recuperou", 5000);
      expect(document.body.textContent).not.toContain("Não foi possível carregar os dados.");
      expect(onImprimir).not.toHaveBeenCalled();
    });
  }

  it("com o disabled do chamador (a tela já está sem CAD/carregando/com erro do CAD e mostra o aviso DELA): não duplica o 'Tentar de novo'", async () => {
    semear("interno");
    FAKE.falhar("modelo_observacoes", 1);
    await montarBotao(vi.fn(), true);
    await esperar(800);
    expect(botao()!.disabled).toBe(true);
    expect(porTexto("Tentar de novo")).toBeNull();
    expect(document.body.textContent).not.toContain("Não foi possível carregar os dados.");
  });

  it("a tela se recupera (disabled true -> false) com a leitura da ficha em erro: relê SOZINHA, habilita e NUNCA imprime sozinha", async () => {
    semear("interno");
    FAKE.falhar("modelo_observacoes", 1);
    const onImprimir = vi.fn();
    const el = (disabled: boolean) =>
      createElement(QueryClientProvider, { client: qc }, createElement(BotaoFichaTecnica, { onImprimir, modeloId: "m1", disabled }));
    const qc = novoQc();
    const m = await montar(el(true)); // a tela ainda sem CAD (ou com erro do CAD): o aviso dela é o que aparece
    desmontar = m.desmontar;
    await esperar(600);
    expect(porTexto("Tentar de novo")).toBeNull();
    await act(async () => { m.root.render(el(false)); }); // a tela recuperou o CAD
    await aguardar(() => botao()?.disabled === false, "habilitou depois de reler a ficha", 5000);
    expect(document.body.textContent).not.toContain("Não foi possível carregar os dados.");
    expect(onImprimir).not.toHaveBeenCalled();
  });

  // loss-geral T16 (pedido da revisão anterior): `isReady` vale "toda leitura tem dado" — INCLUSIVE o dado velho do cache durante a releitura. O botão
  // esperava só `isReady` e liberava a impressão com dado velho (o PrintFicha já espera `isReady && !atualizando`). Agora a releitura também trava.
  it("releitura em andamento (dado velho no cache, isReady já true): desabilitado com o title de 'Carregando'; solta => habilita; nunca imprime sozinho", async () => {
    semear("interno");
    const qc = novoQc();
    const onImprimir = vi.fn();
    const m = await montar(createElement(QueryClientProvider, { client: qc }, createElement(BotaoFichaTecnica, { onImprimir, modeloId: "m1", disabled: false })));
    desmontar = m.desmontar;
    await aguardar(() => botao()?.disabled === false, "habilitou com tudo lido", 4000);
    expect(botao()!.title).toBe("");

    const soltar = FAKE.segurar("cad_aviamentos"); // a releitura fica no meio do caminho (o cache ainda tem o dado velho)
    await act(async () => { void qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("ft-") }); });
    await aguardar(() => botao()?.disabled === true, "travou na releitura", 3000);
    expect(botao()!.title).toBe(TITULO);
    expect(porTexto("Tentar de novo")).toBeNull(); // reler não é erro
    await clicar(botao()!);
    expect(onImprimir).not.toHaveBeenCalled(); // nada imprime com dado velho

    soltar();
    await aguardar(() => botao()?.disabled === false, "habilitou depois da releitura", 5000);
    expect(botao()!.title).toBe("");
    expect(onImprimir).not.toHaveBeenCalled(); // e nunca imprime sozinho ao liberar
    await clicar(botao()!);
    expect(onImprimir).toHaveBeenCalledTimes(1);
  });

  it("respeita o disabled do chamador (sem CAD) mesmo com tudo pronto", async () => {
    semear("interno");
    await montarBotao(vi.fn(), true);
    await esperar(600);
    expect(botao()!.disabled).toBe(true);
  });
});
