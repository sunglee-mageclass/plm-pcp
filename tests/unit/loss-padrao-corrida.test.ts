// @vitest-environment happy-dom
// loss-geral T9 (correção pós-relatório) — o "% Loss padrão" que ainda NÃO chegou nunca vira 0 calado onde a linha nasce sem a pessoa ver.
//   1. "+ Novo": a semente dos insumos padrão espera o padrão RESOLVER (carregado OU erro). Erro = semeia com 0 como hoje, sem travar. Rascunho que a
//      pessoa já mexeu NUNCA é sobrescrito.
//   2. "Criar vários cards": o lote espera o padrão resolver; padrão desconhecido (erro) = OMITE `loss_percent` (o servidor aplica o padrão da loja);
//      padrão conhecido (inclusive 0) = manda o número (o servidor respeita).
//   3. Salvar do card novo: o passo dos tecidos iniciais ESPERA a leitura (garantir) em vez de gravar 0 com o padrão ainda carregando.
//   4. `useLossPadraoEstado`: distingue "carregando" de "sem padrão" e de "erro"; `garantir()` espera e nunca lança.
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const H = vi.hoisted(() => ({
  loss: { resposta: (() => new Promise(() => {})) as () => Promise<any>, chamadas: 0 },
  insumos: { raw: [] as unknown, etiquetas: [] as any[] },
  rpc: vi.fn((..._a: any[]) => Promise.resolve({ data: null, error: null })),
}));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));
vi.mock("@/integrations/supabase/client", () => {
  const cadeia = (tabela: string): any => {
    let cols = "";
    const c: any = {
      select: (s: string) => { cols = s; return c; },
      eq: () => c,
      order: () => c,
      maybeSingle: () => {
        if (tabela === "tenant_config" && cols === "loss_padrao") { H.loss.chamadas += 1; return H.loss.resposta(); }
        return Promise.resolve({ data: { insumos_padrao: H.insumos.raw }, error: null });
      },
      then: (ok: any, ko: any) => Promise.resolve({ data: H.insumos.etiquetas, error: null }).then(ok, ko),
    };
    return c;
  };
  return { supabase: { from: (t: string) => cadeia(t), rpc: (...a: any[]) => H.rpc(...a) } };
});
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() } }));

import { useLossPadraoEstado, type EstadoLossPadrao } from "@/hooks/useLossPadrao";
import { useInsumosNovosRascunho } from "@/components/planejamento/planejamento-detail/useInsumosPadrao";
import { aplicarInsumosPadraoEmLote, validarInsumosRascunho } from "@/lib/insumos-iniciais";
import { comTeto, lossParaOSalvar, TETO_LEITURA_PADRAO_MS } from "@/lib/loss-padrao-nascimento";
import { gravarTecidosIniciaisComPadrao } from "@/components/planejamento/planejamento-detail/ficha/persistir-bom";
import type { ModeloEtiquetaRow } from "@/components/desenvolvimento/modelo-detail/types";
import { IP_IDS } from "../fixtures/insumos-padrao-casos";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const { E1, C1 } = IP_IDS;
const ler = (p: string) => readFileSync(process.cwd() + "/" + p, "utf8");

function adiado<T>() {
  let ok!: (v: T) => void;
  const p = new Promise<T>((r) => { ok = r; });
  return { p, ok };
}
const ate = async (cond: () => boolean, ms = 3000) => {
  const t0 = Date.now();
  while (!cond() && Date.now() - t0 < ms) await act(async () => { await new Promise((r) => setTimeout(r, 25)); });
};
const assentar = () => act(async () => { await new Promise((r) => setTimeout(r, 40)); });
const novoQc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

let root: Root | null = null;
let el: HTMLElement | null = null;
async function render(qc: QueryClient, ui: any) {
  if (!root) {
    el = document.createElement("div");
    document.body.appendChild(el);
    root = createRoot(el);
  }
  await act(async () => { root!.render(h(QueryClientProvider, { client: qc }, ui)); });
}
beforeEach(() => {
  H.loss.chamadas = 0;
  H.loss.resposta = () => new Promise(() => {});
  H.insumos.raw = [];
  H.insumos.etiquetas = [];
  H.rpc.mockClear();
});
afterEach(() => {
  act(() => { root?.unmount(); });
  el?.remove();
  root = null;
  el = null;
});

// ── 1. useLossPadraoEstado ────────────────────────────────────────────────────────────────────────────────────────────
describe("useLossPadraoEstado — distingue carregando × sem padrão × erro; garantir() espera e nunca lança", () => {
  const vista: { atual: EstadoLossPadrao | null } = { atual: null };
  function Sonda() { vista.atual = useLossPadraoEstado(); return null; }

  it("carregando: valor indefinido E resolvido=false (≠ 'sem padrão'); depois de chegar com 5: valor 5, resolvido=true", async () => {
    const d = adiado<any>();
    H.loss.resposta = () => d.p;
    await render(novoQc(), h(Sonda));
    await assentar();
    expect(vista.atual).toMatchObject({ valor: undefined, resolvido: false, erro: false });
    d.ok({ data: { loss_padrao: 5 }, error: null });
    await ate(() => vista.atual!.resolvido);
    expect(vista.atual).toMatchObject({ valor: 5, resolvido: true, erro: false });
  });

  it("loja SEM padrão (coluna NULL): valor 0 e resolvido=true — 'não há padrão' é uma resposta, não 'carregando'", async () => {
    H.loss.resposta = () => Promise.resolve({ data: { loss_padrao: null }, error: null });
    await render(novoQc(), h(Sonda));
    await ate(() => vista.atual!.resolvido);
    expect(vista.atual).toMatchObject({ valor: 0, resolvido: true, erro: false });
  });

  it("erro na leitura: resolvido=true (para de esperar), erro=true, valor indefinido (a linha nasce 0 como hoje) — e em ~1 s, não em ~7 s", async () => {
    H.loss.resposta = () => Promise.resolve({ data: null, error: { message: "rede" } });
    await render(novoQc(), h(Sonda));
    const t0 = Date.now();
    await ate(() => vista.atual!.resolvido, 4000);
    expect(vista.atual).toMatchObject({ valor: undefined, resolvido: true, erro: true });
    expect(Date.now() - t0).toBeLessThan(3500);
  });

  it("garantir() com a leitura em andamento ESPERA a mesma leitura e devolve o padrão (1 só ida ao banco)", async () => {
    const d = adiado<any>();
    H.loss.resposta = () => d.p;
    await render(novoQc(), h(Sonda));
    await assentar();
    let valor: number | undefined | "pendente" = "pendente";
    const espera = vista.atual!.garantir().then((v) => { valor = v; });
    await assentar();
    expect(valor).toBe("pendente"); // ainda esperando
    d.ok({ data: { loss_padrao: 7 }, error: null });
    await act(async () => { await espera; });
    expect(valor).toBe(7);
    expect(H.loss.chamadas).toBe(1);
  });

  it("garantir() com erro NÃO lança: devolve undefined (o Salvar segue)", async () => {
    H.loss.resposta = () => Promise.resolve({ data: null, error: { message: "rede" } });
    await render(novoQc(), h(Sonda));
    let valor: number | undefined | "pendente" = "pendente";
    await act(async () => { valor = await vista.atual!.garantir(); });
    expect(valor).toBeUndefined();
  });
});

// ── 2. semente do "+ Novo" espera o padrão ────────────────────────────────────────────────────────────────────────────
describe("'+ Novo' — a semente dos insumos padrão espera o % Loss padrão resolver", () => {
  type Loss = { valor: number | undefined; resolvido: boolean };
  const vista: { atual: ReturnType<typeof useInsumosNovosRascunho> | null } = { atual: null };
  function Sonda({ loss }: { loss?: Loss }) { vista.atual = useInsumosNovosRascunho(true, loss); return null; }
  const etq = { id: E1, nome: "ETQ", formato_tamanho: "nenhum", preco: 2, tamanho_vinculado: null, variantes_etiqueta: [] };
  beforeEach(() => {
    H.insumos.raw = [{ etiqueta_id: E1, cor_id: null, consumo: 1 }];
    H.insumos.etiquetas = [etq];
  });

  it("padrão chega DEPOIS dos insumos: nada é semeado (nem 0 calado); a seção segue 'carregando' (Salvar travado); chegou 5 → semeia com 5", async () => {
    const qc = novoQc();
    await render(qc, h(Sonda, { loss: { valor: undefined, resolvido: false } }));
    await assentar();
    expect(vista.atual!.padrao.carregado).toBe(true); // a lista dos insumos JÁ chegou…
    expect(vista.atual!.semeado).toBe(false); // …mas o rascunho espera o padrão
    expect(vista.atual!.rows).toEqual([]);
    expect(vista.atual!.padrao.carregando).toBe(true); // o editor/Salvar seguem travados (P-57): ninguém salva um rascunho meio semeado
    await render(qc, h(Sonda, { loss: { valor: 5, resolvido: true } }));
    await assentar();
    expect(vista.atual!.semeado).toBe(true);
    expect(vista.atual!.rows.map((r) => r.loss_percent)).toEqual([5]);
    expect(vista.atual!.padrao.carregando).toBe(false);
    expect(vista.atual!.dirty).toBe(false); // a semente É a base do "não salvo"
  });

  it("erro na leitura do padrão (resolvido, sem valor): semeia com 0 como hoje — não fica preso esperando", async () => {
    const qc = novoQc();
    await render(qc, h(Sonda, { loss: { valor: undefined, resolvido: false } }));
    await assentar();
    expect(vista.atual!.semeado).toBe(false);
    await render(qc, h(Sonda, { loss: { valor: undefined, resolvido: true } }));
    await assentar();
    expect(vista.atual!.semeado).toBe(true);
    expect(vista.atual!.rows.map((r) => r.loss_percent)).toEqual([0]);
    expect(vista.atual!.padrao.carregando).toBe(false);
  });

  it("loja sem padrão (resolvido com 0): semeia com 0", async () => {
    await render(novoQc(), h(Sonda, { loss: { valor: 0, resolvido: true } }));
    await assentar();
    expect(vista.atual!.rows.map((r) => r.loss_percent)).toEqual([0]);
  });

  it("rascunho que a pessoa JÁ mexeu antes da semente NUNCA é sobrescrito (a semente só fecha a semeadura)", async () => {
    const qc = novoQc();
    await render(qc, h(Sonda, { loss: { valor: undefined, resolvido: false } }));
    await assentar();
    const dela: ModeloEtiquetaRow = { etiqueta_id: E1, cor_id: C1, consumo: 3, loss_percent: 2, custo_previsto: 0 };
    await act(async () => { vista.atual!.setRows([dela]); });
    await render(qc, h(Sonda, { loss: { valor: 5, resolvido: true } }));
    await assentar();
    expect(vista.atual!.rows).toEqual([dela]);
    expect(vista.atual!.semeado).toBe(true);
    expect(vista.atual!.dirty).toBe(true);
  });

  it("sem o 2º argumento (chamada antiga) semeia assim que a lista chega, com 0 — nada muda para quem não passa o padrão", async () => {
    await render(novoQc(), h(Sonda, {}));
    await assentar();
    expect(vista.atual!.rows.map((r) => r.loss_percent)).toEqual([0]);
  });
});

// ── 3. "Criar vários cards" ───────────────────────────────────────────────────────────────────────────────────────────
describe("'Criar vários cards' — aplicarInsumosPadraoEmLote espera o padrão e, sem padrão conhecido, OMITE loss_percent", () => {
  const linhas = [{ etiqueta_id: E1, cor_id: C1, consumo: 2 }];
  const loteDe = (rpc: ReturnType<typeof vi.fn>) => rpc.mock.calls.map((c) => c[1]._linhas[0] as Record<string, unknown>);

  it("padrão desconhecido (undefined): a chave loss_percent NÃO vai (o servidor aplica o padrão); o resto da linha vai igual", async () => {
    const rpc = vi.fn().mockResolvedValue({ error: null });
    await aplicarInsumosPadraoEmLote(["a", "b"], linhas, rpc, undefined);
    expect(loteDe(rpc)).toEqual([{ etiqueta_id: E1, cor_id: C1, consumo: 2 }, { etiqueta_id: E1, cor_id: C1, consumo: 2 }]);
    for (const l of loteDe(rpc)) expect(Object.keys(l)).not.toContain("loss_percent");
    const sem4 = vi.fn().mockResolvedValue({ error: null });
    await aplicarInsumosPadraoEmLote(["a"], linhas, sem4); // sem o 4º argumento também
    expect(Object.keys(loteDe(sem4)[0])).not.toContain("loss_percent");
  });

  it("padrão conhecido: manda o número — inclusive 0 (padrão zero explícito = o servidor respeita o 0)", async () => {
    const cinco = vi.fn().mockResolvedValue({ error: null });
    await aplicarInsumosPadraoEmLote(["a"], linhas, cinco, 5);
    expect(loteDe(cinco)).toEqual([{ etiqueta_id: E1, cor_id: C1, consumo: 2, loss_percent: 5 }]);
    const zero = vi.fn().mockResolvedValue({ error: null });
    await aplicarInsumosPadraoEmLote(["a"], linhas, zero, 0);
    expect(loteDe(zero)).toEqual([{ etiqueta_id: E1, cor_id: C1, consumo: 2, loss_percent: 0 }]);
  });

  it("padrão ainda carregando (função que espera): NENHUMA chamada sai antes de resolver; chegou 5 → todos os cards recebem 5", async () => {
    const rpc = vi.fn().mockResolvedValue({ error: null });
    const d = adiado<number | undefined>();
    const feito = aplicarInsumosPadraoEmLote(["a", "b"], linhas, rpc, () => d.p);
    await new Promise((r) => setTimeout(r, 15));
    expect(rpc).not.toHaveBeenCalled();
    d.ok(5);
    const r = await feito;
    expect(r.aplicados).toBe(2);
    expect(loteDe(rpc).map((l) => l.loss_percent)).toEqual([5, 5]);
  });

  it("a leitura do padrão deu erro (função devolve undefined): aplica OMITINDO a chave, sem travar", async () => {
    const rpc = vi.fn().mockResolvedValue({ error: null });
    const r = await aplicarInsumosPadraoEmLote(["a"], linhas, rpc, async () => undefined);
    expect(r.aplicados).toBe(1);
    expect(Object.keys(loteDe(rpc)[0])).not.toContain("loss_percent");
  });

  it("nada a aplicar (sem linhas ou sem ids): nem espera a leitura do padrão", async () => {
    const rpc = vi.fn();
    const espera = vi.fn(async () => 5);
    await aplicarInsumosPadraoEmLote(["a"], [], rpc, espera);
    await aplicarInsumosPadraoEmLote([], linhas, rpc, espera);
    expect(espera).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("o contrato com o servidor está escrito: chave ausente/null = padrão da loja; número (inclusive 0) = o número (spec §4.4, migration 410000)", () => {
    const spec = ler("docs/superpowers/specs/2026-12-18-loss-planejado-e-padrao-design.md");
    expect(spec).toContain("ausente/null = padrão da loja; número (inclusive 0) = o número");
  });
});

// ── 4. Salvar do card novo ────────────────────────────────────────────────────────────────────────────────────────────
describe("Salvar do card novo — o passo dos tecidos iniciais ESPERA o padrão (não grava 0 calado)", () => {
  const blocos = () => (H.rpc.mock.calls[0]?.[1] as any)?._tecidos?.map((t: any) => t.loss_percent);

  it("padrão ainda carregando no Salvar: espera a leitura e grava os blocos com 5", async () => {
    const d = adiado<number | undefined>();
    const feito = gravarTecidosIniciaisComPadrao("novo", ["art-1", "art-2"], () => d.p);
    await new Promise((r) => setTimeout(r, 15));
    expect(H.rpc).not.toHaveBeenCalled(); // nada grava com o padrão em aberto
    d.ok(5);
    await feito;
    expect(blocos()).toEqual([5, 5]);
  });
  it("a leitura deu erro (undefined): grava com 0 como hoje, sem lançar", async () => {
    await gravarTecidosIniciaisComPadrao("novo", ["art-1"], async () => undefined);
    expect(blocos()).toEqual([0]);
  });
  it("sem a espera (chamada antiga): grava 0", async () => {
    await gravarTecidosIniciaisComPadrao("novo", ["art-1"]);
    expect(blocos()).toEqual([0]);
  });
  it("loja sem padrão (0): grava 0", async () => {
    await gravarTecidosIniciaisComPadrao("novo", ["art-1"], async () => 0);
    expect(blocos()).toEqual([0]);
  });
});

// ── 5. ligação nas telas (fonte) ──────────────────────────────────────────────────────────────────────────────────────
describe("ligação nas telas", () => {
  it("Planejamento: UM `useLossPadraoEstado()`; a semente do '+ Novo' recebe o estado; o Salvar recebe a ref do estado (garantir)", () => {
    const det = ler("src/components/planejamento/PlanejamentoDetail.tsx");
    expect(det.match(/useLossPadraoEstado\(\)/g)).toHaveLength(1);
    expect(det.match(/\buseLossPadrao\(\)/g)).toBeNull();
    expect(det).toMatch(/useInsumosNovosRascunho\(!isEdit, lossEstado\)/);
    expect(det).toContain("lossPadraoRef.current = lossEstado");
    const save = ler("src/components/planejamento/planejamento-detail/usePlanejamentoSave.ts");
    expect(save).toContain("gravarTecidosIniciaisComPadrao(idCriado, d.tecidos_planejados, async () => lossDosTecidos)");
    // Task 9 (campos obrigatórios), item B: a leitura do padrão acontece ANTES do INSERT (as portas de criação vão logo depois dele), e o passo dos tecidos só recebe o valor já resolvido.
    expect(save).toContain("await lossParaOSalvar(lossSementeRef?.current, lossPadraoRef?.current?.garantir)");
    expect(save.indexOf("await lossParaOSalvar(lossSementeRef?.current")).toBeLessThan(save.indexOf('supabase.from("modelos").insert(payload)'));
    expect(save).toContain("validarInsumosRascunho(insumosIniciaisRef?.current ?? [], lossPadraoRef?.current?.vistos)");
    expect(save).not.toMatch(/gravarTecidosIniciais\(idCriado/);
  });
  it("'Criar vários cards': passa o `garantir` do padrão ao lote (espera lá dentro, só se houver o que aplicar)", () => {
    const rota = ler("src/routes/_authenticated/criacao.planejamento.tsx");
    expect(rota).toContain("useLossPadraoEstado()");
    // Task 9 (campos obrigatórios), item B: o padrão é lido ANTES do INSERT em lote (`lerLossPadraoAntesDoInsert(…, lossEstado.garantir)`) e o lote recebe o valor já resolvido.
    expect(rota).toContain("lerLossPadraoAntesDoInsert(insumosPadrao.linhas.length > 0, lossEstado.garantir)");
    expect(rota).toMatch(/aplicarInsumosPadraoEmLote\(ids, insumosPadrao\.linhas, [^\n]*, lossPadrao\)/);
  });
  it("o hook erra rápido (retry: 1, ~1 s) — quem espera o padrão para semear não fica preso ~7 s nos 3 retries padrão", () => {
    expect(ler("src/hooks/useLossPadrao.ts")).toMatch(/retry: 1,/);
  });
  it("a ficha e o card continuam recebendo só o NÚMERO (não chamam hook)", () => {
    for (const p of [
      "src/components/planejamento/planejamento-detail/ficha/useFichaBom.ts",
      "src/components/planejamento/planejamento-detail/ficha/useFichaTecnica.ts",
      "src/components/plan-tecido/ModelCard.tsx",
    ]) expect(ler(p), p).not.toMatch(/useLossPadrao(Estado)?\(\)/);
  });
});

// ══ Revisão da T9 (task-9-review.md): M1 teto da espera + mesma resposta no Salvar; M2 falso positivo da linha em branco ══════════════════════
describe("M1 — a espera pelo padrão tem teto (~3 s): leitura que nunca termina NÃO prende o Salvar nem o lote", () => {
  const vista: { atual: EstadoLossPadrao | null } = { atual: null };
  function Sonda() { vista.atual = useLossPadraoEstado(); return null; }
  const linhas = [{ etiqueta_id: E1, cor_id: C1, consumo: 2 }];

  it("o teto é de 3 s", () => {
    expect(TETO_LEITURA_PADRAO_MS).toBe(3000);
  });

  it("comTeto: devolve o valor se o trabalho termina antes; o 'se estourar' se passa do teto ou se o trabalho falha — nunca rejeita", async () => {
    expect(await comTeto(Promise.resolve(5), 50, undefined)).toBe(5);
    expect(await comTeto(new Promise<number | undefined>(() => {}), 20, undefined)).toBeUndefined();
    expect(await comTeto(Promise.reject(new Error("rede")), 50, undefined)).toBeUndefined();
    const devagar = new Promise<number>((r) => setTimeout(() => r(9), 80));
    expect(await comTeto(devagar, 20, 0)).toBe(0);
  });

  it("garantir() com a leitura pendurada: segue esperando até o teto e então devolve undefined (como erro de leitura)", async () => {
    H.loss.resposta = () => new Promise(() => {});
    await render(novoQc(), h(Sonda));
    await assentar();
    vi.useFakeTimers();
    try {
      let valor: number | undefined | "pendente" = "pendente";
      const p = vista.atual!.garantir().then((v) => { valor = v; });
      await vi.advanceTimersByTimeAsync(TETO_LEITURA_PADRAO_MS - 200);
      expect(valor).toBe("pendente"); // ainda dentro do teto
      await vi.advanceTimersByTimeAsync(400);
      await p;
      expect(valor).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("Salvar: com a leitura pendurada o passo dos tecidos grava com 0 depois do teto (não fica preso) — e o lote aplica OMITINDO a chave", async () => {
    H.loss.resposta = () => new Promise(() => {});
    await render(novoQc(), h(Sonda));
    await assentar();
    vi.useFakeTimers();
    try {
      const tecidos = gravarTecidosIniciaisComPadrao("novo", ["art-1"], vista.atual!.garantir);
      const rpc = vi.fn().mockResolvedValue({ error: null });
      const lote = aplicarInsumosPadraoEmLote(["a"], linhas, rpc, vista.atual!.garantir);
      await vi.advanceTimersByTimeAsync(TETO_LEITURA_PADRAO_MS - 200);
      expect(H.rpc).not.toHaveBeenCalled();
      expect(rpc).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(400);
      await Promise.all([tecidos, lote]);
      expect((H.rpc.mock.calls[0]?.[1] as any)._tecidos.map((t: any) => t.loss_percent)).toEqual([0]);
      expect(Object.keys(rpc.mock.calls[0][1]._linhas[0])).not.toContain("loss_percent");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("M1 — tecidos e insumos do MESMO Salvar usam a MESMA resposta (nunca metade com padrão e metade com 0)", () => {
  type Loss = { valor: number | undefined; resolvido: boolean };
  const vista: { atual: ReturnType<typeof useInsumosNovosRascunho> | null } = { atual: null };
  function Sonda({ loss }: { loss?: Loss }) { vista.atual = useInsumosNovosRascunho(true, loss); return null; }
  beforeEach(() => {
    H.insumos.raw = [{ etiqueta_id: E1, cor_id: null, consumo: 1 }];
    H.insumos.etiquetas = [{ id: E1, nome: "ETQ", formato_tamanho: "nenhum", preco: 2, tamanho_vinculado: null, variantes_etiqueta: [] }];
  });
  const tecidosGravados = () => (H.rpc.mock.calls[0]?.[1] as any)?._tecidos?.map((t: any) => t.loss_percent);

  it("lossParaOSalvar: semente já plantada vale (a MESMA resposta dos insumos); só sem semente é que espera a leitura", async () => {
    const garantir = vi.fn(async () => 7);
    expect(await lossParaOSalvar({ pronto: true, valor: 5 }, garantir)).toBe(5);
    expect(await lossParaOSalvar({ pronto: true, valor: undefined }, garantir)).toBeUndefined();
    expect(garantir).not.toHaveBeenCalled();
    expect(await lossParaOSalvar({ pronto: false, valor: undefined }, garantir)).toBe(7);
    expect(await lossParaOSalvar(undefined, garantir)).toBe(7);
    expect(await lossParaOSalvar(undefined, undefined)).toBeUndefined();
  });

  it("a semente guarda a resposta com que os insumos nasceram: 5 / erro (sem valor) / ainda não plantada", async () => {
    const qc = novoQc();
    await render(qc, h(Sonda, { loss: { valor: undefined, resolvido: false } }));
    await assentar();
    expect(vista.atual!.lossSementeRef.current).toEqual({ pronto: false, valor: undefined });
    await render(qc, h(Sonda, { loss: { valor: 5, resolvido: true } }));
    await assentar();
    expect(vista.atual!.lossSementeRef.current).toEqual({ pronto: true, valor: 5 });
  });

  it("leitura falhou na abertura (insumos semeados com 0) e funcionou no Salvar (garantir devolveria 5): os tecidos gravam 0, IGUAL aos insumos", async () => {
    const qc = novoQc();
    await render(qc, h(Sonda, { loss: { valor: undefined, resolvido: true } }));
    await assentar();
    expect(vista.atual!.rows.map((r) => r.loss_percent)).toEqual([0]); // insumos do rascunho: 0
    const garantirQueAgoraFunciona = vi.fn(async () => 5);
    await gravarTecidosIniciaisComPadrao("novo", ["art-1"], () => lossParaOSalvar(vista.atual!.lossSementeRef.current, garantirQueAgoraFunciona));
    expect(tecidosGravados()).toEqual([0]); // tecidos: 0 (não 5)
    expect(garantirQueAgoraFunciona).not.toHaveBeenCalled();
  });

  it("padrão 5 na abertura: insumos 5 e tecidos 5 (mesma resposta), mesmo que a Config da Loja mude para 7 antes do Salvar", async () => {
    const qc = novoQc();
    await render(qc, h(Sonda, { loss: { valor: 5, resolvido: true } }));
    await assentar();
    expect(vista.atual!.rows.map((r) => r.loss_percent)).toEqual([5]);
    await gravarTecidosIniciaisComPadrao("novo", ["art-1"], () => lossParaOSalvar(vista.atual!.lossSementeRef.current, async () => 7));
    expect(tecidosGravados()).toEqual([5]);
  });
});

describe("M2 — linha de insumo em branco que nasceu com um padrão que MUDOU não trava o Salvar", () => {
  const vazia = (perda: number): ModeloEtiquetaRow => ({ etiqueta_id: null, cor_id: null, consumo: 0, loss_percent: perda, custo_previsto: 0 });
  it("nasceu com 5, o padrão virou 7: conferindo com os padrões vistos [5, 7] a linha vazia é descartada em silêncio", () => {
    expect(validarInsumosRascunho([vazia(5)], 7).problemas).toHaveLength(1); // o falso positivo antigo (só o padrão de agora)
    const r = validarInsumosRascunho([vazia(5)], [5, 7]);
    expect(r.problemas).toEqual([]);
    expect(r.linhas).toEqual([]);
    // qualquer um dos padrões vistos vale (não só o primeiro): a linha que nasceu com 7 também é "como nasceu"
    expect(validarInsumosRascunho([vazia(7)], [5, 7]).problemas).toEqual([]);
    expect(validarInsumosRascunho([vazia(5), vazia(7), vazia(0)], [5, 7]).linhas).toEqual([]);
  });
  it("perda DIGITADA que nunca foi padrão (3), sem insumo, continua pedindo o insumo; consumo sem insumo também", () => {
    expect(validarInsumosRascunho([vazia(3)], [5, 7]).problemas).toHaveLength(1);
    expect(validarInsumosRascunho([{ ...vazia(5), consumo: 2 }], [5, 7]).problemas).toHaveLength(1);
  });
  it("sem padrão visto ([] ou undefined): só 0 vale como linha vazia, como antes", () => {
    expect(validarInsumosRascunho([vazia(0)], []).problemas).toEqual([]);
    expect(validarInsumosRascunho([vazia(0)]).problemas).toEqual([]);
    expect(validarInsumosRascunho([vazia(5)], []).problemas).toHaveLength(1);
  });

  const vista: { atual: EstadoLossPadrao | null } = { atual: null };
  function Sonda() { vista.atual = useLossPadraoEstado(); return null; }
  it("o hook guarda os padrões que a tela viu (`vistos`): 5 e depois 7 (Config da Loja mudou)", async () => {
    H.loss.resposta = () => Promise.resolve({ data: { loss_padrao: 5 }, error: null });
    const qc = novoQc();
    await render(qc, h(Sonda));
    await ate(() => vista.atual!.valor === 5);
    expect(vista.atual!.vistos).toEqual([5]);
    H.loss.resposta = () => Promise.resolve({ data: { loss_padrao: 7 }, error: null });
    await act(async () => { await qc.invalidateQueries({ queryKey: ["tenant_config", "loss_padrao", "t1"] }); });
    await ate(() => vista.atual!.valor === 7);
    expect(vista.atual!.vistos).toEqual([5, 7]);
  });
});
