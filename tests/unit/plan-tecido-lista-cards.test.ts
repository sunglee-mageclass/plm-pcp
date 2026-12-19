// C-050 / C-051 (Debugger 2ª rodada, 17/dez) — as peças PURAS do conserto da tela do Plan. Tecido:
//   • `listaDeCardsEmDia` / `idsDeCardsVivos` / `cardsForaDaLista` (engine): a lista de cards só decide "o card SAIU" se foi lida DEPOIS da árvore salva; fora de dia, todo card que a árvore liga fica ligado;
//   • `refazerAteFresco` / `esperarOciosas` (buscas-frescas): esperar uma busca do TanStack Query não termina com o dado de ANTES quando o aviso do Realtime (`invalidateQueries`) cancela a busca (o retry do P0409);
//   • `modelosReaisDe`: o mapeamento dos cards da lista para o motor, extraído do `useMemo` do Sheet para o retry usar a lista RECÉM-LIDA;
//   • a fiação do Sheet (asserções de fonte, como o resto do Plan. Tecido). O render real está em `plan-tecido-colab-lista-render.test.ts`.
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { idsDeCardsLigados, cardsForaDaLista, idsDeCardsVivos, listaDeCardsEmDia, limparSlotsOrfaos, semearComModelos, mergeArvore } from "@/lib/plan-tecido/engine";
import { esperarOciosas, refazerAteFresco } from "@/lib/plan-tecido/buscas-frescas";
import { modelosReaisDe } from "@/lib/plan-tecido/modelos-reais";
import type { PtArvore } from "@/lib/plan-tecido/types";

const ler = (r: string) => readFileSync(resolve(__dirname, "../..", r), "utf8");

const slot = (id: string, modelo_id: string | null, extra: Record<string, unknown> = {}) => ({ id, modelo_id, nome: modelo_id ? `Card ${modelo_id}` : "Vaga", materiais: [{ tipo: "tecido", numero: 1, artigo_id: "a1", variantes: [] }], ...extra });
const arvoreCom = (...slots: any[]): PtArvore => ({ colecao_id: "c1", subcolecoes: [{ subcolecao_id: "s1", ordem: 0, linhas: [{ linha_id: null, categoria_id: null, ordem: 0, slots }] }] }) as unknown as PtArvore;

describe("engine — a lista de cards só decide 'o card saiu' se está em dia com a árvore salva", () => {
  it("listaDeCardsEmDia: lista lida na mesma hora ou depois da árvore = em dia; lista mais velha que a árvore = fora de dia", () => {
    expect(listaDeCardsEmDia(200, 100)).toBe(true);
    expect(listaDeCardsEmDia(100, 100)).toBe(true);
    expect(listaDeCardsEmDia(99, 100)).toBe(false);
    expect(listaDeCardsEmDia(0, 0)).toBe(true);
  });

  it("idsDeCardsLigados e cardsForaDaLista: os modelo_id da árvore (sem repetir, sem vazio) e os que a lista não traz", () => {
    const salvo = arvoreCom(slot("s1", "m1"), slot("s2", "mX"), slot("s3", null), slot("s4", "mX"));
    expect(idsDeCardsLigados(salvo).sort()).toEqual(["m1", "mX"]);
    expect(idsDeCardsLigados(null)).toEqual([]);
    expect(cardsForaDaLista([{ id: "m1" }], salvo)).toEqual(["mX"]);
    expect(cardsForaDaLista([{ id: "m1" }, { id: "mX" }], salvo)).toEqual([]);
    expect(cardsForaDaLista(undefined, salvo).sort()).toEqual(["m1", "mX"]);
  });

  it("idsDeCardsVivos: lista EM DIA = só os da lista (o card que saiu vira vaga sem card, est #14); FORA de dia = os da lista + todo card que a árvore liga", () => {
    const salvo = arvoreCom(slot("s1", "m1"), slot("s2", "mX"));
    const lista = [{ id: "m1" }];
    expect([...idsDeCardsVivos(lista, salvo, true)]).toEqual(["m1"]);
    expect([...idsDeCardsVivos(lista, salvo, false)].sort()).toEqual(["m1", "mX"]);
    expect([...idsDeCardsVivos(null, null, false)]).toEqual([]);
  });

  it("C-051: com a lista fora de dia o `limparSlotsOrfaos` NÃO desliga a vaga do card criado por outra pessoa; com a lista em dia desliga (est #14 intacto: o selo 'o card saiu' + os materiais ficam)", () => {
    const salvo = arvoreCom(slot("s1", "m1"), slot("sP", "mX"));
    const lista = [{ id: "m1" }];
    const fora = limparSlotsOrfaos(salvo, idsDeCardsVivos(lista, salvo, false));
    const slotsFora = fora.subcolecoes[0].linhas[0].slots;
    expect(slotsFora.find((s) => s.id === "sP")).toMatchObject({ modelo_id: "mX" });
    expect(slotsFora.find((s) => s.id === "sP")!.card_saiu).toBeFalsy();
    const emDia = limparSlotsOrfaos(salvo, idsDeCardsVivos(lista, salvo, true));
    expect(emDia.subcolecoes[0].linhas[0].slots.find((s) => s.id === "sP")).toMatchObject({ modelo_id: null, card_saiu: true });
    expect(emDia.subcolecoes[0].linhas[0].slots.find((s) => s.id === "sP")!.materiais).toHaveLength(1); // os materiais ficam
  });

  it("o pipeline do Sheet (semear → mergear → limpar) com a árvore mais nova que a lista: a vaga P do card novo sai LIGADA e é a MESMA vaga (id) — não nasce outra vaga para o card", () => {
    const lista = [{ id: "m1" }];
    const salvo = arvoreCom(slot("s1", "m1"), slot("sP", "mX"));
    const seed = { colecao_id: "c1", tipo: "orcamento", subcolecoes: [{ subcolecao_id: "s1", ordem: 0 }], buckets: [], modelos: [] } as any;
    const fresh = limparSlotsOrfaos(mergeArvore(semearComModelos(seed), salvo), idsDeCardsVivos(lista, salvo, false));
    const todos = fresh.subcolecoes.flatMap((s) => s.linhas.flatMap((l) => l.slots));
    expect(todos.filter((s) => s.modelo_id === "mX")).toHaveLength(1);
    expect(todos.find((s) => s.modelo_id === "mX")!.id).toBe("sP");
  });
});

describe("buscas-frescas — esperar uma leitura do TanStack Query só vale com o dado lido DEPOIS da chamada", () => {
  type Pend = { resolve: (v: string) => void; reject: (e: unknown) => void };
  /** Um QueryClient com uma query observada cujas buscas ficam PENDENTES até o teste resolver (`pend[n]` = a n-ésima busca). */
  function montar() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const pend: Pend[] = [];
    const K = ["plan-tecido-colecao", "c1"] as const;
    const queryFn = () => new Promise<string>((resolve, reject) => { pend.push({ resolve, reject }); });
    const obs = new QueryObserver(qc, { queryKey: K, queryFn, staleTime: 0 });
    const un = obs.subscribe(() => {}); // a query tem de estar ATIVA: o `invalidateQueries` só refaz as ativas
    return { qc, pend, K, un };
  }
  const tique = (ms = 0) => new Promise((r) => setTimeout(r, ms));

  it("RED (o padrão de antes): com a leitura FALHANDO, `await qc.refetchQueries` termina normal e o cache segue com o dado de ANTES — o retry do P0409 mesclaria e reenviaria o `plan_rev`/a árvore/a lista velhos", async () => {
    const { qc, pend, K, un } = montar();
    pend[0].resolve("v0");
    await tique();
    const antigo = qc.refetchQueries({ queryKey: K });
    pend[1].reject(new Error("rede"));
    await expect(antigo).resolves.toBeUndefined(); // o erro foi engolido
    expect(qc.getQueryData(K)).toBe("v0"); // dado de antes, sem nenhum sinal de que é velho
    un();
  });

  it("GREEN: `refazerAteFresco` devolve false quando a leitura falha (o dado de antes não conta como fresco) e true quando todas as leituras chegam", async () => {
    const { qc, pend, K, un } = montar();
    pend[0].resolve("v0");
    await tique();
    const falha = refazerAteFresco(qc, [K]);
    pend[1].reject(new Error("rede"));
    expect(await falha).toBe(false);
    expect(qc.getQueryData(K)).toBe("v0");
    const ok = refazerAteFresco(qc, [K]);
    pend[2].resolve("v1");
    expect(await ok).toBe(true);
    expect(qc.getQueryData(K)).toBe("v1");
    un();
  });

  it("leitura antiga no MESMO milissegundo da chamada: se a nova falha, devolve false (a hora sozinha não separa o dado velho do novo); se chega, true", async () => {
    const relogio = vi.spyOn(Date, "now").mockReturnValue(1_700_000_000_000);
    try {
      const { qc, pend, K, un } = montar();
      pend[0].resolve("v0");
      await tique();
      const falha = refazerAteFresco(qc, [K]);
      pend[1].reject(new Error("rede"));
      expect(await falha).toBe(false);
      const ok = refazerAteFresco(qc, [K]);
      pend[2].resolve("v1");
      expect(await ok).toBe(true);
      un();
    } finally {
      relogio.mockRestore();
    }
  });

  it("GREEN: com o aviso do Realtime (`invalidateQueries`) cancelando a busca no meio, `refazerAteFresco` espera a SUBSTITUTA e só devolve true com o dado novo (não depende de como a biblioteca trata a promessa cancelada)", async () => {
    const { qc, pend, K, un } = montar();
    pend[0].resolve("v0");
    await tique();
    const p = refazerAteFresco(qc, [K]);
    expect(pend.length).toBe(2);
    void qc.invalidateQueries({ queryKey: K }); // cancela a busca #2 e começa a #3
    expect(pend.length).toBe(3);
    let terminou = false;
    void p.then(() => { terminou = true; });
    await tique(30);
    expect(terminou).toBe(false); // ainda espera a substituta
    pend[2].resolve("v2");
    expect(await p).toBe(true);
    expect(qc.getQueryData(K)).toBe("v2");
    un();
  });

  it("esperarOciosas: sem nenhuma busca em andamento termina na hora; com uma, espera ela acabar", async () => {
    const { qc, pend, K, un } = montar();
    pend[0].resolve("v0");
    await tique();
    await esperarOciosas(qc, [K]); // nada buscando
    void qc.invalidateQueries({ queryKey: K });
    let acabou = false;
    const e = esperarOciosas(qc, [K]).then(() => { acabou = true; });
    await tique(20);
    expect(acabou).toBe(false);
    pend[1].resolve("v1");
    await e;
    expect(acabou).toBe(true);
    un();
  });
});

describe("modelosReaisDe — o mapeamento dos cards da lista para o motor (extraído do useMemo do Sheet)", () => {
  const linha = {
    id: "m1", created_at: "2026-01-01T00:00:00Z", ref: "VM0001", nome: "Vestido", subcolecao: "Sub A", linha_id: "l1", markup_editado: null, categoria_principal_id: null,
    proporcoes: { "34|PPP": 1 }, tamanho_tipo: "letra", fotos_modelo: ["f.jpg"], croqui_url: null, desenho_tecnico_url: null, fotos_referencia: [],
    modelo_tecidos: [{ id: "mt1", tipo: "tecido", numero: 1, artigo_id: "a1", consumo: 1.5, loss_percent: 2, artigo: { nome: "Malha", categoria_tecido_id: "ct1" }, modelo_tecido_variantes: [] }],
    modelo_aviamentos: [{ custo_previsto: 1.5 }, { custo_previsto: 2 }],
    modelo_grades: [{ variante_numero: 1, grades: { "34|PPP": 8 }, grade_total: 8, sobra_confirmada_por: "u1", sobra_confirmada_em: "2026-01-02T00:00:00Z", grade_total_por: "u2", grade_total_em: null }],
    cad: [],
  };
  it("sem lista = []; com lista: subcoleção por nome, foto do modelo, custo dos aviamentos, categoria do tecido 1 e a grade COM as marcas do card", () => {
    expect(modelosReaisDe(undefined, [])).toEqual([]);
    expect(modelosReaisDe(null, [])).toEqual([]);
    const [m] = modelosReaisDe([linha], [{ id: "s1", nome: "Sub A" }]);
    expect(m).toMatchObject({ id: "m1", ref: "VM0001", nome: "Vestido", subcolecao: "Sub A", subcolecao_id: "s1", linha_id: "l1", thumb_path: "f.jpg", categoria_tecido_id: "ct1", materiais_custo: 3.5 });
    expect(m.materiais).toHaveLength(1);
    expect(m.grade[1]).toMatchObject({ grade_total: 8, grades: { "34|PPP": 8 }, sobra_confirmada_por: "u1", grade_total_por: "u2" });
  });
});

describe("modelosReaisDe — a miniatura do card (thumb_path) segue a hierarquia do dono: modelo > croqui > desenho técnico > referência", () => {
  const base = { id: "m1", ref: "VM0001", nome: "Vestido", subcolecao: null, linha_id: null, modelo_tecidos: [], modelo_aviamentos: [], modelo_grades: [], cad: [] };
  const thumb = (cols: Record<string, unknown>) => modelosReaisDe([{ ...base, fotos_modelo: [], croqui_url: null, desenho_tecnico_url: null, fotos_referencia: [], ...cols }], [])[0].thumb_path;
  it("modelo só com croqui + desenho técnico: o croqui (antes o desenho técnico vencia)", () => {
    expect(thumb({ croqui_url: "croqui.jpg", desenho_tecnico_url: "desenho.jpg" })).toBe("croqui.jpg");
  });
  it("a foto do modelo vence tudo; sem nada, a referência é o último recurso; tudo vazio = null", () => {
    expect(thumb({ fotos_modelo: ["m.jpg"], croqui_url: "croqui.jpg", desenho_tecnico_url: "d.jpg", fotos_referencia: ["r.jpg"] })).toBe("m.jpg");
    expect(thumb({ desenho_tecnico_url: "d.jpg", fotos_referencia: ["r.jpg"] })).toBe("d.jpg");
    expect(thumb({ fotos_referencia: ["r.jpg"] })).toBe("r.jpg");
    expect(thumb({})).toBeNull();
  });
  it("vazio/espaços em qualquer posição PULA para a próxima (a 1ª foto NÃO vazia da lista)", () => {
    expect(thumb({ fotos_modelo: ["", "  ", "segunda.jpg"], croqui_url: "croqui.jpg" })).toBe("segunda.jpg");
    expect(thumb({ croqui_url: "  ", desenho_tecnico_url: "d.jpg" })).toBe("d.jpg");
    expect(thumb({ fotos_modelo: null, croqui_url: null, desenho_tecnico_url: "", fotos_referencia: ["", "r2.jpg"] })).toBe("r2.jpg");
  });
});

describe("PlanTecidoSheet — a fiação (asserções de fonte)", () => {
  const sheet = ler("src/components/plan-tecido/PlanTecidoSheet.tsx");

  it("o aviso do Realtime relê a árvore e a colecao e, DEPOIS da árvore chegar, também a lista de cards (`plan-tecido-modelos`)", () => {
    const i = sheet.indexOf("onMudancaServidor: () => {");
    expect(i).toBeGreaterThan(0);
    const bloco = sheet.slice(i, sheet.indexOf("\n  });", i));
    expect(bloco).toContain('qc.invalidateQueries({ queryKey: ["plan-tecido-arvore", colecaoId] });');
    expect(bloco).toContain('qc.invalidateQueries({ queryKey: ["plan-tecido-colecao", colecaoId] });');
    expect(bloco).toContain('qc.refetchQueries({ queryKey: ["plan-tecido-arvore", colecaoId] }, { cancelRefetch: false })');
    expect(bloco).toContain('.then(() => qc.invalidateQueries({ queryKey: ["plan-tecido-modelos", colecaoId] }));');
    expect(bloco.indexOf("plan-tecido-arvore")).toBeLessThan(bloco.indexOf("plan-tecido-modelos"));
  });

  it("o retry do P0409 usa `refazerAteFresco` nas 3 leituras, lê os valores do cache DEPOIS dela e monta a árvore com a lista RECÉM-LIDA (nunca com a do render do clique)", () => {
    const i = sheet.indexOf('if (e?.code === "P0409" && !retryRef.current');
    expect(i).toBeGreaterThan(0);
    const bloco = sheet.slice(i, sheet.indexOf("// `grade_nao_fecha: vN", i));
    expect(bloco).toContain("await refazerAteFresco(qc, [chaveArvore, chaveColecao, chaveModelos])");
    expect(bloco).toContain("const freshModelos = leituraFresca ? qc.getQueryData<any[]>(chaveModelos) : undefined;");
    expect(bloco).toContain("computeFreshArvore(seed, modelosReaisDe(freshModelos, freshSubNomes), freshSalvo ?? null, freshModelos, distOpts)");
    expect(bloco).not.toMatch(/await qc\.refetchQueries\(\{ queryKey: \["plan-tecido-(arvore|colecao)"/); // o padrão que terminava com o dado de antes
    expect(bloco).not.toContain("modelosDb as any[]"); // a lista do render do clique
    expect(bloco.indexOf("refazerAteFresco")).toBeLessThan(bloco.indexOf("revRef.current = "));
  });

  it("`computeFreshArvore` decide 'o card saiu' por `idsDeCardsVivos` (a lista fora de dia não conclui) e a carga passa `listaEmDia` (a diferença de `dataUpdatedAt` da lista e da árvore)", () => {
    expect(sheet).toContain("const validIds = idsDeCardsVivos(modelosDb, salvo, listaEmDia);");
    expect(sheet).toContain("const { data: modelosDb, dataUpdatedAt: modelosEm } = useQuery({");
    expect(sheet).toContain("const { data: salvo, dataUpdatedAt: salvoEm } = useQuery({");
    expect(sheet).toContain("const listaEmDia = listaDeCardsEmDia(modelosEm, salvoEm);");
    expect(sheet).toContain("computeFreshArvore(seed, modelosReais, salvo, modelosDb as any[], distOpts, listaEmDia)");
    expect(sheet).toContain("const listaMudou = listaEmDia !== listaEmDiaDaCargaRef.current;");
    // a árvore mais nova com card desconhecido relê a lista 1× por versão da árvore
    expect(sheet).toContain("cardsForaDaLista(modelosDb as any[], salvo).length === 0");
    expect(sheet).toContain('void qc.refetchQueries({ queryKey: ["plan-tecido-modelos", colecaoId] }, { cancelRefetch: false });');
  });

  it("I-1: com rascunho aberto a gravação alheia nova é mesclada MESMO com a fonte mudada — a pausa vale só para a re-semeadura (senão o 2º aviso seguinte era perdido e o `_rev_base` em dia mandava o rascunho velho)", () => {
    const i = sheet.indexOf("    if (dirty) {\n");
    expect(i).toBeGreaterThan(0);
    const bloco = sheet.slice(i, sheet.indexOf("      return;\n    }\n", sheet.indexOf("const result = mergeArvorePorSlot", i)));
    expect(bloco).toContain("if (fonteMudou && !salvoNovo) return;");
    expect(bloco).not.toMatch(/if \(fonteMudou\) return;/);
    expect(bloco.indexOf("if (!salvoNovo) return;")).toBeGreaterThan(bloco.indexOf("if (fonteMudou && !salvoNovo) return;"));
    expect(bloco).toContain("computeFreshArvore(seed, modelosReais, salvo, modelosDb as any[], distOpts, listaEmDia)");
    expect(bloco).toContain("const result = mergeArvorePorSlot(");
  });

  it("depois do Salvar a espera da lista junta-se à busca SUBSTITUTA (o eco do próprio Salvar invalida a lista e cancela a em andamento)", () => {
    const pos = sheet.slice(sheet.indexOf("async function atualizarDepoisDoSalvar"));
    const iInv = pos.indexOf("await invalidarBomVivo(modeloIds)");
    const iEsp = pos.indexOf('await esperarOciosas(qc, [["plan-tecido-modelos", colecaoId]]);');
    expect(iInv).toBeGreaterThan(0);
    expect(iEsp).toBeGreaterThan(iInv);
    expect(pos.indexOf('qc.setQueryData(["plan-tecido-arvore", colecaoId], arvoreNova)')).toBeGreaterThan(iEsp);
  });
});
