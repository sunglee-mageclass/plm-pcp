// @vitest-environment happy-dom
// loss-geral T9 (N1 do task-9-review) — a espera da semente do "+ Novo" pelo % Loss padrão tem TETO (`TETO_LEITURA_PADRAO_MS`, 3 s), igual ao do Salvar.
//   Sem o teto, uma leitura do padrão que nunca volta (conexão pausada) deixava a seção em "Carregando…" e o Salvar travado para sempre.
//   Estourou = tratado como FALHA DE LEITURA (semeia com 0, como o erro de leitura) e a resposta que chega depois NÃO muda as linhas já mostradas.
// Relógio falso: só `setTimeout`/`clearTimeout` (o teto); o resto do relógio segue real.
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { createElement as h, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const H = vi.hoisted(() => ({
  insumos: { raw: [] as unknown, etiquetas: [] as any[] },
  /** Se preenchida, a leitura da lista dos insumos padrão só responde depois dela. */
  espera: null as Promise<void> | null,
}));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));
vi.mock("@/integrations/supabase/client", () => {
  const cadeia = (): any => {
    const c: any = {
      select: () => c,
      eq: () => c,
      order: () => c,
      maybeSingle: () => (H.espera ?? Promise.resolve()).then(() => ({ data: { insumos_padrao: H.insumos.raw }, error: null })),
      then: (ok: any, ko: any) => (H.espera ?? Promise.resolve()).then(() => ({ data: H.insumos.etiquetas, error: null })).then(ok, ko),
    };
    return c;
  };
  return { supabase: { from: () => cadeia(), rpc: () => Promise.resolve({ data: null, error: null }) } };
});
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() } }));

import { useInsumosNovosRascunho } from "@/components/planejamento/planejamento-detail/useInsumosPadrao";
import { TETO_LEITURA_PADRAO_MS, lossParaOSalvar } from "@/lib/loss-padrao-nascimento";
import { IP_IDS } from "../fixtures/insumos-padrao-casos";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const { E1 } = IP_IDS;

type Loss = { valor: number | undefined; resolvido: boolean };
const vista: { atual: ReturnType<typeof useInsumosNovosRascunho> | null } = { atual: null };
function Sonda({ loss, ligado = true }: { loss?: Loss; ligado?: boolean }) {
  vista.atual = useInsumosNovosRascunho(ligado, loss);
  return null;
}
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
/** Anda o relógio falso `ms` e deixa o React/Query assentarem. */
const passar = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  H.espera = null;
  H.insumos.raw = [{ etiqueta_id: E1, cor_id: null, consumo: 1 }];
  H.insumos.etiquetas = [{ id: E1, nome: "ETQ", formato_tamanho: "nenhum", preco: 2, tamanho_vinculado: null, variantes_etiqueta: [] }];
});
afterEach(() => {
  act(() => { root?.unmount(); });
  el?.remove();
  root = null;
  el = null;
  vi.useRealTimers();
});

describe("'+ Novo' — a espera pelo % Loss padrão tem teto de 3 s (N1)", () => {
  it("o teto é o MESMO do Salvar (3 s)", () => {
    expect(TETO_LEITURA_PADRAO_MS).toBe(3000);
  });

  it("padrão que NUNCA volta: antes do teto segue 'carregando' (Salvar travado); no teto semeia com 0 e libera a seção", async () => {
    const qc = novoQc();
    await render(qc, h(Sonda, { loss: { valor: undefined, resolvido: false } }));
    await passar(100);
    expect(vista.atual!.padrao.carregado).toBe(true); // a lista dos insumos JÁ chegou…
    expect(vista.atual!.semeado).toBe(false); // …e o rascunho espera o padrão
    await passar(TETO_LEITURA_PADRAO_MS - 500);
    expect(vista.atual!.semeado).toBe(false); // ainda dentro do teto: nada de 0 calado antes da hora
    expect(vista.atual!.padrao.carregando).toBe(true);
    await passar(600); // passou dos 3 s
    expect(vista.atual!.semeado).toBe(true);
    expect(vista.atual!.rows.map((r) => r.loss_percent)).toEqual([0]); // falha de leitura = 0, como o erro de rede
    expect(vista.atual!.padrao.carregando).toBe(false); // seção liberada (o Salvar deixa de ficar travado por causa do padrão)
    expect(vista.atual!.dirty).toBe(false); // a semente É a base do "não salvo"
  });

  it("a resposta que chega DEPOIS do teto não muda as linhas já mostradas, e o Salvar reusa a mesma resposta (0)", async () => {
    const qc = novoQc();
    await render(qc, h(Sonda, { loss: { valor: undefined, resolvido: false } }));
    await passar(TETO_LEITURA_PADRAO_MS + 200);
    expect(vista.atual!.rows.map((r) => r.loss_percent)).toEqual([0]);
    expect(vista.atual!.lossSementeRef.current).toEqual({ pronto: true, valor: undefined });
    // o padrão (5) chega tarde
    await render(qc, h(Sonda, { loss: { valor: 5, resolvido: true } }));
    await passar(200);
    expect(vista.atual!.rows.map((r) => r.loss_percent)).toEqual([0]); // linhas já mostradas não mudam
    expect(vista.atual!.dirty).toBe(false);
    expect(vista.atual!.lossSementeRef.current).toEqual({ pronto: true, valor: undefined });
    // tecidos e insumos do mesmo Salvar usam a MESMA resposta (0), nunca metade com 5
    expect(await lossParaOSalvar(vista.atual!.lossSementeRef.current, async () => 5)).toBeUndefined();
  });

  it("padrão que chega ANTES do teto: semeia com ele e o relógio não muda mais nada (o teto foi desarmado)", async () => {
    const qc = novoQc();
    await render(qc, h(Sonda, { loss: { valor: undefined, resolvido: false } }));
    await passar(1000);
    expect(vista.atual!.semeado).toBe(false);
    await render(qc, h(Sonda, { loss: { valor: 5, resolvido: true } }));
    await passar(100);
    expect(vista.atual!.rows.map((r) => r.loss_percent)).toEqual([5]);
    expect(vista.atual!.lossSementeRef.current).toEqual({ pronto: true, valor: 5 });
    await passar(TETO_LEITURA_PADRAO_MS * 2);
    expect(vista.atual!.rows.map((r) => r.loss_percent)).toEqual([5]);
    expect(vista.atual!.lossSementeRef.current).toEqual({ pronto: true, valor: 5 });
  });

  it("padrão que chega depois do teto mas ANTES da lista dos insumos: a semente ainda não foi plantada, então usa a resposta real", async () => {
    // a lista dos insumos é lenta (chega só depois dos 3 s); o padrão chega no meio
    let liberar!: () => void;
    H.espera = new Promise<void>((r) => { liberar = r; });
    const qc = novoQc();
    await render(qc, h(Sonda, { loss: { valor: undefined, resolvido: false } }));
    await passar(TETO_LEITURA_PADRAO_MS + 500);
    expect(vista.atual!.padrao.carregado).toBe(false);
    expect(vista.atual!.semeado).toBe(false); // sem a lista não há o que semear
    await render(qc, h(Sonda, { loss: { valor: 5, resolvido: true } }));
    await passar(100);
    liberar();
    await passar(100);
    expect(vista.atual!.semeado).toBe(true);
    expect(vista.atual!.rows.map((r) => r.loss_percent)).toEqual([5]); // nada foi mostrado ainda: vale a resposta que existe
    expect(vista.atual!.lossSementeRef.current).toEqual({ pronto: true, valor: 5 });
  });

  it("tela de edição (hook desligado): nenhum teto é armado", async () => {
    const setSpy = vi.spyOn(globalThis, "setTimeout");
    const qc = novoQc();
    await render(qc, h(Sonda, { loss: { valor: undefined, resolvido: false }, ligado: false }));
    await passar(TETO_LEITURA_PADRAO_MS + 500);
    expect(vista.atual!.semeado).toBe(false);
    expect(setSpy.mock.calls.some(([, ms]) => ms === TETO_LEITURA_PADRAO_MS)).toBe(false);
    setSpy.mockRestore();
  });
});
