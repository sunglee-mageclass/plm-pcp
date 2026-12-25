// @vitest-environment happy-dom
/**
 * corvo T5 — os EFEITOS do hook `useCorvo` (o que só aparece com o hook montado e o relógio andando): balão ao abrir, balão segurado enquanto a pessoa
 * digita, fala depois do Salvar, RPC "quem pode" falhando. O hook real e o `CorvoMascote` real; só o Supabase e as prefs de tela são falsos.
 *
 *   I-2  o balão nunca volta com texto velho depois de o campo soltar (refaz a conta ao soltar);
 *   M1   a fala depois do Salvar espera o card, a ficha e as condições serem relidos — e só depois de "assentar";
 *   M2   a fala de abertura espera a lista da Explosão chegar (e fica calada se ela deu erro);
 *   M4   os nomes da RPC não piscam quando a chave muda e nunca vêm de outro card;
 *   RPC  falhar (ex.: banco sem a migration) não derruba nem inventa nomes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const { rpcMock } = vi.hoisted(() => ({ rpcMock: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpcMock(...a) } }));
// as prefs por usuário viram estado local; o destino do card "m1" já vem escolhido ("d", estando na coluna "c")
vi.mock("@/hooks/useUiPrefs", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  return { useUserPref: (_t: string, _s: string, key: string, inicial: string[]) => React.useState<string[]>(key === "destinos" ? ["m1|d|c"] : inicial) };
});

import { useCorvo, ASSENTAR_MS, type CorvoApi, type EntradaCorvo } from "@/components/planejamento/planejamento-detail/corvo/useCorvo";
import { CorvoMascote, BALAO_MS } from "@/components/planejamento/planejamento-detail/corvo/CorvoMascote";
import { fraseItem } from "@/lib/corvo/fala";
import type { TravasSheet } from "@/lib/corvo/permissao";
import { cfgCorvo, modeloDoCaso } from "../fixtures/corvo-destinos-casos";
import { OBRIG_VAZIA } from "@/lib/obrigatorios/gate";

const LIVRE: TravasSheet = {
  sheetSomenteLeitura: false, planBloqueado: false, devBloqueado: false, compartilhadoBloqueado: false, podeEditarDev: true,
  enviadoCad: false, reprovado: false, custoFechado: false, varejoFechado: false, travaIntegracao: new Set<string>(),
};
const KANBAN_EM_C: EntradaCorvo["kanban"] = {
  kanbanCfg: cfgCorvo({ kanban_requisitos: {} }), cond: {}, condProntas: true, modeloKanban: modeloDoCaso({ cfg: {}, status: "c" }),
  statusEfetivo: "c", derivacao: null, refNaEtapa: false, transicoes: {},
  statusPlanejamento: null, obrig: OBRIG_VAZIA, obrigPronto: true, obrigErro: false,
};
const KANBAN_BASE: EntradaCorvo["kanban"] = { ...KANBAN_EM_C, statusEfetivo: "entrada", modeloKanban: modeloDoCaso({ cfg: {}, status: "entrada" }) };

/** Card ainda sem a Ordem enviada: a fala é a da Ordem (2 faltas) e não depende das condições do quadro. */
const ORDEM: EntradaCorvo = {
  isEdit: true, enviada: false, lancado: false, kanban: KANBAN_BASE, isComprado: false,
  pendenciasEnvio: [], enviarBloqueios: ["Defina o Status", "Defina a Coleção"], lancarBloqueios: [], mostraEnviarExplosao: false,
  canEdit: () => true, canView: () => true, otb: true, travas: LIVRE, refJaGravada: false,
  modeloId: "m1", campoFocado: null, salvouEm: 0, ativo: true,
};
/** Card no quadro (coluna "c", destino "d" escolhido) com o passo da Explosão aberto. */
const EXPLOSAO: EntradaCorvo = { ...ORDEM, enviada: true, kanban: KANBAN_EM_C, enviarBloqueios: [], mostraEnviarExplosao: true };

// ───────────────────────────────────────────── montagem ─────────────────────────────────────────────
let api: CorvoApi;
let root: Root | null = null;
let el: HTMLElement | null = null;
let qc: QueryClient;

function Harness({ p }: { p: EntradaCorvo }) {
  const c = useCorvo(p);
  api = c;
  return createElement(CorvoMascote, {
    contador: c.fala.contador, balao: c.balaoVisivel, silenciado: c.silenciado, lugar: "fora", onAbrir: c.abrirJanela, onBalaoFechado: c.fecharBalao,
    segurarBalao: c.segurarBalao, conferencia: c.fala.conferencia,
  } as any);
}
const quadro = (p: EntradaCorvo): ReactNode => createElement(QueryClientProvider, { client: qc }, createElement(Harness, { p }));
async function montar(p: EntradaCorvo) {
  el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
  await act(async () => { root!.render(quadro(p)); });
}
const remontar = async (p: EntradaCorvo) => { await act(async () => { root!.render(quadro(p)); }); };
const avancar = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const balao = () => document.querySelector('[data-testid="corvo-balao"]')?.textContent ?? null;
const contador = () => document.querySelector('[data-testid="corvo-contador"]')?.textContent ?? null;

beforeEach(() => {
  vi.useFakeTimers();
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  rpcMock.mockReset();
  rpcMock.mockResolvedValue({ data: {}, error: null });
});
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  el?.remove();
  root = null; el = null;
  document.body.textContent = "";
  qc.clear();
  vi.useRealTimers();
});

// ═════════════════════════════════════════════ abrir ═════════════════════════════════════════════
describe("abrir o card — o balão da abertura", () => {
  it("fala 1× ao abrir, some sozinho em BALAO_MS e NÃO volta num re-render comum", async () => {
    await montar(ORDEM);
    expect(balao()).toMatch(/^Faltam 2 para /);
    expect(contador()).toBe("2");
    await avancar(BALAO_MS + 50);
    expect(balao()).toBeNull();
    await remontar({ ...ORDEM }); // o Sheet re-renderiza: nada de falar de novo
    await avancar(2000);
    expect(balao()).toBeNull();
  });

  it("não fala antes de o corvo estar `ativo` (card ainda semeando); fala quando fica", async () => {
    await montar({ ...ORDEM, ativo: false });
    await avancar(2000);
    expect(balao()).toBeNull();
    await remontar({ ...ORDEM, ativo: true });
    expect(balao()).toMatch(/^Faltam 2 para /);
  });
});

// ═════════════════════════════════════════════ Menor 2 ═════════════════════════════════════════════
describe("Menor 2 — a abertura espera a lista da Explosão", () => {
  const FALTA = [{ label: "Tecido 1", secao: "tecidos" }];

  it("enquanto a lista da Explosão carrega: nenhum balão e nenhum número; quando chega, o balão já cita a Explosão", async () => {
    await montar({ ...EXPLOSAO, fonteExplosao: "conferindo", pendenciasEnvio: [] });
    await avancar(2000);
    expect(balao()).toBeNull();
    expect(contador()).toBeNull();
    expect(api.fala.conferencia).toBe("conferindo");
    await remontar({ ...EXPLOSAO, fonteExplosao: "pronta", pendenciasEnvio: FALTA });
    expect(balao()).toMatch(/^Falta 1 para enviar à Explosão/);
    expect(contador()).toBe("1");
  });

  it("a lista deu ERRO: fica calado e diz 'falhou' (não espera para sempre nem diz 'Pronto!'); se ela volta, fala", async () => {
    await montar({ ...EXPLOSAO, fonteExplosao: "falhou", pendenciasEnvio: [] });
    await avancar(5000);
    expect(balao()).toBeNull();
    expect(api.fala.conferencia).toBe("falhou");
    expect(api.fala.pronto).toBeNull();
    expect(api.fala.contador).toBe(0);
    await remontar({ ...EXPLOSAO, fonteExplosao: "pronta", pendenciasEnvio: FALTA });
    expect(balao()).toMatch(/^Falta 1 para enviar à Explosão/);
  });

  it("sem ver o Desenvolvimento: fala só do que sabe, e nunca 'Pronto!'", async () => {
    await montar({ ...EXPLOSAO, fonteExplosao: "sem_acesso", fichaVisivel: false, pendenciasEnvio: [] });
    await avancar(2000);
    expect(api.fala.conferencia).toBe("parcial");
    expect(api.fala.pronto).toBeNull();
    expect(balao()).toBeNull();
  });
});

// ═════════════════════════════════════════════ I-2 ═════════════════════════════════════════════
describe("I-2 — o balão segurado nunca volta com texto velho", () => {
  it("o campo toma o foco: o balão some; ao soltar, sem nada mudar, ele volta com o texto de AGORA (a pessoa ainda não o tinha lido)", async () => {
    await montar(ORDEM);
    expect(balao()).toMatch(/^Faltam 2 para /);
    await remontar({ ...ORDEM, campoFocado: "nome" });
    expect(balao()).toBeNull();
    await avancar(BALAO_MS * 2); // o relógio do balão só roda à vista: segurado, ele não expira em silêncio
    await remontar({ ...ORDEM, campoFocado: null });
    expect(balao()).toMatch(/^Faltam 2 para /);
  });

  it("a pessoa preenche um item enquanto digita: ao soltar o balão traz o texto NOVO, não o velho", async () => {
    await montar(ORDEM);
    expect(balao()).toMatch(/^Faltam 2 para /);
    await remontar({ ...ORDEM, campoFocado: "nome" });
    await remontar({ ...ORDEM, campoFocado: "nome", enviarBloqueios: ["Defina a Coleção"] });
    expect(balao()).toBeNull();
    await remontar({ ...ORDEM, campoFocado: null, enviarBloqueios: ["Defina a Coleção"] });
    expect(balao()).toMatch(/^Falta 1 para .*Defina a Coleção/);
    expect(balao()).not.toMatch(/Defina o Status/);
  });

  it("a pessoa resolve TUDO enquanto digita: ao soltar não volta balão nenhum", async () => {
    await montar(ORDEM);
    await remontar({ ...ORDEM, campoFocado: "nome" });
    await remontar({ ...ORDEM, campoFocado: null, enviarBloqueios: [] });
    expect(balao()).toBeNull();
    expect(contador()).toBeNull();
  });

  it("o balão que a pessoa JÁ leu (expirou) não volta quando ela entra e sai de um campo", async () => {
    await montar(ORDEM);
    await avancar(BALAO_MS + 50);
    expect(balao()).toBeNull();
    await remontar({ ...ORDEM, campoFocado: "nome" });
    await remontar({ ...ORDEM, campoFocado: null });
    expect(balao()).toBeNull();
  });

  it("uma fala que chega com o campo em foco (Salvar digitando) espera e sai ao soltar, com o texto do momento", async () => {
    await montar(ORDEM);
    await avancar(BALAO_MS + 50);
    await remontar({ ...ORDEM, campoFocado: "nome", salvouEm: 1, enviarBloqueios: ["Defina a Coleção"] });
    await avancar(ASSENTAR_MS + 500);
    expect(balao()).toBeNull();
    await remontar({ ...ORDEM, campoFocado: null, salvouEm: 1, enviarBloqueios: ["Defina a Coleção"] });
    expect(balao()).toMatch(/^Falta 1 para .*Defina a Coleção/);
  });
});

describe("I-2 — o aviso da REF que chega com o campo em foco não se perde", () => {
  it("a REF fica escrevível enquanto a pessoa digita: o aviso sai ao soltar o campo", async () => {
    const semRef = { ...EXPLOSAO, mostraEnviarExplosao: false, kanban: { ...KANBAN_EM_C, refNaEtapa: false } };
    await montar(semRef);
    expect(balao()).toMatch(/^Pronto!/);
    await avancar(BALAO_MS + 50);
    expect(balao()).toBeNull();
    await remontar({ ...semRef, campoFocado: "nome" });
    await remontar({ ...semRef, campoFocado: "nome", kanban: { ...KANBAN_EM_C, refNaEtapa: true } });
    await avancar(500);
    expect(balao()).toBeNull(); // digitando: espera
    await remontar({ ...semRef, campoFocado: null, kanban: { ...KANBAN_EM_C, refNaEtapa: true } });
    expect(balao()).toBe("Agora é hora de escrever a REF.");
  });

  it("e se a REF foi escrita enquanto isso, o aviso não sai", async () => {
    const semRef = { ...EXPLOSAO, mostraEnviarExplosao: false, kanban: { ...KANBAN_EM_C, refNaEtapa: false } };
    await montar(semRef);
    await avancar(BALAO_MS + 50);
    await remontar({ ...semRef, campoFocado: "nome" });
    await remontar({ ...semRef, campoFocado: "nome", kanban: { ...KANBAN_EM_C, refNaEtapa: true } });
    await remontar({ ...semRef, campoFocado: null, refJaGravada: true, kanban: { ...KANBAN_EM_C, refNaEtapa: true } });
    expect(balao()).toBeNull();
  });
});

// ═════════════════════════════════════════════ Menor 1 ═════════════════════════════════════════════
describe("Menor 1 — depois do Salvar o corvo espera tudo ser relido e assentar", () => {
  const aberto = async () => { await montar(ORDEM); await avancar(BALAO_MS + 50); expect(balao()).toBeNull(); };
  const UMA = ["Defina a Coleção"];

  it("sem nenhuma releitura à vista: fala depois de ASSENTAR_MS, e só se o número mudou", async () => {
    await aberto();
    await remontar({ ...ORDEM, salvouEm: 1, enviarBloqueios: UMA });
    await avancar(ASSENTAR_MS - 10);
    expect(balao()).toBeNull();
    await avancar(20);
    expect(balao()).toMatch(/^Falta 1 para .*Defina a Coleção/);
  });

  it("o número não mudou: o Salvar não faz o corvo falar de novo", async () => {
    await aberto();
    await remontar({ ...ORDEM, salvouEm: 1 });
    await avancar(ASSENTAR_MS * 3);
    expect(balao()).toBeNull();
  });

  it("o card e a ficha ainda sendo relidos (`relendo`): espera; ao terminar ainda 'assenta' antes de falar", async () => {
    await aberto();
    await remontar({ ...ORDEM, salvouEm: 1, enviarBloqueios: UMA, relendo: true });
    await avancar(5000);
    expect(balao()).toBeNull(); // enquanto relê, nada
    await remontar({ ...ORDEM, salvouEm: 1, enviarBloqueios: UMA, relendo: false });
    expect(balao()).toBeNull(); // acabou de ler: ainda não falou (outra leitura pode vir logo atrás)
    await avancar(500);
    expect(balao()).toMatch(/^Falta 1 para /);
  });

  it("leituras ESCALONADAS (card, depois ficha, depois condições): uma nova leitura reinicia a espera e o corvo fala uma só vez, no fim", async () => {
    await aberto();
    await remontar({ ...ORDEM, salvouEm: 1, enviarBloqueios: UMA, relendo: true });
    await remontar({ ...ORDEM, salvouEm: 1, enviarBloqueios: UMA, relendo: false });
    await avancar(200);
    expect(balao()).toBeNull();
    await remontar({ ...ORDEM, salvouEm: 1, enviarBloqueios: UMA, relendo: true }); // a ficha começa a reler no meio da espera
    await avancar(1000);
    expect(balao()).toBeNull();
    await remontar({ ...ORDEM, salvouEm: 1, enviarBloqueios: UMA, relendo: false });
    await avancar(200);
    expect(balao()).toBeNull();
    await avancar(400);
    expect(balao()).toMatch(/^Falta 1 para /);
    await avancar(BALAO_MS + 50);
    expect(balao()).toBeNull();
    await avancar(5000);
    expect(balao()).toBeNull(); // uma vez só
  });

  it("as condições do quadro (`plan-kanban-cond`) sendo relidas também seguram a fala", async () => {
    await aberto();
    let soltar: (v: unknown) => void = () => {};
    const leitura = new Promise((r) => { soltar = r; });
    await act(async () => { void qc.fetchQuery({ queryKey: ["plan-kanban-cond", "m1"], queryFn: () => leitura }); });
    await remontar({ ...ORDEM, salvouEm: 1, enviarBloqueios: UMA });
    await avancar(5000);
    expect(balao()).toBeNull();
    await act(async () => { soltar({}); });
    await avancar(500);
    expect(balao()).toMatch(/^Falta 1 para /);
  });
});

// ═════════════════════════════════════════════ RPC "quem pode" ═════════════════════════════════════════════
describe("RPC 'quem pode' — falhar não quebra e não inventa nomes", () => {
  const SEM_PERMISSAO: EntradaCorvo = { ...ORDEM, canEdit: () => false };

  it("a RPC falha (banco sem a migration): o corvo fala normalmente, sem nomes", async () => {
    rpcMock.mockResolvedValue({ data: null, error: { message: "function corvo_quem_pode does not exist" } });
    await montar(SEM_PERMISSAO);
    await avancar(100);
    expect(rpcMock).toHaveBeenCalledTimes(1); // uma só pergunta, sem repetir (retry desligado)
    expect(balao()).toMatch(/^Faltam 2 para /);
    expect(api.estado.ordem.map((i) => i.situacao)).toEqual(["sem_permissao", "sem_permissao"]);
    expect(api.estado.ordem.every((i) => i.quemPode.length === 0)).toBe(true);
  });

  it("a RPC joga uma exceção de rede: idem", async () => {
    rpcMock.mockRejectedValue(new Error("rede"));
    await montar(SEM_PERMISSAO);
    await avancar(100);
    expect(balao()).toMatch(/^Faltam 2 para /);
    expect(api.estado.ordem.every((i) => i.quemPode.length === 0)).toBe(true);
  });

  describe("S-1 — enquanto a consulta não respondeu (ou falhou) o corvo não afirma 'ninguém pode'", () => {
    const CURTA = "Você não tem permissão para esse campo.";
    const VAZIA = "Você não tem permissão para esse campo. Peça a um administrador da loja.";

    it("1ª consulta ainda no ar: frase curta; chega a resposta VAZIA de verdade: a frase do administrador da loja", async () => {
      let responder: (v: unknown) => void = () => {};
      rpcMock.mockReturnValueOnce(new Promise((r) => { responder = r; }));
      await montar(SEM_PERMISSAO);
      await avancar(50);
      expect(api.estado.ordem.map(fraseItem)).toEqual([CURTA, CURTA]);
      await act(async () => { responder({ data: {}, error: null }); });
      await avancar(50);
      expect(api.estado.ordem.map(fraseItem)).toEqual([VAZIA, VAZIA]);
    });

    it("a consulta FALHA (erro do banco ou da rede): a frase curta, nunca a do administrador", async () => {
      rpcMock.mockResolvedValue({ data: null, error: { message: "function corvo_quem_pode does not exist" } });
      await montar(SEM_PERMISSAO);
      await avancar(100);
      expect(api.estado.ordem.map(fraseItem)).toEqual([CURTA, CURTA]);
      rpcMock.mockRejectedValue(new Error("rede"));
      qc.clear();
      await remontar({ ...SEM_PERMISSAO, modeloId: "m9" });
      await avancar(100);
      expect(api.estado.ordem.map(fraseItem)).toEqual([CURTA, CURTA]);
    });

    it("chaves NOVAS (trocou de destino) sem resposta ainda: as novas dizem a frase curta e as de antes seguem com os nomes; a resposta completa as acerta", async () => {
      const EXPL = (pend: Array<{ label: string; secao: string }>): EntradaCorvo => ({
        ...EXPLOSAO, canEdit: () => false, fonteExplosao: "pronta", pendenciasEnvio: pend,
      });
      const INFO = { label: "Nome", secao: "info" };
      const TEC = { label: "Tecido 1", secao: "tecidos" };
      rpcMock.mockResolvedValueOnce({ data: { __sheet_compartilhado: ["Ana"] }, error: null });
      await montar(EXPL([INFO]));
      await avancar(50);
      expect(fraseItem(api.estado.explosao[0])).toBe("Você não tem permissão para esse campo, mas Ana tem, pede para a Ana!");

      let responder: (v: unknown) => void = () => {};
      rpcMock.mockReturnValueOnce(new Promise((r) => { responder = r; }));
      await remontar(EXPL([INFO, TEC]));
      await avancar(50);
      expect(fraseItem(api.estado.explosao[0])).toBe("Você não tem permissão para esse campo, mas Ana tem, pede para a Ana!"); // não piscou
      expect(fraseItem(api.estado.explosao[1])).toBe(CURTA); // a chave nova ainda não tem resposta: nada de "peça a um administrador"
      await act(async () => { responder({ data: { __sheet_compartilhado: ["Ana"], __sheet_dev: [] }, error: null }); });
      await avancar(50);
      expect(fraseItem(api.estado.explosao[1])).toBe(VAZIA); // respondeu: ninguém além do administrador
    });
  });

  it("a RPC responde: os nomes entram nos itens", async () => {
    rpcMock.mockResolvedValue({ data: { __sheet_plan: ["Ana"] }, error: null });
    await montar(SEM_PERMISSAO);
    await avancar(100);
    expect(api.estado.ordem[0].quemPode).toEqual(["Ana"]);
  });

  describe("Menor 4 — os nomes não piscam quando a chave da pergunta muda, e nunca vêm de outro card", () => {
    const EXPL = (pend: Array<{ label: string; secao: string }>, modeloId = "m1"): EntradaCorvo => ({
      ...EXPLOSAO, modeloId, canEdit: () => false, fonteExplosao: "pronta", pendenciasEnvio: pend,
    });
    const INFO = { label: "Nome", secao: "info" };
    const TEC = { label: "Tecido 1", secao: "tecidos" };

    it("muda o conjunto de chaves e a resposta nova ainda não chegou: os nomes de antes ficam; depois entram os novos", async () => {
      rpcMock.mockResolvedValueOnce({ data: { __sheet_compartilhado: ["Ana"] }, error: null });
      await montar(EXPL([INFO]));
      await avancar(50);
      expect(api.estado.explosao[0].quemPode).toEqual(["Ana"]);

      let responder: (v: unknown) => void = () => {};
      rpcMock.mockReturnValueOnce(new Promise((r) => { responder = r; }));
      await remontar(EXPL([INFO, TEC])); // a lista de chaves cresceu: pergunta nova, ainda sem resposta
      await avancar(50);
      expect(api.estado.explosao[0].quemPode).toEqual(["Ana"]); // não piscou
      await act(async () => { responder({ data: { __sheet_compartilhado: ["Ana"], __sheet_dev: ["Beto"] }, error: null }); });
      await avancar(50);
      expect(api.estado.explosao[1].quemPode).toEqual(["Beto"]);
    });

    it("trocou de CARD: os nomes do outro card somem na hora, em vez de ficar até a resposta chegar", async () => {
      rpcMock.mockResolvedValueOnce({ data: { __sheet_compartilhado: ["Ana"] }, error: null });
      await montar(EXPL([INFO]));
      await avancar(50);
      expect(api.estado.explosao[0].quemPode).toEqual(["Ana"]);

      rpcMock.mockReturnValueOnce(new Promise(() => {})); // a resposta do outro card nunca chega neste teste
      await remontar(EXPL([INFO], "m2"));
      await avancar(50);
      expect(api.estado.explosao[0].quemPode).toEqual([]);
    });
  });
});

// ═════════════════════════════════════════════ silenciar / janela ═════════════════════════════════════════════
describe("silenciar e abrir a janela cancelam a fala que estava esperando", () => {
  it("abrir a janela com o balão à vista tira o balão e ele não volta ao soltar um campo", async () => {
    await montar(ORDEM);
    expect(balao()).not.toBeNull();
    await act(async () => { api.abrirJanela(); });
    expect(balao()).toBeNull();
    await remontar({ ...ORDEM, campoFocado: "nome" });
    await remontar({ ...ORDEM, campoFocado: null });
    expect(balao()).toBeNull();
  });
});
