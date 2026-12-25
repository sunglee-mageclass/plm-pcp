// @vitest-environment happy-dom
/**
 * corvo S-3 — ao escolher outro destino a janela mostra o do card NA HORA, sem esperar a preferência voltar.
 *
 * O `useUserPref` real grava no cache do React Query, mas o aviso de "mudou" chega num render DEPOIS do que fecha o passo "escolher destino": por ~0,1 a 0,2 s
 * a janela ainda mostrava o bloco do destino anterior. Aqui a preferência é falsa e só devolve o valor quando o teste manda (`entregar`), então o intervalo
 * entre o clique e a volta da preferência fica à mostra. O hook real; só o Supabase e as prefs são falsos.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const { rpcMock, entregas, pref } = vi.hoisted(() => ({
  rpcMock: vi.fn(), entregas: [] as Array<() => void>, pref: { poeDeFora: (_v: string[]) => {} },
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpcMock(...a) } }));
// a preferência de destinos só muda quando o teste a ENTREGA (o cache do React Query avisa num render adiante); o silêncio é estado comum
vi.mock("@/hooks/useUiPrefs", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  return {
    useUserPref: (_t: string, _s: string, key: string, inicial: string[]) => {
      const [v, setV] = React.useState<string[]>(inicial);
      if (key === "destinos") pref.poeDeFora = setV; // o valor que chega "de fora" (outra aba, o banco)
      return [v, key === "destinos" ? (novo: string[]) => { entregas.push(() => setV(novo)); } : setV];
    },
  };
});

import { useCorvo, type CorvoApi, type EntradaCorvo } from "@/components/planejamento/planejamento-detail/corvo/useCorvo";
import type { TravasSheet } from "@/lib/corvo/permissao";
import { cfgCorvo, modeloDoCaso } from "../fixtures/corvo-destinos-casos";
import { OBRIG_VAZIA } from "@/lib/obrigatorios/gate";

const LIVRE: TravasSheet = {
  sheetSomenteLeitura: false, planBloqueado: false, devBloqueado: false, compartilhadoBloqueado: false, podeEditarDev: true,
  enviadoCad: false, reprovado: false, custoFechado: false, varejoFechado: false, travaIntegracao: new Set<string>(),
};
// card na coluna "c", sem requisito em nenhuma coluna: todas as outras (menos a entrada) são "mover à mão"
const CARD: EntradaCorvo = {
  isEdit: true, enviada: true, lancado: false, isComprado: false,
  kanban: {
    kanbanCfg: cfgCorvo({ kanban_requisitos: {} }), cond: {}, condProntas: true, modeloKanban: modeloDoCaso({ cfg: {}, status: "c" }),
    statusEfetivo: "c", derivacao: null, refNaEtapa: false, transicoes: {},
    statusPlanejamento: null, obrig: OBRIG_VAZIA, obrigPronto: true, obrigErro: false,
  },
  pendenciasEnvio: [], enviarBloqueios: [], lancarBloqueios: [], mostraEnviarExplosao: false,
  canEdit: () => true, canView: () => true, otb: true, travas: LIVRE, refJaGravada: false,
  modeloId: "m1", campoFocado: null, salvouEm: 0, ativo: true,
};

let api: CorvoApi;
let root: Root | null = null;
let el: HTMLElement | null = null;
let qc: QueryClient;

function Harness({ p }: { p: EntradaCorvo }) {
  api = useCorvo(p);
  return null;
}
async function montar(p: EntradaCorvo) {
  el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
  await act(async () => { root!.render(createElement(QueryClientProvider, { client: qc }, createElement(Harness, { p }))); });
}
/** A preferência "volta": o que foi gravado chega ao hook (o que o cache do React Query faz um render depois). */
const entregar = async () => { await act(async () => { entregas.splice(0).forEach((f) => f()); }); };

beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  rpcMock.mockReset();
  rpcMock.mockResolvedValue({ data: {}, error: null });
  entregas.length = 0;
});
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  el?.remove();
  root = null; el = null;
  document.body.textContent = "";
  qc.clear();
});

describe("S-3 — o destino escolhido vale na hora", () => {
  it("escolher: no mesmo instante o estado e a fala já são os do destino escolhido, antes de a preferência voltar", async () => {
    await montar(CARD);
    expect(api.estado.destinoEscolhido).toBeNull();
    expect(api.fala.precisaEscolher).toBe(true);
    await act(async () => { api.escolherDestino("b"); });
    expect(entregas).toHaveLength(1); // a preferência ainda não voltou
    expect(api.estado.destinoEscolhido).toBe("b");
    expect(api.fala.precisaEscolher).toBe(false);
    await entregar();
    expect(api.estado.destinoEscolhido).toBe("b"); // a preferência chegou: o mesmo destino, sem piscar
  });

  it("trocar de um destino para outro: a janela nunca volta ao anterior no intervalo", async () => {
    await montar(CARD);
    await act(async () => { api.escolherDestino("b"); });
    await entregar();
    expect(api.estado.destinoEscolhido).toBe("b");
    await act(async () => { api.escolherDestino("d"); });
    expect(api.estado.destinoEscolhido).toBe("d"); // antes: ainda "b" até a preferência voltar
    await entregar();
    expect(api.estado.destinoEscolhido).toBe("d");
  });

  it("A → B → A: voltar ao destino de antes também vale na hora (com a preferência voltando entre as escolhas e sem voltar)", async () => {
    await montar(CARD);
    await act(async () => { api.escolherDestino("b"); });
    await entregar();
    await act(async () => { api.escolherDestino("d"); });
    await entregar();
    expect(api.estado.destinoEscolhido).toBe("d");
    await act(async () => { api.escolherDestino("b"); });
    expect(api.estado.destinoEscolhido).toBe("b"); // antes de a preferência voltar: nada de "d"
    await entregar();
    expect(api.estado.destinoEscolhido).toBe("b");
    // sem a preferência voltar entre as escolhas: A → B → A seguidos, vale a última
    await act(async () => { api.escolherDestino("d"); });
    await act(async () => { api.escolherDestino("b"); });
    expect(api.estado.destinoEscolhido).toBe("b");
    await entregar();
    expect(api.estado.destinoEscolhido).toBe("b");
  });

  it("voltar ao automático (`escolherDestino(null)`): a escolha some na hora e o corvo volta a PERGUNTAR; a preferência que volta depois não a traz de volta", async () => {
    await montar(CARD);
    await act(async () => { api.escolherDestino("b"); });
    await entregar();
    expect(api.estado.destinoEscolhido).toBe("b");
    expect(api.fala.precisaEscolher).toBe(false);
    await act(async () => { api.escolherDestino(null); });
    expect(api.estado.destinoEscolhido).toBeNull(); // antes: "b" até a preferência voltar
    expect(api.fala.precisaEscolher).toBe(true);
    await entregar();
    expect(api.estado.destinoEscolhido).toBeNull();
    expect(api.fala.precisaEscolher).toBe(true);
  });

  it("duas escolhas seguidas antes de a preferência voltar: a segunda parte da primeira (nenhuma se perde) e a gravada é a última", async () => {
    await montar(CARD);
    await act(async () => { api.escolherDestino("b"); });
    await act(async () => { api.escolherDestino("d"); });
    expect(api.estado.destinoEscolhido).toBe("d");
    expect(entregas).toHaveLength(2);
    await entregar(); // entrega as duas, na ordem: fica a última
    expect(api.estado.destinoEscolhido).toBe("d");
  });

  it("se a preferência volta DIFERENTE (outra aba, outro aparelho), ela é quem vale — o de hoje", async () => {
    await montar(CARD);
    await act(async () => { api.escolherDestino("b"); });
    expect(api.estado.destinoEscolhido).toBe("b");
    await act(async () => { pref.poeDeFora(["m1|d|c"]); }); // chega do banco: este card, na mesma coluna, no destino "d"
    expect(api.estado.destinoEscolhido).toBe("d");
    await entregar(); // a gravação antiga chega depois: a preferência dela (b) vale de novo, como sempre valeu
    expect(api.estado.destinoEscolhido).toBe("b");
  });

  it("se a gravação FALHAR (a preferência nunca volta), a escolha segue valendo nesta sessão, como o cache do React Query faz hoje", async () => {
    await montar(CARD);
    await act(async () => { api.escolherDestino("b"); });
    entregas.length = 0; // nada chega
    await act(async () => { await Promise.resolve(); });
    expect(api.estado.destinoEscolhido).toBe("b");
  });

  it("outro card (modeloId diferente): a escolha de um não vale no outro", async () => {
    await montar(CARD);
    await act(async () => { api.escolherDestino("b"); });
    await act(async () => { root!.render(createElement(QueryClientProvider, { client: qc }, createElement(Harness, { p: { ...CARD, modeloId: "m2" } }))); });
    expect(api.estado.destinoEscolhido).toBeNull();
  });

  it("o card mudou de coluna: a escolha de antes não vale (a regra [RF-4] segue a mesma)", async () => {
    await montar(CARD);
    await act(async () => { api.escolherDestino("b"); });
    expect(api.estado.destinoEscolhido).toBe("b");
    const outraColuna: EntradaCorvo = { ...CARD, kanban: { ...CARD.kanban, statusEfetivo: "a", modeloKanban: modeloDoCaso({ cfg: {}, status: "a" }) } };
    await act(async () => { root!.render(createElement(QueryClientProvider, { client: qc }, createElement(Harness, { p: outraColuna }))); });
    expect(api.estado.destinoEscolhido).toBeNull();
  });
});
