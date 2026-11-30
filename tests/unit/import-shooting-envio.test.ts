// Importar — Fase C, Task 3: o CANAL do shooting no engine. Depois de gravar o produto, `shooting_definir(_modelo_id, _por_variante)` só do
// que MUDA; sem CQ = aviso (o produto segue gravado); shooting nunca vai ao `_cabecalho`; falha de uma entidade não derruba as outras.
import { describe, it, expect, vi } from "vitest";
import { agregar } from "@/lib/import/aggregate";
import { importar } from "@/lib/import/engine";
import { produtoDescriptor } from "@/lib/import/entities/produto.descriptor";
import { enviarShootingDaEntidade } from "@/lib/import/shooting-envio";
import type { EntidadeAgregada, LookupMaps, RawRow, ShootingPorCor } from "@/lib/import/types";
import { fakeSbTabelas, type ChamadaRpc } from "./import-fake-sb";

vi.mock("@/lib/storage-tenant", () => ({ uploadToBucket: vi.fn(async () => "x/y.jpg") }));

const maps: LookupMaps = {
  grupos: new Map([["roupas", "grp-roupas"]]),
  categorias: new Map([["camisa", "cat-camisa"]]),
  sub1: new Map(), sub2: new Map(), colecoes: new Map(), linhas: new Map(),
  categorias_tecido: new Map(), materiais_aviamento: new Map(),
  cores: new Map([["azul", "cor-azul"], ["branco", "cor-branco"]]), apelidos: new Map(),
  fornecedores: new Map([["silva", ["emp-silva"]]]), representantes: new Map(),
  tamanhos: new Map(),
  keywords_padrao: new Map([["valor", "moda"]]),
};

const prod = (id: string, nome: string, ref: string, modeloId: string | null) => ({
  id, tenant_id: "t1", nome, ref, ref_fornecedor: null, modelo_id: modeloId,
  empresa_id: "emp-silva", empresas: { nome_fantasia: "Silva" }, grupo_id: "grp-roupas", categoria_id: "cat-camisa",
  subcategoria1_id: null, subcategoria2_id: null, colecao_id: null, subcolecao: null, composicao: null, linha_id: null,
  categoria_tecido_id: null, material_aviamento_id: null, tamanho_tipo: "letra",
  produto_acabado_variantes: [{ cor_id: "cor-azul", cor_apelido_id: null, ordem: 3 }, { cor_id: "cor-branco", cor_apelido_id: null, ordem: 5 }],
});
const PAS = [prod("pa1", "Vestido Suelen", "PRVE00000012", "m1"), prod("pa2", "Saia Mary", "PRSA00000013", "m2")];
const cardsDe = (ids: string[]) => ids.map((id) => ({ id, tenant_id: "t1", nome: id, titulo_pagina: null, preco_anterior: null, keywords: null, preco_venda: 150, ncm: null }));
const cad = (modelo: string, comCq: boolean, sv: unknown = {}) => ({
  id: `cad-${modelo}`, modelo_id: modelo, created_at: "2026-10-01T00:00:00Z",
  controle_qualidade: comCq ? [{ id: `cq-${modelo}`, created_at: "2026-10-02T00:00:00Z", shooting_variantes: sv }] : [],
});
const tabelas = (cads: unknown[]) => ({
  produtos_acabados: PAS, produtos_importados: [], modelo_skus: [], cad: cads, modelos: cardsDe(["m1", "m2"]),
  tenants: [{ id: "t1", nome: "Ave Rara" }],
  grupos_produto: [{ id: "grp-roupas", nome: "Roupas" }], categorias_produto: [{ id: "cat-camisa", nome: "Camisa" }],
});

const linha = (ref: string, nome: string, cor: string, sh?: ShootingPorCor): RawRow =>
  ({ __linha: 2, tipo: "revenda", nome, ref, grupo: "Roupas", categoria: "Camisa", cor_base: cor, ...(sh ? { _shootingImport: sh } : {}) }) as RawRow;
const SH: ShootingPorCor = {
  "azul::": { rotulo: "Azul", foto: true, data: "2026-11-20" },
  "branco::": { rotulo: "Branco", foto: true, data: "2026-12-05" },
};
const CQ_AZUL_IGUAL = { 3: { foto: true, data: "2026-11-20" } }; // azul já igual à planilha; branco (ordem 5) muda

const resp = (shooting: (a: Record<string, unknown>) => { data?: unknown; error?: unknown } = () => ({ data: { status: "ok" } })) =>
  (fn: string, args: Record<string, unknown>) => {
    if (fn === "modelos_versao_anterior") return { data: [] };
    if (fn === "shooting_definir") return shooting(args);
    if (fn === "importar_produto_linha") return { data: { acao: "complementado", produto_id: String(args._alvo_id ?? "novo") } };
    return {};
  };

async function preparar(linhas: RawRow[], tab: Record<string, unknown[]>, chamadas: ChamadaRpc[], r = resp()) {
  const ag = agregar(produtoDescriptor, linhas, maps);
  const sb = fakeSbTabelas(tab, { respostaRpc: r, chamadas });
  await produtoDescriptor.analisarBanco!(sb, ag.entidades);
  chamadas.length = 0; // só interessa o que o ENGINE chama
  return { sb, ents: ag.entidades as EntidadeAgregada[] };
}
const shootingCalls = (c: ChamadaRpc[]) => c.filter((x) => x.fn === "shooting_definir");
const duasCores = () => [linha("PRVE00000012", "Vestido Suelen", "Azul", SH), linha("PRVE00000012", "Vestido Suelen", "Branco", SH)];

describe("engine — canal do shooting (Fase C, task 3)", () => {
  it("com CQ e cores que mudam: grava o produto E chama shooting_definir com {ordem:{foto,data}} só do que muda", async () => {
    const chamadas: ChamadaRpc[] = [];
    const { sb, ents } = await preparar(duasCores(), tabelas([cad("m1", true, CQ_AZUL_IGUAL)]), chamadas);
    const rep = await importar(sb, produtoDescriptor, ents, new Map());
    expect(rep.itens).toHaveLength(1);
    expect(rep.itens[0]).toMatchObject({ status: "complementado", alvoId: "pa1", shootingCores: 1 });
    expect(rep.itens[0].avisoShooting).toBeUndefined();
    const sh = shootingCalls(chamadas);
    expect(sh).toHaveLength(1);
    expect(sh[0].args).toEqual({ _modelo_id: "m1", _por_variante: { 5: { foto: true, data: "2026-12-05" } } }); // modelo = o CARD (m1), não o produto
    // ordem: o produto grava ANTES do shooting
    expect(chamadas.map((c) => c.fn)).toEqual(["importar_produto_linha", "shooting_definir"]);
  });

  it("shooting NÃO vaza para o `_cabecalho`/`_variantes` da importar_produto_linha", async () => {
    const chamadas: ChamadaRpc[] = [];
    const { sb, ents } = await preparar(duasCores(), tabelas([cad("m1", true, CQ_AZUL_IGUAL)]), chamadas);
    await importar(sb, produtoDescriptor, ents, new Map());
    const rpc = chamadas.find((c) => c.fn === "importar_produto_linha")!;
    expect(JSON.stringify(rpc.args._cabecalho)).not.toMatch(/shooting/i);
    expect(JSON.stringify(rpc.args._variantes)).not.toMatch(/shooting/i);
  });

  it("sem CQ (sem_cq no diff): o produto fica GRAVADO + aviso do shooting; NÃO chama a RPC", async () => {
    const chamadas: ChamadaRpc[] = [];
    const { sb, ents } = await preparar(duasCores(), tabelas([cad("m1", false)]), chamadas);
    const rep = await importar(sb, produtoDescriptor, ents, new Map());
    expect(rep.itens[0].status).toBe("complementado");
    expect(rep.complementados).toBe(1);
    expect(rep.erros).toBe(0);
    expect(rep.itens[0].avisoShooting).toBe("shooting ignorado: sem Controle de Qualidade");
    expect(rep.itens[0].shootingCores).toBeUndefined();
    expect(shootingCalls(chamadas)).toHaveLength(0);
  });

  it("a RPC devolve sem_cq (CQ sumiu entre a análise e o envio): produto gravado + aviso; sem derrubar", async () => {
    const chamadas: ChamadaRpc[] = [];
    const { sb, ents } = await preparar(
      duasCores(), tabelas([cad("m1", true, CQ_AZUL_IGUAL)]), chamadas,
      resp(() => ({ data: { status: "erro", motivo: "sem_cq" } })),
    );
    const rep = await importar(sb, produtoDescriptor, ents, new Map());
    expect(rep.itens[0]).toMatchObject({ status: "complementado", avisoShooting: "shooting ignorado: sem Controle de Qualidade" });
    expect(rep.itens[0].shootingCores).toBeUndefined();
    expect(rep.erros).toBe(0);
  });

  it.each([
    ["data_invalida", "shooting ignorado: data de shooting inválida"],
    ["nao_encontrado_nesta_loja", "shooting ignorado: modelo não encontrado nesta loja"],
  ])("outro motivo ASCII (%s) → aviso próprio, produto gravado", async (motivo, aviso) => {
    const chamadas: ChamadaRpc[] = [];
    const { sb, ents } = await preparar(
      duasCores(), tabelas([cad("m1", true, CQ_AZUL_IGUAL)]), chamadas,
      resp(() => ({ data: { status: "erro", motivo } })),
    );
    const rep = await importar(sb, produtoDescriptor, ents, new Map());
    expect(rep.itens[0]).toMatchObject({ status: "complementado", avisoShooting: aviso });
  });

  it("reimportar SEM editar (planilha igual ao banco) → diff vazio → NÃO chama shooting_definir e não há aviso", async () => {
    const chamadas: ChamadaRpc[] = [];
    const igual: ShootingPorCor = { "azul::": { rotulo: "Azul", foto: true, data: "2026-11-20" } };
    const { sb, ents } = await preparar([linha("PRVE00000012", "Vestido Suelen", "Azul", igual)], tabelas([cad("m1", true, CQ_AZUL_IGUAL)]), chamadas);
    const rep = await importar(sb, produtoDescriptor, ents, new Map());
    expect(shootingCalls(chamadas)).toHaveLength(0);
    expect(rep.itens[0].avisoShooting).toBeUndefined();
    expect(rep.itens[0].shootingCores).toBeUndefined();
  });

  it("planilha sem shooting → nenhuma chamada nem aviso", async () => {
    const chamadas: ChamadaRpc[] = [];
    const { sb, ents } = await preparar([linha("PRVE00000012", "Vestido Suelen", "Azul")], tabelas([cad("m1", true, CQ_AZUL_IGUAL)]), chamadas);
    const rep = await importar(sb, produtoDescriptor, ents, new Map());
    expect(shootingCalls(chamadas)).toHaveLength(0);
    expect(rep.itens[0]).toMatchObject({ status: "complementado" });
    expect(rep.itens[0].avisoShooting).toBeUndefined();
  });

  it("item NOVO (sem alvo) com shooting preenchido → produto criado + aviso sem CQ; não chama shooting_definir", async () => {
    const chamadas: ChamadaRpc[] = [];
    const sb = fakeSbTabelas({}, { chamadas, respostaRpc: resp() });
    const ag = agregar(produtoDescriptor, [linha("", "Produto Inédito", "Azul", SH)], maps);
    const rep = await importar(sb, produtoDescriptor, ag.entidades as EntidadeAgregada[], new Map());
    expect(rep.itens[0].status).not.toBe("erro");
    expect(rep.itens[0].avisoShooting).toBe("shooting ignorado: sem Controle de Qualidade");
    expect(shootingCalls(chamadas)).toHaveLength(0);
  });

  it("erro de rede/exceção do shooting numa entidade NÃO derruba a outra (nem o produto dela)", async () => {
    const chamadas: ChamadaRpc[] = [];
    const sh2: ShootingPorCor = { "azul::": { rotulo: "Azul", foto: true, data: "2026-12-01" } }; // muda (banco: vazio)
    const { sb, ents } = await preparar(
      [linha("PRVE00000012", "Vestido Suelen", "Azul", sh2), linha("PRSA00000013", "Saia Mary", "Azul", sh2)],
      tabelas([cad("m1", true, {}), cad("m2", true, {})]), chamadas,
      // 1ª entidade (m1): o fetch estoura; 2ª (m2): ok
      resp((a) => { if (a._modelo_id === "m1") throw new Error("Failed to fetch"); return { data: { status: "ok" } }; }),
    );
    expect(ents).toHaveLength(2);
    const rep = await importar(sb, produtoDescriptor, ents, new Map());
    expect(rep.erros).toBe(0);
    expect(rep.complementados).toBe(2);
    const a = rep.itens.find((i) => i.alvoId === "pa1")!;
    const b = rep.itens.find((i) => i.alvoId === "pa2")!;
    expect(a.status).toBe("complementado");
    expect(a.avisoShooting).toMatch(/^shooting não gravado:/);
    expect(a.shootingCores).toBeUndefined();
    expect(b).toMatchObject({ status: "complementado", shootingCores: 1 });
    expect(b.avisoShooting).toBeUndefined();
  });

  it("erro retornado pelo supabase ({error}) também vira aviso, não erro do item", async () => {
    const chamadas: ChamadaRpc[] = [];
    const { sb, ents } = await preparar(
      duasCores(), tabelas([cad("m1", true, CQ_AZUL_IGUAL)]), chamadas,
      resp(() => ({ error: { message: "boom" } })),
    );
    const rep = await importar(sb, produtoDescriptor, ents, new Map());
    expect(rep.itens[0].status).toBe("complementado");
    expect(rep.itens[0].avisoShooting).toMatch(/^shooting não gravado:/);
    expect(rep.erros).toBe(0);
  });

  it("produto que FALHOU (erro) não manda shooting", async () => {
    const chamadas: ChamadaRpc[] = [];
    const { sb, ents } = await preparar(
      duasCores(), tabelas([cad("m1", true, CQ_AZUL_IGUAL)]), chamadas,
      (fn, a) => (fn === "importar_produto_linha" ? { error: { message: "recusado" } } : resp()(fn, a)),
    );
    const rep = await importar(sb, produtoDescriptor, ents, new Map());
    expect(rep.erros).toBe(1);
    expect(shootingCalls(chamadas)).toHaveLength(0);
  });

  it("cor que o produto não tem: aviso 'cor não encontrada (Rosa)' + as outras cores seguem gravando", async () => {
    const chamadas: ChamadaRpc[] = [];
    const sh: ShootingPorCor = { "branco::": { rotulo: "Branco", foto: true }, "rosa::": { rotulo: "Rosa", foto: true } };
    const m2: LookupMaps = { ...maps, cores: new Map([["azul", "cor-azul"], ["branco", "cor-branco"], ["rosa", "cor-rosa"]]) };
    const ag = agregar(produtoDescriptor, [linha("PRVE00000012", "Vestido Suelen", "Branco", sh), linha("PRVE00000012", "Vestido Suelen", "Rosa", sh)], m2);
    const sb = fakeSbTabelas(tabelas([cad("m1", true, {})]), { respostaRpc: resp(), chamadas });
    await produtoDescriptor.analisarBanco!(sb, ag.entidades);
    chamadas.length = 0;
    const rep = await importar(sb, produtoDescriptor, ag.entidades as EntidadeAgregada[], new Map());
    expect(shootingCalls(chamadas)[0].args._por_variante).toEqual({ 5: { foto: true } });
    expect(rep.itens[0]).toMatchObject({ shootingCores: 1, avisoShooting: "shooting ignorado: cor não encontrada no produto (Rosa)" });
  });
});

describe("enviarShootingDaEntidade — unidade", () => {
  it("entidade sem shooting → null (nada a relatar)", async () => {
    const ag = agregar(produtoDescriptor, [linha("PRVE00000012", "Vestido Suelen", "Azul")], maps);
    expect(await enviarShootingDaEntidade({} as never, ag.entidades[0] as EntidadeAgregada, undefined)).toBeNull();
  });
  it("item novo com planilha 'Não'/sem data (nada preenchido) → null (sem aviso à toa)", async () => {
    const vazio: ShootingPorCor = { "azul::": { rotulo: "Azul", foto: false, data: null } };
    const ag = agregar(produtoDescriptor, [linha("", "Novo", "Azul", vazio)], maps);
    expect(await enviarShootingDaEntidade({} as never, ag.entidades[0] as EntidadeAgregada, undefined)).toBeNull();
  });
});
