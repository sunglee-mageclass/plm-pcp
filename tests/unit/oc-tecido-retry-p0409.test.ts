// Reforço de segurança S6, fix round B1 — retry automático do P0409 da OC Tecido manda o estado MESCLADO.
// Cenário: A abre a OC encomendada e muda as observações de entrega e a qtd do item 1; B (outra aba) recebe a OC e muda a
// observação de defeitos e o preço do item 2. A salva → P0409 → merge → retry. O retry tem de mandar: status do servidor
// ("recebido"), os campos de B que A não tocou (obs. de defeitos, item 2) e os de A (obs. de entrega, item 1).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { mesclarParaRetryP0409 } from "@/components/oc-tecido/retry-p0409";
import { ENTRADA_VAZIA, type EntradaDado } from "@/lib/entrada-sugestoes";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SRC = readFileSync(ROOT + "src/routes/_authenticated/entrada-saida.oc-tecido.tsx", "utf8");

type D = { observacoes_entrega: string; observacoes_defeitos: string; prazo_pagamento: string };
type I = { id: string | null; quantidade_pedida: number; preco: number };

describe("mesclarParaRetryP0409 (puro)", () => {
  const base = {
    draft: { observacoes_entrega: "", observacoes_defeitos: "", prazo_pagamento: "30" } as D,
    items: [{ id: "i1", quantidade_pedida: 100, preco: 10 }, { id: "i2", quantidade_pedida: 50, preco: 10 }] as I[],
  };
  const live = {
    draft: { ...base.draft, observacoes_entrega: "meu texto" },
    items: [{ id: "i1", quantidade_pedida: 120, preco: 10 }, { id: "i2", quantidade_pedida: 50, preco: 10 }, { id: null, quantidade_pedida: 5, preco: 1 }],
  };
  const fresh = {
    draft: { ...base.draft, observacoes_defeitos: "texto do B" },
    items: [{ id: "i1", quantidade_pedida: 100, preco: 10 }, { id: "i2", quantidade_pedida: 50, preco: 12 }],
    status: "recebido" as const,
  };
  const r = mesclarParaRetryP0409({ base, live, fresh, touched: new Set(["observacoes_entrega"]), touchedIds: new Set(["i1"]) });

  it("status = o do servidor (nunca o da tela)", () => expect(r.estado.status).toBe("recebido"));
  it("campos de B que eu não toquei chegam; os meus ficam", () => {
    expect(r.estado.draft).toEqual({ observacoes_entrega: "meu texto", observacoes_defeitos: "texto do B", prazo_pagamento: "30" });
    expect(r.estado.items).toEqual([
      { id: "i1", quantidade_pedida: 120, preco: 10 }, // meu
      { id: "i2", quantidade_pedida: 50, preco: 12 }, // do B
      { id: null, quantidade_pedida: 5, preco: 1 }, // minha linha nova
    ]);
    expect(r.conflitos).toEqual([]);
    expect(r.mudouDraft && r.mudouItens).toBe(true);
    expect(r.atualizados).toBe(2);
  });
  it("conflito real (eu e B no mesmo campo) aparece e mantém o meu", () => {
    const r2 = mesclarParaRetryP0409({
      base, live, fresh: { ...fresh, draft: { ...fresh.draft, observacoes_entrega: "do B" } },
      touched: new Set(["observacoes_entrega"]), touchedIds: new Set(),
    });
    expect(r2.conflitos.map((c) => c.path)).toEqual(["observacoes_entrega"]);
    expect(r2.estado.draft.observacoes_entrega).toBe("meu texto");
  });

  // Entrada da OC (frente "campo Entrada"): o Draft guarda UMA chave-objeto `entrada` — texto + coleção/subcoleção/mês/ano escolhidos —, então o
  // merge a trata como UM campo: nunca o texto de uma pessoa com a coleção da outra. O retry do P0409 é genérico sobre o Draft (não muda).
  describe("Entrada (chave-objeto do Draft)", () => {
    type DE = D & { entrada: EntradaDado };
    const baseE = { draft: { ...base.draft, entrada: { ...ENTRADA_VAZIA } } as DE, items: base.items };
    const meu: EntradaDado = { texto: "coleção Resort 27 ", colecao_id: "c-resort", colecao: "Resort 27", subcolecao: null, mes: null, ano: null };
    const dele: EntradaDado = { texto: "mês de Novembro ", colecao_id: null, colecao: null, subcolecao: null, mes: 11, ano: null };
    const liveE = (entrada: EntradaDado) => ({ draft: { ...baseE.draft, entrada }, items: base.items });
    const freshE = (entrada: EntradaDado) => ({ draft: { ...baseE.draft, entrada }, items: base.items, status: "encomendado" as const });

    it("Entrada mudada pelos 2 = 1 conflito 'entrada' com os objetos inteiros", () => {
      const rE = mesclarParaRetryP0409({ base: baseE, live: liveE(meu), fresh: freshE(dele), touched: new Set(["entrada"]), touchedIds: new Set() });
      // UM conflito (não 2 por campo do objeto), com os dois objetos INTEIROS: o banner resolve a Entrada toda de um lado só
      expect(rE.conflitos).toEqual([{ path: "entrada", meu, dele }]);
      // o retry manda a minha Entrada inteira (o texto e a coleção da MESMA pessoa), sem misturar com o mês do outro
      expect(rE.estado.draft.entrada).toEqual(meu);
      expect(rE.mudouDraft).toBe(true);
    });

    it("só o outro mudou a Entrada → chega inteira, sem conflito", () => {
      // eu mexi só nas observações; a Entrada ficou como a base — o outro a mudou
      const rE = mesclarParaRetryP0409({
        base: baseE,
        live: { draft: { ...baseE.draft, observacoes_entrega: "meu texto" }, items: base.items },
        fresh: freshE(dele),
        touched: new Set(["observacoes_entrega"]),
        touchedIds: new Set(),
      });
      expect(rE.conflitos).toEqual([]);
      expect(rE.estado.draft.entrada).toEqual(dele); // o objeto do outro, inteiro
      expect(rE.estado.draft.observacoes_entrega).toBe("meu texto");
      expect(rE.atualizados).toBe(1);
    });
  });
});

describe("OC Tecido: o retry do P0409 usa o estado mesclado (fonte)", () => {
  const ini = SRC.indexOf("const saveMutation = useMutation({");
  const fimFn = SRC.indexOf("onSuccess: () => {", ini);
  const mutationFn = SRC.slice(ini, fimFn);
  const onError = SRC.slice(SRC.indexOf("onError: async (e: any, markReceived) => {", ini), SRC.indexOf("const unmarkReceivedMut", ini));

  it("mutationFn lê draft/items/status dos refs ao vivo (não da closure) e recalcula os totais deles", () => {
    expect(mutationFn).toContain("const draft = draftLiveRef.current;");
    expect(mutationFn).toContain("const items = itemsLiveRef.current;");
    expect(mutationFn).toContain("const status = statusLiveRef.current;");
    expect(mutationFn).toMatch(/const totalPrevisto = items\.filter/);
    expect(mutationFn).toMatch(/const totalReal = items\.filter/);
    // as leituras vêm ANTES de qualquer uso no payload
    expect(mutationFn.indexOf("const status = statusLiveRef.current;")).toBeLessThan(mutationFn.indexOf('status: markReceived ? "recebido" : status'));
  });
  it("statusLiveRef existe e é atualizado a cada render", () => {
    expect(SRC).toContain("const statusLiveRef = useRef(status);\n  statusLiveRef.current = status;");
  });
  it("onError: merge puro → refs com o estado mesclado → só então o retry", () => {
    expect(onError).toContain("mesclarParaRetryP0409({");
    const iRefs = onError.indexOf("statusLiveRef.current = r.estado.status;");
    expect(onError.indexOf("draftLiveRef.current = r.estado.draft;")).toBeGreaterThan(-1);
    expect(onError.indexOf("itemsLiveRef.current = r.estado.items;")).toBeGreaterThan(-1);
    expect(iRefs).toBeGreaterThan(-1);
    expect(iRefs).toBeLessThan(onError.indexOf("saveMutation.mutate(markReceived"));
  });
  it("onSuccess re-baseia no que foi ENVIADO", () => {
    expect(SRC).toContain("baseRef.current = enviadoRef.current ?? { draft, items };");
  });
});
