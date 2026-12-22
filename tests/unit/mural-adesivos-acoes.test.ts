// @vitest-environment happy-dom
// Mural — Task 12 e 12R: as AÇÕES dos adesivos (`useMuralAcoes().salvarAdesivo` / `.excluirAdesivo` / `.redimensionarAdesivo`). O servidor é a autoridade (autor ou administrador, `rev`, texto de 1 a 500, cor da lista): a tela só manda e
// traduz o erro. O que se trava aqui: o mapeamento dos argumentos da RPC, o `rev` devolvido que entra no cache ANTES da releitura (mover duas vezes seguidas não manda o `rev` velho e dá um P0409 falso),
// a exclusão que some do cache na hora e a releitura do quadro (`["mural-dados"]`) em qualquer desfecho (também quando o servidor recusa).
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { BrutoMural } from "@/lib/mural/consulta";
import type { MuralAdesivo } from "@/lib/mural/tipos";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a), from: vi.fn() } }));
const { useMuralAcoes } = await import("@/hooks/useMuralAcoes");

const CHAVE = ["mural-dados", "loja-1", ["c1"], []] as const;
const a = (id: string, over: Partial<MuralAdesivo> = {}): MuralAdesivo => ({ id, colecaoId: "c1", subcolecaoId: "s1", x: 10, y: 20, texto: "oi", cor: "amarelo", autorId: "u1", autorNome: "Ana", rev: 1, largura: null, altura: null, ...over });
const bruto = (adesivos: MuralAdesivo[]): BrutoMural => ({
  colecoes: [], textos: [], subcolecoes: [], semanasSoltas: [], modelos: [], artigos: [], lancamentos: [], pedidos: [], resultados: [], vagas: [], adesivos,
});

function montar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } } });
  const saida: { acoes: ReturnType<typeof useMuralAcoes> } = { acoes: undefined as never };
  function Probe() { saida.acoes = useMuralAcoes(); return null; }
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => { root.render(createElement(QueryClientProvider, { client: qc }, createElement(Probe))); });
  return { qc, saida, fim: () => { act(() => { root.unmount(); }); container.remove(); qc.clear(); } };
}
beforeEach(() => { rpc.mockReset(); });

describe("salvarAdesivo", () => {
  it("cria: manda a RPC com os argumentos do banco (id nulo, rev nulo, x/y inteiros, texto aparado) e devolve {id, rev}", async () => {
    rpc.mockResolvedValue({ data: { id: "novo", rev: 1 }, error: null });
    const h = montar();
    let r: unknown;
    await act(async () => { r = await h.saida.acoes.salvarAdesivo.mutateAsync({ id: null, colecaoId: "c1", subcolecaoId: "s1", x: 10.6, y: 20.4, texto: "  Trocar o botão \n", cor: "rosa", revBase: null }); });
    expect(rpc).toHaveBeenCalledWith("mural_salvar_adesivo", { _id: null, _colecao_id: "c1", _subcolecao_id: "s1", _x: 11, _y: 20, _texto: "Trocar o botão", _cor: "rosa", _rev_base: null });
    expect(r).toEqual({ id: "novo", rev: 1 });
    h.fim();
  });

  it("edita: o `rev` devolvido entra no cache com os valores novos (antes da releitura), sem mexer nos outros adesivos", async () => {
    rpc.mockResolvedValue({ data: { id: "a1", rev: 2 }, error: null });
    const h = montar();
    h.qc.setQueryData(CHAVE, bruto([a("a1"), a("a2")]));
    h.qc.setQueryData(["mural-dados", "opcoes", "loja-1"], [{ chave: "id:c1" }]);   // a key das opções do filtro compartilha o token: o cache dela NÃO é um bruto
    await act(async () => { await h.saida.acoes.salvarAdesivo.mutateAsync({ id: "a1", colecaoId: "c1", subcolecaoId: null, x: 40, y: 50, texto: "novo", cor: "azul", revBase: 1 }); });
    const lista = (h.qc.getQueryData(CHAVE) as BrutoMural).adesivos;
    expect(lista[0]).toEqual(a("a1", { subcolecaoId: null, x: 40, y: 50, texto: "novo", cor: "azul", rev: 2 }));
    expect(lista[1]).toEqual(a("a2"));
    expect(h.qc.getQueryData(["mural-dados", "opcoes", "loja-1"])).toEqual([{ chave: "id:c1" }]);
    h.fim();
  });

  it("sempre relê o quadro (`mural-dados`), também quando o servidor recusa; a recusa chega como erro (a tela traduz) e o cache fica como estava", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "P0409", message: "conflito_versao: mural_adesivo" } });
    const h = montar();
    h.qc.setQueryData(CHAVE, bruto([a("a1")]));
    const invalidar = vi.spyOn(h.qc, "invalidateQueries");
    await act(async () => {
      await expect(h.saida.acoes.salvarAdesivo.mutateAsync({ id: "a1", colecaoId: "c1", subcolecaoId: "s1", x: 1, y: 2, texto: "x", cor: "verde", revBase: 1 })).rejects.toMatchObject({ code: "P0409" });
    });
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ["mural-dados"] });
    expect((h.qc.getQueryData(CHAVE) as BrutoMural).adesivos).toEqual([a("a1")]);
    h.fim();
  });

  it("resposta sem {id, rev} legíveis é erro (nunca grava um `rev` inventado no cache)", async () => {
    rpc.mockResolvedValue({ data: { id: "a1" }, error: null });
    const h = montar();
    h.qc.setQueryData(CHAVE, bruto([a("a1")]));
    await act(async () => {
      await expect(h.saida.acoes.salvarAdesivo.mutateAsync({ id: "a1", colecaoId: "c1", subcolecaoId: "s1", x: 1, y: 2, texto: "x", cor: "verde", revBase: 1 })).rejects.toThrow();
    });
    expect((h.qc.getQueryData(CHAVE) as BrutoMural).adesivos[0].rev).toBe(1);
    h.fim();
  });
});

describe("excluirAdesivo", () => {
  it("manda a RPC e tira o adesivo do cache na hora; relê o quadro", async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    const h = montar();
    h.qc.setQueryData(CHAVE, bruto([a("a1"), a("a2")]));
    const invalidar = vi.spyOn(h.qc, "invalidateQueries");
    await act(async () => { await h.saida.acoes.excluirAdesivo.mutateAsync({ adesivoId: "a1" }); });
    expect(rpc).toHaveBeenCalledWith("mural_excluir_adesivo", { _id: "a1" });
    expect((h.qc.getQueryData(CHAVE) as BrutoMural).adesivos.map((x) => x.id)).toEqual(["a2"]);
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ["mural-dados"] });
    h.fim();
  });

  it("recusa do servidor (ex.: não é o autor): o adesivo continua no cache e o erro chega à tela", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "mural_sem_permissao_autor" } });
    const h = montar();
    h.qc.setQueryData(CHAVE, bruto([a("a1")]));
    await act(async () => { await expect(h.saida.acoes.excluirAdesivo.mutateAsync({ adesivoId: "a1" })).rejects.toMatchObject({ code: "42501" }); });
    expect((h.qc.getQueryData(CHAVE) as BrutoMural).adesivos).toHaveLength(1);
    h.fim();
  });
});

describe("redimensionarAdesivo (Task 12R)", () => {
  it("manda a RPC com o id, o tamanho em inteiros e o `rev` do adesivo que a pessoa viu; devolve {id, rev}", async () => {
    rpc.mockResolvedValue({ data: { id: "a1", rev: 4 }, error: null });
    const h = montar();
    let r: unknown;
    await act(async () => { r = await h.saida.acoes.redimensionarAdesivo.mutateAsync({ adesivo: a("a1", { rev: 3 }), largura: 250.4, altura: 180.6 }); });
    expect(rpc).toHaveBeenCalledWith("mural_redimensionar_adesivo", { _id: "a1", _largura: 250, _altura: 181, _rev_base: 3 });
    expect(r).toEqual({ id: "a1", rev: 4 });
    h.fim();
  });

  it("o resultado entra no cache antes da releitura: só tamanho e `rev` mudam (posição, texto e cor ficam), e os outros adesivos e as opções do filtro não são tocados", async () => {
    rpc.mockResolvedValue({ data: { id: "a1", rev: 2 }, error: null });
    const h = montar();
    h.qc.setQueryData(CHAVE, bruto([a("a1", { x: 7, y: 8, texto: "meu", cor: "rosa" }), a("a2")]));
    h.qc.setQueryData(["mural-dados", "opcoes", "loja-1"], [{ chave: "id:c1" }]);
    await act(async () => { await h.saida.acoes.redimensionarAdesivo.mutateAsync({ adesivo: a("a1", { x: 7, y: 8, texto: "meu", cor: "rosa" }), largura: 300, altura: 200 }); });
    const lista = (h.qc.getQueryData(CHAVE) as BrutoMural).adesivos;
    expect(lista[0]).toEqual(a("a1", { x: 7, y: 8, texto: "meu", cor: "rosa", largura: 300, altura: 200, rev: 2 }));
    expect(lista[1]).toEqual(a("a2"));
    expect(h.qc.getQueryData(["mural-dados", "opcoes", "loja-1"])).toEqual([{ chave: "id:c1" }]);
    h.fim();
  });

  it("esticar duas vezes seguidas: a 2ª manda o `rev` que a 1ª devolveu (sem P0409 falso) quando quem chama usa o adesivo do cache", async () => {
    rpc.mockResolvedValueOnce({ data: { id: "a1", rev: 2 }, error: null }).mockResolvedValueOnce({ data: { id: "a1", rev: 3 }, error: null });
    const h = montar();
    h.qc.setQueryData(CHAVE, bruto([a("a1")]));
    await act(async () => { await h.saida.acoes.redimensionarAdesivo.mutateAsync({ adesivo: a("a1"), largura: 200, altura: 150 }); });
    const doCache = (h.qc.getQueryData(CHAVE) as BrutoMural).adesivos[0];
    await act(async () => { await h.saida.acoes.redimensionarAdesivo.mutateAsync({ adesivo: doCache, largura: 220, altura: 160 }); });
    expect(rpc).toHaveBeenLastCalledWith("mural_redimensionar_adesivo", { _id: "a1", _largura: 220, _altura: 160, _rev_base: 2 });
    h.fim();
  });

  it("sempre relê o quadro; a recusa (P0409) chega como erro, o cache fica como estava", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "P0409", message: "conflito_versao: mural_adesivo" } });
    const h = montar();
    h.qc.setQueryData(CHAVE, bruto([a("a1")]));
    const invalidar = vi.spyOn(h.qc, "invalidateQueries");
    await act(async () => {
      await expect(h.saida.acoes.redimensionarAdesivo.mutateAsync({ adesivo: a("a1"), largura: 200, altura: 150 })).rejects.toMatchObject({ code: "P0409" });
    });
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ["mural-dados"] });
    expect((h.qc.getQueryData(CHAVE) as BrutoMural).adesivos).toEqual([a("a1")]);
    h.fim();
  });

  it("resposta sem {id, rev} legíveis é erro (nunca grava um `rev` inventado no cache)", async () => {
    rpc.mockResolvedValue({ data: { id: "a1" }, error: null });
    const h = montar();
    h.qc.setQueryData(CHAVE, bruto([a("a1")]));
    await act(async () => {
      await expect(h.saida.acoes.redimensionarAdesivo.mutateAsync({ adesivo: a("a1"), largura: 200, altura: 150 })).rejects.toThrow();
    });
    expect((h.qc.getQueryData(CHAVE) as BrutoMural).adesivos[0].rev).toBe(1);
    h.fim();
  });
});

describe("salvarAdesivo preserva o tamanho no cache (Task 12R)", () => {
  it("editar ou mover um adesivo com tamanho não zera a largura e a altura que o cache já tem", async () => {
    rpc.mockResolvedValue({ data: { id: "a1", rev: 2 }, error: null });
    const h = montar();
    h.qc.setQueryData(CHAVE, bruto([a("a1", { largura: 300, altura: 200 })]));
    await act(async () => { await h.saida.acoes.salvarAdesivo.mutateAsync({ id: "a1", colecaoId: "c1", subcolecaoId: "s1", x: 40, y: 50, texto: "novo", cor: "azul", revBase: 1 }); });
    expect((h.qc.getQueryData(CHAVE) as BrutoMural).adesivos[0]).toMatchObject({ x: 40, y: 50, texto: "novo", largura: 300, altura: 200, rev: 2 });
    h.fim();
  });
});
