// @vitest-environment happy-dom
// Campos obrigatórios em 2 níveis — a LEITURA do nível 1 (Deploy E, Task 8, correção 1): erro de carga NUNCA vira lista vazia.
// As Tasks 9, 10 e 10B dependem deste contrato: `permitidos === undefined` = "ainda não sei" (carregando ou erro); só `[]` com leitura bem-sucedida é "a loja não liberou nada".
//  • `lerObrigPermitidos` LANÇA o erro da leitura; sem linha na tabela (a loja nunca teve lista) é resposta de verdade = `[]`;
//  • `useObrigPermitidos`: 1ª carga com falha = `erro` + `permitidos` indefinido (nunca `[]`); o `erro` FICA durante o "Tentar de novo" (o aviso não some para "Carregando…");
//    falha de refetch com valor guardado mantém o valor (não é `erro`).
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// A cadeia `from(tabela).select(colunas).eq("tenant_id", loja).maybeSingle()` devolve o que o teste escolher em `respostas`.
const respostas: Array<{ data: unknown; error: unknown }> = [];
const chamadas: Array<{ tabela: string; colunas: string; coluna: string; valor: unknown }> = [];
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabela: string) => ({
      select: (colunas: string) => ({
        eq: (coluna: string, valor: unknown) => ({
          maybeSingle: async () => {
            chamadas.push({ tabela, colunas, coluna, valor });
            const r = respostas.shift();
            if (!r) throw new Error("sem resposta combinada no teste");
            return r;
          },
        }),
      }),
    }),
  },
}));

import { chaveObrigPermitidos, lerObrigPermitidos, useObrigPermitidos, type EstadoObrigPermitidos } from "@/hooks/useObrigConfig";

const ERRO_BANCO = { code: "57014", message: "canceling statement due to statement timeout" };

beforeEach(() => {
  respostas.length = 0;
  chamadas.length = 0;
});

describe("lerObrigPermitidos — a leitura do nível 1", () => {
  it("erro de leitura LANÇA (nunca vira lista vazia)", async () => {
    respostas.push({ data: null, error: ERRO_BANCO });
    await expect(lerObrigPermitidos("loja-1")).rejects.toBe(ERRO_BANCO);
  });
  it("lê só a linha da loja pedida (o super admin enxerga as linhas de todas as lojas)", async () => {
    respostas.push({ data: { campos: ["ncm_preenchido"] }, error: null });
    expect(await lerObrigPermitidos("loja-1")).toEqual(["ncm_preenchido"]);
    expect(chamadas).toEqual([{ tabela: "tenant_config_obrig_permitidos", colunas: "campos", coluna: "tenant_id", valor: "loja-1" }]);
  });
  it("sem linha (a loja nunca teve lista) é resposta de verdade: lista vazia", async () => {
    respostas.push({ data: null, error: null });
    expect(await lerObrigPermitidos("loja-1")).toEqual([]);
  });
});

describe("useObrigPermitidos — carregando, erro e vazio são coisas diferentes", () => {
  let raiz: Root | null = null;
  let ultimo: EstadoObrigPermitidos | null = null;
  let qc: QueryClient;
  beforeEach(() => {
    act(() => { raiz?.unmount(); });
    raiz = null;
    ultimo = null;
    document.body.replaceChildren();
  });
  function Sonda({ loja }: { loja: string | null }) {
    ultimo = useObrigPermitidos(loja);
    return null;
  }
  function montar(loja: string | null = "loja-1") {
    const el = document.createElement("div");
    document.body.appendChild(el);
    raiz = createRoot(el);
    qc = new QueryClient();
    act(() => { raiz!.render(h(QueryClientProvider, { client: qc }, h(Sonda, { loja }))); });
  }
  const esperar = async (ms = 0) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
  /** Espera até a condição valer (o RQ avisa o React por timers; contar um `setTimeout` só deixaria o teste instável sob carga). */
  const ate = async (cond: () => boolean) => { for (let i = 0; i < 100 && !cond(); i++) await esperar(10); };
  // `retry: 1` do hook espera ~1 s entre a 1ª tentativa e a 2ª: o teste dá o tempo.
  const ATE_O_ERRO = 1300;

  it("1ª carga com falha: `erro`, `permitidos` INDEFINIDO (nunca []), `pronto` falso", async () => {
    respostas.push({ data: null, error: ERRO_BANCO }, { data: null, error: ERRO_BANCO });
    montar();
    expect(ultimo!.permitidos).toBeUndefined();
    expect(ultimo!.pronto).toBe(false);
    expect(ultimo!.erro).toBe(false); // carregando ainda não é erro
    await ate(() => ultimo!.erro);
    expect(ultimo!.erro).toBe(true);
    expect(ultimo!.permitidos).toBeUndefined();
    expect(ultimo!.pronto).toBe(false);
  }, 10000);

  it("'Tentar de novo': o erro FICA e `tentando` liga durante a nova leitura; ao dar certo vira a lista", async () => {
    respostas.push({ data: null, error: ERRO_BANCO }, { data: null, error: ERRO_BANCO });
    montar();
    await ate(() => ultimo!.erro);
    expect(ultimo!.erro).toBe(true);
    // a nova leitura demora: o aviso tem de continuar na tela (e não voltar a "Carregando…") até ela terminar.
    let liberar!: (r: { data: unknown; error: unknown }) => void;
    const emEspera = new Promise<{ data: unknown; error: unknown }>((ok) => { liberar = ok; });
    respostas.push(emEspera as any);
    await act(async () => { ultimo!.tentarDeNovo(); await new Promise((r) => setTimeout(r, 0)); }); // o RQ avisa o React num setTimeout(0)
    expect(ultimo!.tentando).toBe(true);
    expect(ultimo!.erro).toBe(true); // ← antes da correção: false (status "pending") e a tela mostrava "Carregando…"
    expect(ultimo!.permitidos).toBeUndefined();
    await act(async () => { liberar({ data: { campos: ["peso_preenchido"] }, error: null }); });
    await ate(() => ultimo!.permitidos !== undefined);
    expect(ultimo!.permitidos).toEqual(["peso_preenchido"]);
    expect(ultimo!.erro).toBe(false);
    expect(ultimo!.pronto).toBe(true);
    expect(ultimo!.tentando).toBe(false);
  }, 10000);

  it("falha de refetch COM valor guardado mantém o valor: não é `erro`", async () => {
    respostas.push({ data: { campos: ["ncm_preenchido"] }, error: null });
    montar();
    await ate(() => ultimo!.permitidos !== undefined);
    expect(ultimo!.permitidos).toEqual(["ncm_preenchido"]);
    respostas.push({ data: null, error: ERRO_BANCO }, { data: null, error: ERRO_BANCO });
    await act(async () => { await qc.invalidateQueries({ queryKey: chaveObrigPermitidos("loja-1") }); });
    await esperar(ATE_O_ERRO); // as 2 tentativas (retry: 1 ≈ 1 s) terminam e o valor guardado tem de continuar
    expect(respostas).toHaveLength(0);
    expect(ultimo!.permitidos).toEqual(["ncm_preenchido"]);
    expect(ultimo!.erro).toBe(false);
    expect(ultimo!.pronto).toBe(true);
  }, 10000);

  it("lista vazia de verdade (a loja não liberou nada) é `pronto` com [] — diferente de carregando e de erro", async () => {
    respostas.push({ data: { campos: [] }, error: null });
    montar();
    await ate(() => ultimo!.pronto);
    expect(ultimo!.permitidos).toEqual([]);
    expect(ultimo!.pronto).toBe(true);
    expect(ultimo!.erro).toBe(false);
  });
});
