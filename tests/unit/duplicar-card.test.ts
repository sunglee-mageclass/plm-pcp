// Duplicar do Sheet vira lib compartilhada (Mural em Estilo & Engenharia, Task 9) — `src/lib/duplicar-card.ts`.
// O Sheet (`PlanejamentoDetail`) e o Mural ("card branco": a vaga vira card) usam o MESMO corpo. Aqui:
//   (1) sem `destino`: o INSERT é o de hoje (versao = maior+1, modelo_base_id = raiz da família, data_lancamento null, coleção/subcoleção/semana do original);
//   (2) com `destino`: os 5 campos do destino substituem os do original, EXATAMENTE como vierem (null fica null) — contrato do banco das vagas (Task 8):
//       a vaga só conclui com `modelo_base_id` não nulo, `created_at` depois da vaga e a MESMA `semana` e `subcolecao` da vaga;
//   (3) não herda REF nem lacrado; (4) falha ao gravar o BOM: lança com `etapaFalha = "tecidos"` e a cópia já criada fica (o INSERT já foi);
//   (5) `duplicarCardPorId` lê o card sozinho (o Mural só tem o id) e monta o draft pelo mesmo `draftFromModeloRow`;
//   (6) o `mutationFn` do Sheet só chama a lib (`onSuccess`/`onError` seguem no Sheet);
//   (7) correção 9a (I1): se a LEITURA do BOM da origem falha (`buscarModeloParaCopia` lança), o Duplicar lança ANTES do INSERT — nunca cria card com ficha vazia;
//   (8) correção 9a (I2): `destino.mes_id`/`destino.ano_id` (opcionais) substituem os do card base quando VÊM; sem eles, ficam os do base.
// O "cliente falso" imita só o que a lib usa do supabase-js: `from("modelos").select().or()` (família), `.insert().select().single()` e `.select().eq().single()`.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";

const h = vi.hoisted(() => ({
  log: [] as { op: string; tabela: string; arg?: unknown }[],
  familia: [] as { versao: number | null }[],
  erroFamilia: null as { message: string } | null,
  erroInsert: null as { message: string } | null,
  linhaOrigem: null as Record<string, unknown> | null,
  erroLeitura: null as { message: string } | null,
  novoId: "novo-1",
  origemBom: { observacoes_tecnicas: "obs da origem", custos_adicionais: [{ descricao: "bordado", valor: 5 }], proporcoes: { P: 2, M: 3 }, blocks: [], aviamentos: [], etiquetas: [], grades: [], obsBlocoLinhas: [] } as Record<string, unknown>,
  buscarBom: vi.fn(),
  gravarBom: vi.fn(),
  gravarTecidos: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => {
  const from = (tabela: string) => {
    const q: any = {
      select(cols: string) { h.log.push({ op: "select", tabela, arg: cols }); return q; },
      or(filtro: string) {
        h.log.push({ op: "or", tabela, arg: filtro });
        return Promise.resolve(h.erroFamilia ? { data: null, error: h.erroFamilia } : { data: h.familia, error: null });
      },
      eq(col: string, v: unknown) { h.log.push({ op: "eq", tabela, arg: [col, v] }); return q; },
      insert(payload: unknown) { h.log.push({ op: "insert", tabela, arg: payload }); return q; },
      single() {
        const inseriu = h.log.some((l) => l.op === "insert");
        if (inseriu) return Promise.resolve(h.erroInsert ? { data: null, error: h.erroInsert } : { data: { id: h.novoId }, error: null });
        return Promise.resolve(h.erroLeitura ? { data: null, error: h.erroLeitura } : { data: h.linhaOrigem, error: null });
      },
    };
    return q;
  };
  return { supabase: { from } };
});
vi.mock("@/components/desenvolvimento/importar/useModeloParaCopia", () => ({ buscarModeloParaCopia: h.buscarBom }));
vi.mock("@/components/planejamento/planejamento-detail/ficha/persistir-bom", () => ({
  gravarBomCompletoDuplicado: h.gravarBom,
  gravarTecidosIniciais: h.gravarTecidos,
}));

import { emptyDraft, draftFromModeloRow, type Draft } from "@/components/planejamento/modelo-shared";
import { camposParaDuplicar } from "@/components/planejamento/planejamento-detail/helpers";
import { EMBED_COLECAO } from "@/lib/colecao-rotulo";
import { duplicarCard, duplicarCardPorId, type DestinoDuplicar } from "@/lib/duplicar-card";

const insertDoLog = () => h.log.find((l) => l.op === "insert")?.arg as Record<string, any> | undefined;

/** Card ORIGINAL: coleção/subcoleção/semana/lançamento próprios, REF, e é a 2ª versão de uma família (raiz = "raiz-1"). */
const draftOriginal = (over: Partial<Draft> = {}): Draft => ({
  ...emptyDraft(),
  nome: "Vestido Lara",
  ref: "REF-001",
  colecao_id: "col-orig",
  colecao: "Verão 27",
  subcolecao: "Praia",
  semana: "S3",
  data_lancamento: "2027-01-10",
  data_lancamento_real: "2027-01-12",
  origem: "interno",
  versao: 2,
  modelo_base_id: "raiz-1",
  tecidos_planejados: ["art-1", "art-2"],
  ...over,
});

const destino = (over: Partial<DestinoDuplicar> = {}): DestinoDuplicar => ({
  colecao_id: "col-novo", colecao: "Inverno 27", subcolecao: "Montanha", semana: "S9", data_lancamento: "2027-06-14", ...over,
});

beforeEach(() => {
  h.log.length = 0;
  h.familia = [{ versao: 1 }, { versao: 3 }, { versao: 2 }];
  h.erroFamilia = null; h.erroInsert = null; h.erroLeitura = null; h.linhaOrigem = null; h.novoId = "novo-1";
  h.buscarBom.mockReset().mockResolvedValue(h.origemBom);
  h.gravarBom.mockReset().mockResolvedValue(undefined);
  h.gravarTecidos.mockReset().mockResolvedValue(undefined);
});

describe("duplicarCard — SEM destino (o Duplicar do Sheet, como hoje)", () => {
  it("payload igual ao de hoje: versao = maior+1, modelo_base_id = raiz, data_lancamento null, coleção/subcoleção/semana do original", async () => {
    const draft = draftOriginal();
    const r = await duplicarCard({ modeloId: "card-2", draft, isComprado: false, tecidosDaCopia: ["art-1", "art-2"] });
    expect(r).toEqual({ id: "novo-1" });
    // a família é lida pela RAIZ (raiz + cópias dela)
    expect(h.log.find((l) => l.op === "or")?.arg).toBe("id.eq.raiz-1,modelo_base_id.eq.raiz-1");
    // payload COMPLETO: o de `camposParaDuplicar` + os 5 campos fixos + o que vem do BOM da origem (nenhuma chave a mais, nenhuma a menos)
    expect(insertDoLog()).toStrictEqual({
      ...camposParaDuplicar(draft),
      status_planejamento: "em_planejamento",
      data_lancamento: null,
      data_lancamento_real: null,
      versao: 4,
      modelo_base_id: "raiz-1",
      proporcoes: { P: 2, M: 3 },
      custos_adicionais: [{ descricao: "bordado", valor: 5 }],
      observacoes_tecnicas: "obs da origem",
      tecidos_planejados: ["art-1", "art-2"],
    });
    const p = insertDoLog()!;
    expect([p.colecao_id, p.colecao, p.subcolecao, p.semana]).toEqual(["col-orig", "Verão 27", "Praia", "S3"]);
  });

  it("card raiz (sem modelo_base_id): a raiz da família é o próprio card aberto; versão = maior+1", async () => {
    h.familia = [{ versao: 1 }];
    await duplicarCard({ modeloId: "card-raiz", draft: draftOriginal({ versao: 1, modelo_base_id: null }), isComprado: false, tecidosDaCopia: [] });
    expect(h.log.find((l) => l.op === "or")?.arg).toBe("id.eq.card-raiz,modelo_base_id.eq.card-raiz");
    expect(insertDoLog()).toMatchObject({ modelo_base_id: "card-raiz", versao: 2 });
  });

  it("família com versão nula/vazia: parte de 1 (maior = 1) → nova versão = 2", async () => {
    h.familia = [{ versao: null }];
    await duplicarCard({ modeloId: "card-raiz", draft: draftOriginal({ modelo_base_id: null }), isComprado: false, tecidosDaCopia: [] });
    expect(insertDoLog()).toMatchObject({ versao: 2 });
  });

  it("BOM completo da origem: lê pelo card ABERTO e grava no card novo (não cai no fallback dos tecidos)", async () => {
    await duplicarCard({ modeloId: "card-2", draft: draftOriginal(), isComprado: false, tecidosDaCopia: ["art-1"] });
    expect(h.buscarBom).toHaveBeenCalledWith("card-2");
    expect(h.gravarBom).toHaveBeenCalledWith("novo-1", h.origemBom);
    expect(h.gravarTecidos).not.toHaveBeenCalled();
  });

  it("comprado (revenda/importado): não lê nem grava BOM manufaturado; leva a lista de tecidos inteira como veio", async () => {
    const lista = ["a", "b", "c", "d", "e"];
    await duplicarCard({ modeloId: "card-2", draft: draftOriginal({ origem: "revenda", tecidos_planejados: lista }), isComprado: true, tecidosDaCopia: lista });
    expect(h.buscarBom).not.toHaveBeenCalled();
    expect(h.gravarBom).not.toHaveBeenCalled();
    expect(h.gravarTecidos).not.toHaveBeenCalled();
    const p = insertDoLog()!;
    expect(p.tecidos_planejados).toEqual(lista);
    expect(p).not.toHaveProperty("proporcoes"); // o comprado não herda a grade/proporções do BOM
    expect(p).not.toHaveProperty("custos_adicionais");
  });

  it("BOM da origem com campos nulos: proporções {}, custos [] e observações '' (como hoje), sem cair no fallback", async () => {
    h.buscarBom.mockResolvedValue({ ...h.origemBom, proporcoes: null, custos_adicionais: null, observacoes_tecnicas: null });
    await duplicarCard({ modeloId: "c", draft: draftOriginal(), isComprado: false, tecidosDaCopia: ["x"] });
    expect(insertDoLog()).toMatchObject({ proporcoes: {}, custos_adicionais: [], observacoes_tecnicas: "" });
    expect(h.gravarTecidos).not.toHaveBeenCalled();
  });
});

describe("duplicarCard — COM destino (o card branco do Mural)", () => {
  it("colecao_id, colecao, subcolecao, semana e data_lancamento vêm do destino; o resto segue igual ao Duplicar", async () => {
    const draft = draftOriginal();
    await duplicarCard({ modeloId: "card-2", draft, isComprado: false, tecidosDaCopia: ["art-1"], destino: destino() });
    expect(insertDoLog()).toStrictEqual({
      ...camposParaDuplicar(draft),
      colecao_id: "col-novo",
      colecao: "Inverno 27",
      subcolecao: "Montanha",
      semana: "S9",
      data_lancamento: "2027-06-14",
      data_lancamento_real: null,
      status_planejamento: "em_planejamento",
      versao: 4,
      modelo_base_id: "raiz-1",
      proporcoes: { P: 2, M: 3 },
      custos_adicionais: [{ descricao: "bordado", valor: 5 }],
      observacoes_tecnicas: "obs da origem",
      tecidos_planejados: ["art-1"],
    });
  });

  it("subcolecao/semana NULOS do destino chegam NULOS (nem o '' do draft, nem o valor do original vazam)", async () => {
    // o draft real traz '' para vazio (`draftFromModeloRow`): o destino null tem de ganhar dos dois
    const draft = draftOriginal({ subcolecao: "", semana: "" });
    await duplicarCard({ modeloId: "card-2", draft, isComprado: false, tecidosDaCopia: [], destino: destino({ subcolecao: null, semana: null, data_lancamento: null }) });
    const p = insertDoLog()!;
    expect(p.subcolecao).toBeNull();
    expect(p.semana).toBeNull();
    expect(p.data_lancamento).toBeNull();
    expect(p.colecao_id).toBe("col-novo");
    // e com o original PREENCHIDO o resultado é o mesmo (nada herdado)
    h.log.length = 0;
    await duplicarCard({ modeloId: "card-2", draft: draftOriginal(), isComprado: false, tecidosDaCopia: [], destino: destino({ subcolecao: null, semana: null }) });
    expect(insertDoLog()).toMatchObject({ subcolecao: null, semana: null });
  });

  it("subcolecao/semana com texto vão idênticos (sem trim, sem trocar por outra coisa) — o banco das vagas compara o nome exato", async () => {
    await duplicarCard({ modeloId: "card-2", draft: draftOriginal(), isComprado: false, tecidosDaCopia: [], destino: destino({ subcolecao: "Praia ", semana: "S 3" }) });
    expect(insertDoLog()).toMatchObject({ subcolecao: "Praia ", semana: "S 3" });
  });

  it("contrato da vaga: modelo_base_id NUNCA nulo (raiz da família) e created_at fica por conta do banco (nasce DEPOIS da vaga)", async () => {
    // card que JÁ é uma cópia → a raiz dele
    await duplicarCard({ modeloId: "card-2", draft: draftOriginal({ modelo_base_id: "raiz-1" }), isComprado: false, tecidosDaCopia: [], destino: destino() });
    expect(insertDoLog()!.modelo_base_id).toBe("raiz-1");
    expect(insertDoLog()).not.toHaveProperty("created_at");
    // card RAIZ (modelo_base_id nulo no banco) → a raiz é ele mesmo
    h.log.length = 0;
    await duplicarCard({ modeloId: "card-raiz", draft: draftOriginal({ modelo_base_id: null }), isComprado: false, tecidosDaCopia: [], destino: destino() });
    expect(insertDoLog()!.modelo_base_id).toBe("card-raiz");
    expect(insertDoLog()!.modelo_base_id).not.toBeNull();
  });

  it("o destino não muda quem é o BOM: lê o card base e grava no card novo", async () => {
    await duplicarCard({ modeloId: "card-2", draft: draftOriginal(), isComprado: false, tecidosDaCopia: [], destino: destino() });
    expect(h.buscarBom).toHaveBeenCalledWith("card-2");
    expect(h.gravarBom).toHaveBeenCalledWith("novo-1", h.origemBom);
  });

  it("mes_id/ano_id do destino (quando vêm) substituem os do card base; o resto do payload não muda", async () => {
    const draft = draftOriginal({ mes_id: "mes-base", ano_id: "ano-base" });
    await duplicarCard({ modeloId: "card-2", draft, isComprado: false, tecidosDaCopia: ["art-1"], destino: destino({ mes_id: "mes-novo", ano_id: "ano-novo" }) });
    expect(insertDoLog()).toStrictEqual({
      ...camposParaDuplicar(draft),
      mes_id: "mes-novo",
      ano_id: "ano-novo",
      colecao_id: "col-novo",
      colecao: "Inverno 27",
      subcolecao: "Montanha",
      semana: "S9",
      data_lancamento: "2027-06-14",
      data_lancamento_real: null,
      status_planejamento: "em_planejamento",
      versao: 4,
      modelo_base_id: "raiz-1",
      proporcoes: { P: 2, M: 3 },
      custos_adicionais: [{ descricao: "bordado", valor: 5 }],
      observacoes_tecnicas: "obs da origem",
      tecidos_planejados: ["art-1"],
    });
  });

  it("destino SEM mes_id/ano_id: ficam os do card base (como hoje); a chave não aparece nem some do INSERT", async () => {
    const draft = draftOriginal({ mes_id: "mes-base", ano_id: "ano-base" });
    await duplicarCard({ modeloId: "card-2", draft, isComprado: false, tecidosDaCopia: [], destino: destino() });
    expect(insertDoLog()).toMatchObject({ mes_id: "mes-base", ano_id: "ano-base" });
    // card base sem mês/ano: a chave segue como o Draft a traz (null), sem virar undefined
    h.log.length = 0;
    await duplicarCard({ modeloId: "card-2", draft: draftOriginal({ mes_id: null, ano_id: null }), isComprado: false, tecidosDaCopia: [], destino: destino() });
    expect(insertDoLog()).toMatchObject({ mes_id: null, ano_id: null });
  });

  it("só um dos dois vem (mes_id sem ano_id): troca só o que veio", async () => {
    const draft = draftOriginal({ mes_id: "mes-base", ano_id: "ano-base" });
    await duplicarCard({ modeloId: "card-2", draft, isComprado: false, tecidosDaCopia: [], destino: destino({ mes_id: "mes-novo" }) });
    expect(insertDoLog()).toMatchObject({ mes_id: "mes-novo", ano_id: "ano-base" });
    h.log.length = 0;
    await duplicarCard({ modeloId: "card-2", draft, isComprado: false, tecidosDaCopia: [], destino: destino({ ano_id: "ano-novo" }) });
    expect(insertDoLog()).toMatchObject({ mes_id: "mes-base", ano_id: "ano-novo" });
  });

  it("mes_id/ano_id NULOS no destino (coleção sem mês/ano) chegam nulos: o que veio ganha do card base, null inclusive", async () => {
    const draft = draftOriginal({ mes_id: "mes-base", ano_id: "ano-base" });
    await duplicarCard({ modeloId: "card-2", draft, isComprado: false, tecidosDaCopia: [], destino: destino({ mes_id: null, ano_id: null }) });
    expect(insertDoLog()).toMatchObject({ mes_id: null, ano_id: null });
  });

  it("sem destino nenhum (Sheet): mes_id/ano_id do card base seguem como estão", async () => {
    const draft = draftOriginal({ mes_id: "mes-base", ano_id: "ano-base" });
    await duplicarCard({ modeloId: "card-2", draft, isComprado: false, tecidosDaCopia: [] });
    expect(insertDoLog()).toMatchObject({ mes_id: "mes-base", ano_id: "ano-base" });
  });
});

describe("duplicarCard — não herda REF nem lacrado", () => {
  it("REF, título da página, preço anterior, lacrado, lacrado_em e lacrado_por_nome ficam FORA do INSERT (com e sem destino)", async () => {
    const sujo = { ...draftOriginal({ titulo_pagina: "Titulo", preco_anterior: 99 }), lacrado: true, lacrado_em: "2027-01-01", lacrado_por_nome: "Ana" } as Draft;
    for (const d of [undefined, destino()]) {
      h.log.length = 0;
      await duplicarCard({ modeloId: "card-2", draft: sujo, isComprado: false, tecidosDaCopia: [], destino: d });
      const p = insertDoLog()!;
      for (const k of ["ref", "titulo_pagina", "preco_anterior", "lacrado", "lacrado_em", "lacrado_por_nome"]) expect(p, k).not.toHaveProperty(k);
    }
  });
});

describe("duplicarCard — falhas", () => {
  it("falha ao gravar o BOM: lança com etapaFalha = 'tecidos', o INSERT já foi feito e o erro leva o id do card já criado", async () => {
    const erroBom = new Error("rpc caiu");
    h.gravarBom.mockRejectedValue(erroBom);
    const erro = await duplicarCard({ modeloId: "card-2", draft: draftOriginal(), isComprado: false, tecidosDaCopia: [] }).catch((e) => e);
    expect(erro).toBe(erroBom); // o MESMO erro (a mensagem original chega ao toast/log)
    expect(erro.etapaFalha).toBe("tecidos");
    expect(erro.cardCriadoId).toBe("novo-1");
    expect(h.log.filter((l) => l.op === "insert")).toHaveLength(1); // a cópia existe: nada desfaz
  });

  it("fallback (BOM da origem NÃO lido por `isComprado`, mas o card não é comprado): grava só os tecidos; a falha dele também vira etapaFalha = 'tecidos'", async () => {
    // `isComprado` (estado do Sheet) e `origem` do payload (draft) são duas checagens separadas: se divergem, o BOM não é lido e o fallback grava só os tecidos
    h.gravarTecidos.mockRejectedValue(new Error("sem tecidos"));
    const erro = await duplicarCard({ modeloId: "card-2", draft: draftOriginal({ origem: "interno" }), isComprado: true, tecidosDaCopia: ["art-1"] }).catch((e) => e);
    expect(h.buscarBom).not.toHaveBeenCalled();
    expect(h.gravarTecidos).toHaveBeenCalledWith("novo-1", ["art-1"]);
    expect(erro.etapaFalha).toBe("tecidos");
    expect(erro.cardCriadoId).toBe("novo-1");
  });

  it("erro ao ler a família: lança o erro do servidor e NADA é inserido", async () => {
    h.erroFamilia = { message: "sem acesso" };
    await expect(duplicarCard({ modeloId: "c", draft: draftOriginal(), isComprado: false, tecidosDaCopia: [] })).rejects.toBe(h.erroFamilia);
    expect(h.log.some((l) => l.op === "insert")).toBe(false);
  });

  it("leitura do BOM da origem FALHA (`buscarModeloParaCopia` lança): lança o MESMO erro, NADA é inserido, sem etapaFalha, sem gravar ficha vazia", async () => {
    const erroLeituraBom = new Error("modelo_tecidos: timeout");
    h.buscarBom.mockRejectedValue(erroLeituraBom);
    const erro = await duplicarCard({ modeloId: "card-2", draft: draftOriginal(), isComprado: false, tecidosDaCopia: ["art-1"] }).catch((e) => e);
    expect(erro).toBe(erroLeituraBom);
    expect(h.log.some((l) => l.op === "insert")).toBe(false); // o card NÃO nasce (a ficha vazia nunca é copiada dizendo "Card duplicado")
    expect(erro.etapaFalha).toBeUndefined(); // não é "card criado sem tecidos": nada foi criado
    expect(erro.cardCriadoId).toBeUndefined();
    expect(h.gravarBom).not.toHaveBeenCalled();
    expect(h.gravarTecidos).not.toHaveBeenCalled();
  });

  it("leitura do BOM falha com destino (Mural): idem — nada inserido, o erro sobe sem etapaFalha", async () => {
    h.buscarBom.mockRejectedValue(new Error("RLS"));
    const erro = await duplicarCard({ modeloId: "card-2", draft: draftOriginal(), isComprado: false, tecidosDaCopia: [], destino: destino() }).catch((e) => e);
    expect(erro.message).toBe("RLS");
    expect(h.log.some((l) => l.op === "insert")).toBe(false);
    expect(erro.etapaFalha).toBeUndefined();
  });

  it("erro no INSERT: lança sem etapaFalha (o card NÃO foi criado) e o BOM não roda", async () => {
    h.erroInsert = { message: "ncm invalido" };
    const erro = await duplicarCard({ modeloId: "c", draft: draftOriginal(), isComprado: false, tecidosDaCopia: [] }).catch((e) => e);
    expect(erro).toBe(h.erroInsert);
    expect(erro.etapaFalha).toBeUndefined();
    expect(h.gravarBom).not.toHaveBeenCalled();
  });
});

describe("duplicarCardPorId — o Mural só tem o id do card base", () => {
  const linha = (over: Record<string, unknown> = {}) => ({
    id: "base-9", nome: "Saia Mar", ref: "REF-9", origem: "interno", colecao: "Verão 27", colecao_id: "col-orig", subcolecao: null, semana: null,
    versao: 1, modelo_base_id: null, tecidos_planejados: ["a1", "a2", "a3", "a4"], data_lancamento: "2027-01-10", colecoes: { nome: "Verão 27" }, ...over,
  });

  it("lê o card (select * + embed da coleção), monta o draft por `draftFromModeloRow` e duplica com o destino", async () => {
    h.linhaOrigem = linha();
    h.familia = [{ versao: 1 }];
    const r = await duplicarCardPorId("base-9", destino());
    expect(r).toEqual({ id: "novo-1" });
    const leitura = h.log.find((l) => l.op === "select" && l.arg !== "versao");
    expect(leitura?.arg).toBe(`*, ${EMBED_COLECAO}`);
    expect(h.log.find((l) => l.op === "eq")?.arg).toEqual(["id", "base-9"]);
    const draft = draftFromModeloRow(h.linhaOrigem);
    expect(insertDoLog()).toStrictEqual({
      ...camposParaDuplicar(draft),
      colecao_id: "col-novo", colecao: "Inverno 27", subcolecao: "Montanha", semana: "S9", data_lancamento: "2027-06-14",
      data_lancamento_real: null, status_planejamento: "em_planejamento", versao: 2, modelo_base_id: "base-9",
      proporcoes: { P: 2, M: 3 }, custos_adicionais: [{ descricao: "bordado", valor: 5 }], observacoes_tecnicas: "obs da origem",
      tecidos_planejados: ["a1", "a2", "a3"], // sem a ficha carregada: os 3 primeiros, como o Sheet
    });
    expect(h.buscarBom).toHaveBeenCalledWith("base-9");
    expect(h.gravarBom).toHaveBeenCalledWith("novo-1", h.origemBom);
  });

  it("card comprado (revenda/importado): a lista de tecidos vai INTEIRA (o Sheet não trunca o comprado) e sem BOM", async () => {
    h.linhaOrigem = linha({ origem: "importado" });
    await duplicarCardPorId("base-9", destino());
    expect(insertDoLog()!.tecidos_planejados).toEqual(["a1", "a2", "a3", "a4"]);
    expect(h.buscarBom).not.toHaveBeenCalled();
    expect(h.gravarBom).not.toHaveBeenCalled();
  });

  it("subcolecao/semana nulos do destino chegam nulos mesmo com o card base sem eles", async () => {
    h.linhaOrigem = linha();
    await duplicarCardPorId("base-9", destino({ subcolecao: null, semana: null }));
    expect(insertDoLog()).toMatchObject({ subcolecao: null, semana: null });
  });

  it("falha do BOM chega com etapaFalha = 'tecidos' e o id do card criado (o Mural sabe que a cópia existe)", async () => {
    h.linhaOrigem = linha();
    h.gravarBom.mockRejectedValue(new Error("boom"));
    const erro = await duplicarCardPorId("base-9", destino()).catch((e) => e);
    expect(erro.etapaFalha).toBe("tecidos");
    expect(erro.cardCriadoId).toBe("novo-1");
  });

  it("leitura do BOM do card base falha: o erro sobe e o card branco NÃO nasce", async () => {
    h.linhaOrigem = linha();
    h.buscarBom.mockRejectedValue(new Error("rede caiu"));
    const erro = await duplicarCardPorId("base-9", destino()).catch((e) => e);
    expect(erro.message).toBe("rede caiu");
    expect(erro.etapaFalha).toBeUndefined();
    expect(h.log.some((l) => l.op === "insert")).toBe(false);
  });

  it("card base que não existe (ou sem acesso): lança o erro da leitura e não insere nada", async () => {
    h.erroLeitura = { message: "PGRST116" };
    await expect(duplicarCardPorId("sumiu", destino())).rejects.toBe(h.erroLeitura);
    expect(h.log.some((l) => l.op === "insert")).toBe(false);
  });
});

describe("Sheet — o mutationFn só chama a lib", () => {
  const sheet = readFileSync("src/components/planejamento/PlanejamentoDetail.tsx", "utf8");

  it("duplicate.mutationFn chama duplicarCard({ modeloId, draft, isComprado, tecidosDaCopia }) e não grava mais nada por conta própria", () => {
    expect(sheet).toMatch(/await duplicarCard\(\{ modeloId, draft, isComprado, tecidosDaCopia \}\);/);
    expect(sheet).not.toMatch(/gravarBomCompletoDuplicado|buscarModeloParaCopia|gravarTecidosIniciais|camposParaDuplicar\(/);
    expect(sheet).not.toMatch(/from\("modelos"\)\s*\.insert/);
  });

  it("onSuccess/onError do Duplicar seguem no Sheet (toast, NCM, convite a salvar de novo na falha dos tecidos)", () => {
    expect(sheet).toContain('toast.success("Card duplicado")');
    expect(sheet).toContain('e?.etapaFalha === "tecidos"');
    expect(sheet).toContain("ncmParaDuplicar(draft.ncm).aviso");
  });

  it("o tecidosDaCopia continua calculado no Sheet: ficha carregada = artigos principais; senão os 3 primeiros; comprado = lista inteira", () => {
    expect(sheet).toMatch(/isComprado\s*\?\s*draft\.tecidos_planejados\s*:\s*fichaRef\.current\.carregado\s*\?\s*artigosTecidoPrincipais\(fichaRef\.current\.estado\.blocks\)\s*:\s*draft\.tecidos_planejados\.slice\(0, 3\)/);
  });
});
