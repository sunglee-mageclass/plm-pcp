import { describe, it, expect } from "vitest";
import { achatarSlots, mergeArvorePorSlot } from "@/lib/plan-tecido/colab-merge-arvore";
import type { PtArvore, PtMaterial, PtSlot } from "@/lib/plan-tecido/types";

// Helper: árvore com 1 subcoleção, 1 linha (categoria_id dado), N slots.
function arv(subId: string | null, catId: string | null, slots: PtSlot[], categorias_tecido: string[] = []): PtArvore {
  return {
    colecao_id: "c",
    subcolecoes: [{
      subcolecao_id: subId, ordem: 0, categorias_tecido,
      linhas: [{ linha_id: null, categoria_id: catId, ordem: 0, slots }],
    }],
  };
}
function slot(id: string | undefined, extra: Partial<PtSlot> = {}): PtSlot {
  return { id, modelo_id: null, materiais: [], categoria_tecido_id: null, nome: null, custos_adicionais: [], ...extra };
}

describe("plan-tecido/colab-merge-arvore", () => {
  it("merge normal por slot: não-tocado adota o fresco em silêncio; tocado+divergente vira conflito", () => {
    const base = arv("sub1", "catA", [slot("s1", { nome: "Original1" }), slot("s2", { nome: "Original2" })]);
    const fresh = arv("sub1", "catA", [slot("s1", { nome: "ServerChanged1" }), slot("s2", { nome: "ServerChanged2" })]);
    const draft = arv("sub1", "catA", [slot("s1", { nome: "Original1" }), slot("s2", { nome: "LocalChanged2" })]);

    const result = mergeArvorePorSlot({ base, draft, fresh, touchedIds: new Set(["s2"]) });

    const flat = new Map(achatarSlots(result.arvore).map((f) => [f.slot.id, f.slot]));
    // s1: não tocado, servidor mudou → adota o fresco em silêncio (sem conflito).
    expect(flat.get("s1")?.nome).toBe("ServerChanged1");
    // s2: tocado E servidor mudou diferente do meu → conflito (mantém o MEU, sinalizado).
    expect(flat.get("s2")?.nome).toBe("LocalChanged2");
    expect(result.conflitos).toHaveLength(1);
    expect(result.conflitos[0].path).toBe("linha:s2");
    expect((result.conflitos[0].meu as PtSlot).nome).toBe("LocalChanged2");
    expect((result.conflitos[0].dele as PtSlot).nome).toBe("ServerChanged2");
    expect(result.atualizados).toBe(1); // só s1
  });

  it("slot tocado que SOME do fresco (bucket saiu do OTB) é REINSERIDO com conflito, resolvível nos 2 sentidos", () => {
    // s3 vivia em sub1/categoria "catA" — sem modelo vinculado (vaga do OTB); a categoria
    // inteira desaparece na árvore fresca (só sobra "catB", sem nenhum slot de s3).
    const base = arv("sub1", "catA", [slot("s3", { categoria_tecido_id: null })]);
    const draft = arv("sub1", "catA", [slot("s3", { categoria_tecido_id: "corX" })]); // tocado localmente
    const fresh: PtArvore = {
      colecao_id: "c",
      subcolecoes: [{ subcolecao_id: "sub1", ordem: 0, categorias_tecido: [], linhas: [
        { linha_id: null, categoria_id: "catB", ordem: 0, slots: [] }, // catA sumiu; catB sobrevive (sub1 continua existindo)
      ] }],
    };

    const result = mergeArvorePorSlot({ base, draft, fresh, touchedIds: new Set(["s3"]) });

    // Conflito levantado (não um "sumiu em silêncio").
    expect(result.conflitos).toHaveLength(1);
    expect(result.conflitos[0].path).toBe("linha:s3");
    expect(result.conflitos[0].dele).toBeNull(); // sumiu no servidor
    expect((result.conflitos[0].meu as PtSlot).categoria_tecido_id).toBe("corX");

    // REINSERIDO na árvore resultante (não perdido) — presente, com o conteúdo LOCAL.
    const achatado = achatarSlots(result.arvore);
    const s3 = achatado.find((f) => f.slot.id === "s3");
    expect(s3).toBeDefined();
    expect(s3!.slot.categoria_tecido_id).toBe("corX");
    // Reinserido na posição ORIGINAL da árvore local (sub1/catA), recriada minimamente.
    expect(s3!.bucket).toBe("sub1::|catA");
    const catARecriada = result.arvore.subcolecoes[0].linhas.find((l) => l.categoria_id === "catA");
    expect(catARecriada?.slots.map((s) => s.id)).toContain("s3");

    // Resolvível nos 2 sentidos (mesma lógica do resolverConflitoSlot do componente):
    // "usar o novo" (dele=null) — acha o slot (não é -1) e REMOVE.
    const arvoreUsarNovo = structuredClone(result.arvore) as PtArvore;
    for (const sub of arvoreUsarNovo.subcolecoes) for (const ln of sub.linhas) {
      const i = ln.slots.findIndex((s) => s.id === "s3");
      if (i < 0) continue;
      if (result.conflitos[0].dele) ln.slots[i] = result.conflitos[0].dele as PtSlot; else ln.slots.splice(i, 1);
    }
    expect(achatarSlots(arvoreUsarNovo).some((f) => f.slot.id === "s3")).toBe(false);

    // "manter meu" — não mexe na árvore; o slot CONTINUA presente (a reinserção já bastou).
    expect(achatarSlots(result.arvore).some((f) => f.slot.id === "s3")).toBe(true);
  });

  it("lane (categoria_tecido) local nova é preservada — união fresh ∪ local, não pisada", () => {
    const base = arv("sub1", "catA", [slot("s1")], ["catA"]);
    // Alguém salvou uma categoria nova (catC) enquanto eu, sem salvar, adicionei outra (catB).
    const fresh = arv("sub1", "catA", [slot("s1")], ["catA", "catC"]);
    const draft = arv("sub1", "catA", [slot("s1")], ["catA", "catB"]);

    const result = mergeArvorePorSlot({ base, draft, fresh, touchedIds: new Set() });

    const cats = result.arvore.subcolecoes[0].categorias_tecido ?? [];
    expect(new Set(cats)).toEqual(new Set(["catA", "catB", "catC"]));
  });

  it("subcoleção INTEIRA some do fresco: recriada COM as lanes locais (pré-existentes + nova) e o slot órfão em conflito", () => {
    // Achado round 2: quando a sub inteira precisa ser recriada (não só a linha), o caminho de
    // reinserção hardcodeava categorias_tecido:[] — perdendo TODAS as lanes em silêncio.
    const base: PtArvore = {
      colecao_id: "c",
      subcolecoes: [{ subcolecao_id: "subX", ordem: 0, categorias_tecido: ["catA", "catB"], linhas: [
        { linha_id: null, categoria_id: "catA", ordem: 0, slots: [slot("s4", { categoria_tecido_id: "catA" })] },
      ] }],
    };
    // Local: lanes pré-existentes (catA/catB) + uma nova ainda não salva (catLocal); s4 tocado.
    const draft: PtArvore = {
      colecao_id: "c",
      subcolecoes: [{ subcolecao_id: "subX", ordem: 0, categorias_tecido: ["catA", "catB", "catLocal"], linhas: [
        { linha_id: null, categoria_id: "catA", ordem: 0, slots: [slot("s4", { categoria_tecido_id: "catLocal" })] },
      ] }],
    };
    // Fresco: a subcoleção "subX" sumiu por inteiro (não só a linha/categoria).
    const fresh: PtArvore = { colecao_id: "c", subcolecoes: [] };

    const result = mergeArvorePorSlot({ base, draft, fresh, touchedIds: new Set(["s4"]) });

    // Conflito real (slot tocado sumiu do servidor).
    expect(result.conflitos).toHaveLength(1);
    expect(result.conflitos[0].path).toBe("linha:s4");
    expect(result.conflitos[0].dele).toBeNull();

    // Sub recriada com as 3 lanes (não só as pré-existentes — a nova local também).
    const subRecriada = result.arvore.subcolecoes.find((s) => s.subcolecao_id === "subX");
    expect(subRecriada).toBeDefined();
    expect(new Set(subRecriada!.categorias_tecido ?? [])).toEqual(new Set(["catA", "catB", "catLocal"]));

    // Slot órfão presente na árvore reconstruída, com o conteúdo LOCAL.
    const s4 = achatarSlots(result.arvore).find((f) => f.slot.id === "s4");
    expect(s4).toBeDefined();
    expect(s4!.slot.categoria_tecido_id).toBe("catLocal");
  });

  it("slot local SEM id (novo, nunca salvo) é mantido na reconstrução", () => {
    const base = arv("sub1", "catA", [slot("s1")]);
    const fresh = arv("sub1", "catA", [slot("s1")]);
    const novoLocal = slot(undefined, { nome: "Novo sem id" });
    const draft = arv("sub1", "catA", [slot("s1"), novoLocal]);

    const result = mergeArvorePorSlot({ base, draft, fresh, touchedIds: new Set() });

    const semId = achatarSlots(result.arvore).find((f) => !f.slot.id);
    expect(semId).toBeDefined();
    expect(semId!.slot.nome).toBe("Novo sem id");
    expect(semId!.bucket).toBe("sub1::|catA");
  });
});

// LOSS do tecido (T5): a perda % da vaga é editável por duas pessoas — o merge por slot compara o material INTEIRO (`igual()` profundo), então `loss_percent` diferente = slot diferente
// (sem lista de campos para manter: o `data-colab-path` `pt-loss:<id>` só marca QUEM está no campo — o anel de presença).
describe("plan-tecido/colab-merge-arvore — `loss_percent` (LOSS T5)", () => {
  const comPerda = (loss: number): PtMaterial[] => [{ id: "mat1", artigo_id: "art1", tipo: "tecido", numero: 1, consumo: 1.5, loss_percent: loss, ordem: 0, variantes: [] }];
  const vaga = (loss: number) => slot("s1", { materiais: comPerda(loss) });
  const perdaDe = (a: PtArvore) => achatarSlots(a).find((f) => f.slot.id === "s1")!.slot.materiais[0].loss_percent;

  it("não toquei e o servidor mudou a perda: adota a do servidor em silêncio (1 atualizado, 0 conflito)", () => {
    const r = mergeArvorePorSlot({ base: arv("sub1", "catA", [vaga(5)]), draft: arv("sub1", "catA", [vaga(5)]), fresh: arv("sub1", "catA", [vaga(10)]), touchedIds: new Set() });
    expect(perdaDe(r.arvore)).toBe(10);
    expect(r.atualizados).toBe(1);
    expect(r.conflitos).toHaveLength(0);
  });

  it("toquei (7) e o servidor mudou para OUTRO valor (10): conflito, fica o meu e o dele vai no conflito", () => {
    const r = mergeArvorePorSlot({ base: arv("sub1", "catA", [vaga(5)]), draft: arv("sub1", "catA", [vaga(7)]), fresh: arv("sub1", "catA", [vaga(10)]), touchedIds: new Set(["s1"]) });
    expect(perdaDe(r.arvore)).toBe(7);
    expect(r.conflitos).toHaveLength(1);
    expect(r.conflitos[0].path).toBe("linha:s1");
    expect((r.conflitos[0].meu as PtSlot).materiais[0].loss_percent).toBe(7);
    expect((r.conflitos[0].dele as PtSlot).materiais[0].loss_percent).toBe(10);
  });

  it("toquei (7) e o servidor não mexeu: segue o meu, sem conflito; as duas pessoas chegaram ao MESMO valor (10 e 10): sem conflito", () => {
    const sozinho = mergeArvorePorSlot({ base: arv("sub1", "catA", [vaga(5)]), draft: arv("sub1", "catA", [vaga(7)]), fresh: arv("sub1", "catA", [vaga(5)]), touchedIds: new Set(["s1"]) });
    expect(perdaDe(sozinho.arvore)).toBe(7);
    expect(sozinho.conflitos).toHaveLength(0);
    const igualAoDele = mergeArvorePorSlot({ base: arv("sub1", "catA", [vaga(5)]), draft: arv("sub1", "catA", [vaga(10)]), fresh: arv("sub1", "catA", [vaga(10)]), touchedIds: new Set(["s1"]) });
    expect(igualAoDele.conflitos).toHaveLength(0);
    expect(perdaDe(igualAoDele.arvore)).toBe(10);
  });
});

