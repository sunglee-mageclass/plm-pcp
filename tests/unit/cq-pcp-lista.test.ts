// @vitest-environment happy-dom
// Lista PCP › CQ (Deploy F, Tarefa 13): o hook de carga (`useCqPcpLista`) e a tela (`pcp.cq.index.tsx`).
// Três camadas: (1) as funções PURAS do hook (linha crua → `CqPcpItem`, quem entra, config da loja); (2) o hook de verdade com o `supabase` simulado
// (carregando × erro × vazio); (3) a tela de verdade (erro de carga ≠ lista vazia, filtros, agrupamento, clicar põe `?modelo=` na URL).
// Regra do dono: "erro de carga NUNCA vira lista vazia" (docs/regras/colaboracao-e-carga.md).
import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { act, createContext, createElement, useContext, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { CQ_PCP_PADRAO } from "@/lib/config-loja-colab";
import type { CqPcpConfig } from "@/lib/cq-pcp";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = process.cwd(); // o vitest roda na raiz do projeto (no happy-dom `import.meta.url` não é file:)
const lerFonte = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// ── Fixtures: a linha CRUA que o `select` devolve ────────────────────────────────────────────────────────────────────────────────────
type Linha = Record<string, any>;
const cadLiberado = (extra: Linha = {}): Linha => ({
  id: "cad1",
  cad_grades: [{ variante_numero: 1, grades_reais: { "34|P": 5 }, grade_total_real: 5 }],
  controle_qualidade: [{ status: "confirmado", status_pos: "pendente" }],
  producao_terceirizados: [],
  cad_tecidos: [],
  ...extra,
});
const tecido = (numero: number, nome: string | null, tipo = "tecido"): Linha => ({
  tipo, numero, artigos: nome === null ? null : { nome }, cad_tecido_variantes: [],
});
const modelo = (over: Linha = {}): Linha => ({
  id: "m1", ref: "R-001", versao: 1, nome: "Vestido Longo", molde: null, origem: "interno", tamanho_tipo: null, proporcoes: { "34|P": 1 },
  colecao: null, colecoes: { nome: "Verão 27" }, subcolecao: "Resort", semana: "S3",
  fotos_modelo: [], desenho_tecnico_url: null, croqui_url: null, fotos_referencia: [],
  categorias_produto: { nome: "Vestido", grupos_produto: { nome: "Roupas" } },
  subcategorias1_produto: { nome: "Longo" },
  cad: [cadLiberado({ cad_tecidos: [tecido(1, "Linho Misto")] })],
  producao_cq_pcp: [],
  produtos_acabados: [], produtos_importados: [],
  ...over,
});
const registro = (over: Linha = {}): Linha => ({
  id: "r1", status: "confirmado", linhas: [{ chave: "busto", rotulo: "BUSTO", manual: false, medidas: [{ tam: "34|P", cm: 90 }] }], rev: 3,
  confirmado_em: "2026-12-28T10:00:00Z", confirmado_por_nome: "Ana", reaberto_em: null, reaberto_por_nome: null, ...over,
});

const TUDO_LIGADO: CqPcpConfig = { cq_pcp_pp: true, cq_pcp_pa: true, cq_pcp_pi: true, cq_pcp_acessorios: true };

// ══ 1. Funções puras do hook ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
describe("useCqPcpLista: monta_item (linha crua da consulta → CqPcpItem)", () => {
  it("monta_item: sem linha em producao_cq_pcp → status 'pendente' e registro null; os campos da lista saem da linha crua", async () => {
    const { montarItemCq } = await import("@/hooks/useCqPcpLista");
    const item = montarItemCq(modelo() as any);
    expect(item).toEqual({
      modeloId: "m1", ref: "R-001", versao: 1, nome: "Vestido Longo", origem: "interno",
      colecao: "Verão 27", subcolecao: "Resort", lancamento: "S3", categoria: "Vestido", subcategoria: "Longo",
      grupoNome: "Roupas", tecido: "Linho Misto", status: "pendente", registro: null,
    });
  });

  it("monta_item: producao_cq_pcp chega como LISTA — registro = a 1ª linha, com o modelo_id da linha crua e o status dele", async () => {
    const { montarItemCq } = await import("@/hooks/useCqPcpLista");
    const item = montarItemCq(modelo({ producao_cq_pcp: [registro()] }) as any);
    expect(item.status).toBe("confirmado");
    expect(item.registro).toMatchObject({ id: "r1", modelo_id: "m1", status: "confirmado", rev: 3, confirmado_por_nome: "Ana", reaberto_em: null });
    expect(item.registro?.linhas).toHaveLength(1);
  });

  it("monta_item: registro 'pendente' (rascunho salvo ou reaberto) segue pendente; embed que vier como objeto (não lista) também vale", async () => {
    const { montarItemCq } = await import("@/hooks/useCqPcpLista");
    expect(montarItemCq(modelo({ producao_cq_pcp: [registro({ status: "pendente", reaberto_em: "2026-12-28T11:00:00Z" })] }) as any).status).toBe("pendente");
    expect(montarItemCq(modelo({ producao_cq_pcp: registro() }) as any).registro?.id).toBe("r1");
  });

  it("monta_item: 'é acessório' = o nome do GRUPO da categoria principal (grupoNome); sem categoria = null (roupa)", async () => {
    const { montarItemCq } = await import("@/hooks/useCqPcpLista");
    expect(montarItemCq(modelo({ categorias_produto: { nome: "Cinto", grupos_produto: { nome: "Acessórios" } } }) as any).grupoNome).toBe("Acessórios");
    expect(montarItemCq(modelo({ categorias_produto: { nome: "Cinto", grupos_produto: [{ nome: "Acessórios" }] } }) as any).grupoNome).toBe("Acessórios");
    const sem = montarItemCq(modelo({ categorias_produto: null }) as any);
    expect(sem.grupoNome).toBeNull();
    expect(sem.categoria).toBeNull();
    expect(montarItemCq(modelo({ categorias_produto: { nome: "Vestido", grupos_produto: null } }) as any).grupoNome).toBeNull();
  });

  it("monta_item: o nome do item nunca é null (a busca usa semAcento(nome)); coleção pelo rótulo (nome do OTB, senão o texto livre)", async () => {
    const { montarItemCq } = await import("@/hooks/useCqPcpLista");
    expect(montarItemCq(modelo({ nome: null }) as any).nome).toBe("");
    expect(montarItemCq(modelo({ colecoes: null, colecao: "  Inverno  " }) as any).colecao).toBe("Inverno");
    expect(montarItemCq(modelo({ colecoes: null, colecao: null }) as any).colecao).toBeNull();
  });

  it("monta_item (tecido, interno): o nome do TECIDO 1 (tipo 'tecido', número 1) — outro número, outro tipo ou sem artigo não valem", async () => {
    const { montarItemCq } = await import("@/hooks/useCqPcpLista");
    const cad = (tecidos: Linha[]) => [cadLiberado({ cad_tecidos: tecidos })];
    expect(montarItemCq(modelo({ cad: cad([tecido(2, "Forro"), tecido(1, "Crepe")]) }) as any).tecido).toBe("Crepe");
    expect(montarItemCq(modelo({ cad: cad([tecido(2, "Forro")]) }) as any).tecido).toBeNull();
    expect(montarItemCq(modelo({ cad: cad([tecido(1, "Botão", "aviamento")]) }) as any).tecido).toBeNull();
    expect(montarItemCq(modelo({ cad: cad([tecido(1, null)]) }) as any).tecido).toBeNull();
    expect(montarItemCq(modelo({ cad: cad([tecido(1, "   ")]) }) as any).tecido).toBeNull();
    expect(montarItemCq(modelo({ cad: cad([]) }) as any).tecido).toBeNull();
  });

  it("monta_item (tecido, PA/PI): a CATEGORIA do tecido do produto; no acessório, o MATERIAL do aviamento (decide o grupo, não 'a ?? b'); senão null", async () => {
    const { montarItemCq } = await import("@/hooks/useCqPcpLista");
    const prod = { categorias_tecido: { nome: "Malha" }, materiais_aviamento: { nome: "Metal" } };
    const cadComprado = [cadLiberado()];
    // PA (revenda), roupa: categoria do tecido — o material que ficou gravado do grupo antigo NÃO aparece
    expect(montarItemCq(modelo({ origem: "revenda", cad: cadComprado, produtos_acabados: [prod] }) as any).tecido).toBe("Malha");
    // PI (importado), acessório: material do aviamento
    const acess = { categorias_produto: { nome: "Cinto", grupos_produto: { nome: "Acessórios" } } };
    expect(montarItemCq(modelo({ origem: "importado", cad: cadComprado, produtos_importados: [prod], ...acess }) as any).tecido).toBe("Metal");
    // PA sem a chave do grupo = null (grupo "Sem tecido" da lista)
    expect(montarItemCq(modelo({ origem: "revenda", cad: cadComprado, produtos_acabados: [{ categorias_tecido: null, materiais_aviamento: { nome: "Metal" } }] }) as any).tecido).toBeNull();
    // sem produto vinculado
    expect(montarItemCq(modelo({ origem: "revenda", cad: cadComprado, produtos_acabados: [] }) as any).tecido).toBeNull();
    // o PA lê produtos_acabados e o PI lê produtos_importados (não se misturam)
    expect(montarItemCq(modelo({ origem: "importado", cad: cadComprado, produtos_acabados: [prod], produtos_importados: [] }) as any).tecido).toBeNull();
  });
});

describe("useCqPcpLista: so_entra_o_liberado (quem aparece na lista)", () => {
  it("so_entra_o_liberado: sem Expedição confirmada (CQ do CAD pendente ou sem linha) não aparece; confirmada aparece", async () => {
    const { itensDoCq } = await import("@/hooks/useCqPcpLista");
    const liberado = modelo({ id: "ok" });
    const pendente = modelo({ id: "pend", cad: [cadLiberado({ controle_qualidade: [{ status: "pendente", status_pos: "pendente" }] })] });
    const semCq = modelo({ id: "semcq", cad: [cadLiberado({ controle_qualidade: [] })] });
    const semCad = modelo({ id: "semcad", cad: [] });
    const { itens, modelos } = itensDoCq([liberado, pendente, semCq, semCad] as any, TUDO_LIGADO);
    expect(itens.map((i) => i.modeloId)).toEqual(["ok"]);
    expect([...modelos.keys()]).toEqual(["ok"]);
  });

  it("so_entra_o_liberado: com serviço pós-costura ativo, o Pós também tem de estar confirmado (o `cqLiberado` único)", async () => {
    const { itensDoCq } = await import("@/hooks/useCqPcpLista");
    const pos = (statusPos: string) => modelo({ cad: [cadLiberado({
      controle_qualidade: [{ status: "confirmado", status_pos: statusPos }],
      producao_terceirizados: [{ ativo: true, categorias_terceirizado: { etapa: "pos_costura" } }],
    })] });
    expect(itensDoCq([pos("pendente")] as any, TUDO_LIGADO).itens).toHaveLength(0);
    expect(itensDoCq([pos("confirmado")] as any, TUDO_LIGADO).itens).toHaveLength(1);
  });

  it("so_entra_o_liberado: interruptor da família desligado (PP/PA/PI) tira o produto; Acessórios só com o interruptor próprio", async () => {
    const { itensDoCq } = await import("@/hooks/useCqPcpLista");
    const pp = modelo({ id: "pp", origem: "interno" });
    const pa = modelo({ id: "pa", origem: "revenda" });
    const pi = modelo({ id: "pi", origem: "importado" });
    const acessorio = modelo({ id: "ac", categorias_produto: { nome: "Cinto", grupos_produto: { nome: "Acessórios" } } });
    const ids = (cfg: CqPcpConfig) => itensDoCq([pp, pa, pi, acessorio] as any, cfg).itens.map((i) => i.modeloId);
    expect(ids(TUDO_LIGADO)).toEqual(["pp", "pa", "pi", "ac"]);
    expect(ids({ ...TUDO_LIGADO, cq_pcp_pp: false })).toEqual(["pa", "pi"]); // o acessório deste teste também é interno: sai junto com o PP
    expect(ids({ ...TUDO_LIGADO, cq_pcp_pa: false, cq_pcp_pi: false })).toEqual(["pp", "ac"]);
  });

  it("so_entra_o_liberado: o acessório exige o interruptor da família E o dos acessórios (de fábrica, desligado)", async () => {
    const { itensDoCq } = await import("@/hooks/useCqPcpLista");
    const acessorioPa = modelo({ id: "ac", origem: "revenda", categorias_produto: { nome: "Cinto", grupos_produto: { nome: "Acessórios" } } });
    const roupaPa = modelo({ id: "pa", origem: "revenda" });
    expect(itensDoCq([acessorioPa, roupaPa] as any, CQ_PCP_PADRAO).itens.map((i) => i.modeloId)).toEqual(["pa"]);
    expect(itensDoCq([acessorioPa, roupaPa] as any, { ...CQ_PCP_PADRAO, cq_pcp_acessorios: true }).itens.map((i) => i.modeloId)).toEqual(["ac", "pa"]);
    expect(itensDoCq([acessorioPa, roupaPa] as any, { ...CQ_PCP_PADRAO, cq_pcp_acessorios: true, cq_pcp_pa: false }).itens).toEqual([]);
  });

  it("so_entra_o_liberado: a ordem de entrada da consulta é mantida", async () => {
    const { itensDoCq } = await import("@/hooks/useCqPcpLista");
    const lista = ["c", "a", "b"].map((id) => modelo({ id }));
    expect(itensDoCq(lista as any, TUDO_LIGADO).itens.map((i) => i.modeloId)).toEqual(["c", "a", "b"]);
  });
});

describe("useCqPcpLista: config da loja (as 4 colunas cq_pcp_*)", () => {
  it("loja SEM linha de config ou com coluna nula = o padrão de fábrica (PP/PA/PI ligados, Acessórios desligado) — nunca 'tudo desligado'", async () => {
    const { lerConfigCqPcp } = await import("@/hooks/useCqPcpLista");
    expect(lerConfigCqPcp(null)).toEqual(CQ_PCP_PADRAO);
    expect(lerConfigCqPcp(undefined)).toEqual(CQ_PCP_PADRAO);
    expect(lerConfigCqPcp({})).toEqual(CQ_PCP_PADRAO);
    expect(lerConfigCqPcp({ cq_pcp_pp: null, cq_pcp_pa: null, cq_pcp_pi: null, cq_pcp_acessorios: null })).toEqual(CQ_PCP_PADRAO);
    expect(lerConfigCqPcp({ cq_pcp_pp: "true", cq_pcp_acessorios: 1 })).toEqual(CQ_PCP_PADRAO); // só booleano de verdade vale
  });

  it("booleano de verdade vale como está (false desliga, true liga), coluna por coluna", async () => {
    const { lerConfigCqPcp } = await import("@/hooks/useCqPcpLista");
    expect(lerConfigCqPcp({ cq_pcp_pp: false, cq_pcp_pa: true, cq_pcp_pi: false, cq_pcp_acessorios: true })).toEqual({
      cq_pcp_pp: false, cq_pcp_pa: true, cq_pcp_pi: false, cq_pcp_acessorios: true,
    });
  });
});

// ══ 2. O hook de verdade, com o supabase simulado ══════════════════════════════════════════════════════════════════════════════════════
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const flush = (ms = 30) => act(async () => { await sleep(ms); });

type EstadoBanco = {
  modelos: Linha[]; modelosErro: Linha | null; configLinha: Linha | null; configErro: Linha | null;
  tenantId: string; erroLoja: boolean; consultasModelos: number; consultasConfig: number; chamadasFrom: string[]; selectModelos: string;
  /** Promessa que SEGURA a resposta de uma tabela (a nova tentativa fica "em andamento" até ela resolver). */
  segurar: Record<string, Promise<void> | null>;
};
const banco: EstadoBanco = {
  modelos: [], modelosErro: null, configLinha: null, configErro: null, tenantId: "t1", erroLoja: false, consultasModelos: 0, consultasConfig: 0, chamadasFrom: [], selectModelos: "", segurar: {},
};

function cadeia(tabela: string) {
  const c: any = {
    select: (s: string) => { if (tabela === "modelos") banco.selectModelos = s; return c; },
    or: () => c, order: () => c, range: () => c, eq: () => c, maybeSingle: () => c,
    then: (res: (v: unknown) => unknown) => {
      banco.chamadasFrom.push(tabela);
      const responder = () => {
        if (tabela === "modelos") {
          banco.consultasModelos++;
          return res(banco.modelosErro ? { data: null, error: banco.modelosErro } : { data: banco.modelos, error: null });
        }
        if (tabela === "tenant_config") {
          banco.consultasConfig++;
          return res(banco.configErro ? { data: null, error: banco.configErro } : { data: banco.configLinha, error: null });
        }
        return res({ data: [], error: null });
      };
      const segura = banco.segurar[tabela];
      return segura ? segura.then(responder) : responder();
    },
  };
  return c;
}
const supabaseMock = { from: (t: string) => cadeia(t), channel: () => ({ on: () => ({ subscribe: () => ({}) }), subscribe: () => ({}) }), removeChannel: vi.fn() };

function mocksDoHook() {
  vi.resetModules();
  vi.doMock("@/integrations/supabase/client", () => ({ supabase: supabaseMock }));
  vi.doMock("@/hooks/useActiveTenantId", () => ({
    useActiveTenant: () => ({ tenantId: banco.tenantId, resolvido: !!banco.tenantId, erro: banco.erroLoja, tentando: false, tentarDeNovo: vi.fn() }),
    useActiveTenantId: () => banco.tenantId,
  }));
}

async function montarHook() {
  mocksDoHook();
  const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
  const { useCqPcpLista } = await import("@/hooks/useCqPcpLista");
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  let ultimo: ReturnType<typeof useCqPcpLista> | null = null;
  function Sonda() { ultimo = useCqPcpLista(); return null; }
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(createElement(QueryClientProvider, { client: qc }, createElement(Sonda))); });
  await flush(60);
  return { estado: () => ultimo!, qc, desmontar: async () => { await act(async () => { root.unmount(); }); container.remove(); } };
}

beforeEach(() => {
  Object.assign(banco, { modelos: [modelo()], modelosErro: null, configLinha: null, configErro: null, tenantId: "t1", erroLoja: false, consultasModelos: 0, consultasConfig: 0, chamadasFrom: [], selectModelos: "", segurar: {} });
});

describe("useCqPcpLista: o hook (carregando × erro × vazio)", () => {
  it("carrega: a loja SEM linha de config (null) usa o padrão e o produto liberado aparece; modelos traz a linha crua pelo id", async () => {
    const h = await montarHook();
    const e = h.estado();
    expect(e.erro).toBeFalsy();
    expect(e.carregando).toBe(false);
    expect(e.itens.map((i) => i.modeloId)).toEqual(["m1"]);
    expect(e.modelos.get("m1")?.nome).toBe("Vestido Longo");
    await h.desmontar();
  });

  it("a config da loja liga/desliga por família (lida de tenant_config) e a lista acompanha", async () => {
    banco.configLinha = { cq_pcp_pp: false, cq_pcp_pa: true, cq_pcp_pi: true, cq_pcp_acessorios: false };
    const h = await montarHook();
    expect(h.estado().erro).toBeFalsy();
    expect(h.estado().itens).toEqual([]); // o único produto é interno e o PP está desligado: vazio de VERDADE (sem erro)
    await h.desmontar();
  });

  it("erro_de_carga_nao_vira_lista_vazia: a consulta dos modelos falhou → erro preenchido, nada de lista, e NÃO está carregando", async () => {
    banco.modelosErro = { message: "boom", code: "XX000" };
    const h = await montarHook();
    const e = h.estado();
    expect(e.erro).toBeTruthy();
    expect(e.carregando).toBe(false);
    expect(e.itens).toEqual([]);
    await h.desmontar();
  });

  it("erro_de_carga_nao_vira_lista_vazia: a leitura da CONFIG falhou → erro (não decide com o padrão nem com 'tudo desligado')", async () => {
    banco.configErro = { message: "boom", code: "XX000" };
    const h = await montarHook();
    const e = h.estado();
    expect(e.erro).toBeTruthy();
    expect(e.carregando).toBe(false);
    expect(e.itens).toEqual([]);
    await h.desmontar();
  });

  it("loja ainda NÃO resolvida: fica 'carregando' (a config não pode ser lida) — nunca lista vazia nem erro", async () => {
    banco.tenantId = "";
    const h = await montarHook();
    const e = h.estado();
    expect(e.carregando).toBe(true);
    expect(e.erro).toBeFalsy();
    expect(e.itens).toEqual([]);
    expect(banco.consultasConfig).toBe(0);
    await h.desmontar();
  });

  it("a loja ativa NÃO identificada (falha ao ler a loja) = erro, não 'carregando' para sempre", async () => {
    banco.tenantId = "";
    banco.erroLoja = true;
    const h = await montarHook();
    expect(h.estado().erro).toBeTruthy();
    expect(h.estado().carregando).toBe(false);
    await h.desmontar();
  });

  it("tentar_de_novo_mantem_o_aviso: durante a nova tentativa o erro continua preenchido e 'recarregando' fica true (o aviso não some nem vira 'Carregando…')", async () => {
    banco.modelosErro = { message: "boom", code: "XX000" };
    const h = await montarHook();
    expect(h.estado().erro).toBeTruthy();
    expect(h.estado().recarregando).toBe(false);
    const antes = banco.consultasModelos;
    let soltar!: () => void;
    banco.segurar.modelos = new Promise<void>((r) => { soltar = r; });
    await act(async () => { h.estado().recarregar(); });
    await flush(30);
    expect(banco.consultasModelos).toBe(antes); // a nova tentativa está PENDENTE (a resposta está presa)
    expect(h.estado().erro).toBeTruthy();
    expect(h.estado().carregando).toBe(false);
    expect(h.estado().recarregando).toBe(true);
    expect(h.estado().itens).toEqual([]);
    banco.modelosErro = null; // a nova tentativa dá certo
    banco.segurar.modelos = null;
    await act(async () => { soltar(); });
    await flush(60);
    expect(h.estado().erro).toBeFalsy();
    expect(h.estado().recarregando).toBe(false);
    expect(h.estado().itens.map((i) => i.modeloId)).toEqual(["m1"]);
    await h.desmontar();
  });

  it("tentar_de_novo_mantem_o_aviso: o mesmo vale quando quem falhou foi a leitura da CONFIG", async () => {
    banco.configErro = { message: "boom", code: "XX000" };
    const h = await montarHook();
    expect(h.estado().erro).toBeTruthy();
    let soltar!: () => void;
    banco.segurar.tenant_config = new Promise<void>((r) => { soltar = r; });
    await act(async () => { h.estado().recarregar(); });
    await flush(30);
    expect(h.estado().erro).toBeTruthy();
    expect(h.estado().recarregando).toBe(true);
    banco.configErro = null;
    banco.segurar.tenant_config = null;
    await act(async () => { soltar(); });
    await flush(60);
    expect(h.estado().erro).toBeFalsy();
    expect(h.estado().itens.map((i) => i.modeloId)).toEqual(["m1"]);
    await h.desmontar();
  });

  it("recarregar() refaz as DUAS leituras", async () => {
    const h = await montarHook();
    const antes = { m: banco.consultasModelos, c: banco.consultasConfig };
    await act(async () => { h.estado().recarregar(); });
    await flush(60);
    expect(banco.consultasModelos).toBeGreaterThan(antes.m);
    expect(banco.consultasConfig).toBeGreaterThan(antes.c);
    await h.desmontar();
  });

  it("o select da consulta traz o que a lista e a ficha usam (cad com grade real, recebimento da Expedição, serviços, registro do PCP, tecido, variantes) e o embed da coleção", async () => {
    const h = await montarHook();
    const s = banco.selectModelos;
    for (const trecho of [
      "colecoes(nome)", "categorias_produto:categoria_principal_id(nome, grupos_produto(nome))", "subcategorias1_produto:subcategoria1_id(nome)",
      "cad_grades(variante_numero, grades_reais, grade_total_real)", "controle_qualidade(status, status_pos)", "producao_terceirizados(ativo, categorias_terceirizado(etapa))",
      "producao_cq_pcp(id, status, linhas, rev, confirmado_em, confirmado_por_nome, reaberto_em, reaberto_por_nome)",
      "cad_tecidos(tipo, numero, artigos:artigo_id(nome), cad_tecido_variantes(ordem, variante_tecido_id, variantes_tecido:variante_tecido_id(nome_variante, cor:cor_id(nome), apelido:cor_apelido_id(nome))))",
      "produtos_acabados(categorias_tecido:categoria_tecido_id(nome), materiais_aviamento:material_aviamento_id(nome), produto_acabado_variantes(ordem, cor:cor_id(nome), apelido:cor_apelido_id(nome)))",
      "produtos_importados(categorias_tecido:categoria_tecido_id(nome), materiais_aviamento:material_aviamento_id(nome), produto_importado_variantes(ordem, cor:cor_id(nome), apelido:cor_apelido_id(nome)))",
    ]) expect(s, trecho).toContain(trecho);
    await h.desmontar();
  });
});

// ══ 3. A tela ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
type EstadoHook = { itens: any[]; modelos: Map<string, any>; carregando: boolean; erro: unknown; recarregar: () => void };
const tela = {
  hook: { itens: [], modelos: new Map(), carregando: false, erro: null, recarregar: vi.fn() } as EstadoHook,
  search: {} as Record<string, unknown>,
  prefs: new Map<string, string[]>(),
};
const navigate = vi.fn();
let filtrosDaTela: any[] = [];
const ficha = { montagens: 0, desmontagens: 0, ultimo: null as any };

const item = (over: Linha = {}): any => ({
  modeloId: "m1", ref: "R-001", versao: 1, nome: "Vestido Longo", origem: "interno", colecao: "Verão 27", subcolecao: "Resort", lancamento: "S3",
  categoria: "Vestido", subcategoria: "Longo", grupoNome: "Roupas", tecido: "Linho Misto", status: "pendente", registro: null, ...over,
});
const poeItens = (itens: any[]) => {
  tela.hook = { ...tela.hook, itens, modelos: new Map(itens.map((i) => [i.modeloId, { id: i.modeloId, fotos_modelo: [], desenho_tecnico_url: null, croqui_url: null, fotos_referencia: [] }])) };
};

function mocksDaTela() {
  vi.resetModules();
  vi.doMock("@/integrations/supabase/client", () => ({ supabase: supabaseMock }));
  vi.doMock("@/hooks/useCqPcpLista", () => ({ useCqPcpLista: () => tela.hook }));
  vi.doMock("@tanstack/react-router", () => ({
    createFileRoute: () => (opts: any) => ({
      options: opts, fullPath: "/pcp/cq/",
      useSearch: (o?: any) => (o?.select ? o.select(tela.search) : tela.search),
    }),
    Link: (p: any) => createElement("a", { href: p.to }, p.children),
    useNavigate: () => navigate,
  }));
  vi.doMock("@/hooks/useFilterState", () => ({
    useFilterState: (screen: string, key: string, initial: string[]) => {
      const k = `${screen}:${key}`;
      const [, forca] = useState(0);
      return [tela.prefs.get(k) ?? initial, (v: string[]) => { tela.prefs.set(k, v); forca((n) => n + 1); }];
    },
  }));
  vi.doMock("@/hooks/useFieldLabels", () => ({ useFieldLabels: () => (k: string) => (k === "ref" ? "REF" : k) }));
  // A ficha (Tarefa 14) tem teste próprio (`cq-pcp-detail.test.ts`, com o `useBlocker` do router): aqui ela é um marcador que mostra o que a tela lhe entrega.
  vi.doMock("@/components/pcp/CqPcpDetail", () => ({
    CqPcpDetail: (p: any) => {
      useEffect(() => { ficha.montagens += 1; return () => { ficha.desmontagens += 1; }; }, []);
      ficha.ultimo = p;
      return createElement("div", { "data-ficha": p.item.modeloId, "data-ref": p.item.ref, "data-modelo-id": p.modelo.id },
        createElement("button", { type: "button", "data-fechar": "", onClick: p.onClose }, "fechar"));
    },
  }));
  vi.doMock("@/components/pcp/cq-pcp-detail/Indisponivel", () => ({
    Indisponivel: (p: any) => createElement("div", { "data-indisponivel": "" }, createElement("button", { type: "button", "data-voltar": "", onClick: p.onClose }, "Voltar")),
  }));
  vi.doMock("@/components/shared/ModeloFotoHover", () => ({
    ModeloFotoHoverRow: (p: any) => p.children,
    ModeloResumoLinhaMobile: () => createElement("td", { "data-label": "card" }),
  }));
  vi.doMock("@/components/shared/filters", () => ({
    FilterButton: (p: any) => { filtrosDaTela = p.filters ?? []; return createElement("div", { "data-filtros": filtrosDaTela.map((f: any) => f.label).join("|") }); },
    SearchToggle: (p: any) => createElement("input", { "aria-label": "Buscar", value: p.value, placeholder: p.placeholder, onChange: (e: any) => p.onChange(e.target.value) }),
  }));
  vi.doMock("@/components/ui/select", () => {
    const Ctx = createContext<{ onValueChange?: (v: string) => void }>({});
    return {
      Select: (p: any) => createElement(Ctx.Provider, { value: { onValueChange: p.onValueChange } }, createElement("div", { "data-select": "", "data-value": p.value ?? "" }, p.children)),
      SelectTrigger: (p: any) => createElement("span", { "aria-label": p["aria-label"] }),
      SelectValue: () => null,
      SelectContent: (p: any) => createElement("div", null, p.children),
      SelectItem: (p: any) => { const c = useContext(Ctx); return createElement("button", { type: "button", "data-item": p.value, onClick: () => c.onValueChange?.(p.value) }, p.children); },
    };
  });
}

async function montarTela() {
  mocksDaTela();
  const mod = await import("@/routes/_authenticated/pcp.cq.index");
  const Comp = (mod.Route as any).options.component;
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(createElement(Comp)); });
  await flush(20);
  return {
    container, Route: mod.Route as any,
    renderizar: async () => { await act(async () => { root.render(createElement(Comp)); }); await flush(20); },
    desmontar: async () => { await act(async () => { root.unmount(); }); container.remove(); document.body.innerHTML = ""; },
  };
}
const clicar = (el: Element | null | undefined) => act(async () => { (el as HTMLElement).click(); });
const digitar = (el: HTMLInputElement, valor: string) => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  return act(async () => { set.call(el, valor); el.dispatchEvent(new Event("input", { bubbles: true })); });
};
const linhasDaTela = (c: HTMLElement) => Array.from(c.querySelectorAll("tbody tr")) as HTMLElement[];
const TEXTO_VAZIO = "Nenhum produto recebido na Expedição para conferir.";

beforeEach(() => {
  tela.hook = { itens: [], modelos: new Map(), carregando: false, erro: null, recarregar: vi.fn() };
  tela.search = {}; tela.prefs = new Map(); navigate.mockReset(); filtrosDaTela = [];
  ficha.montagens = 0; ficha.desmontagens = 0; ficha.ultimo = null;
});

describe("PCP › CQ (a tela): carga honesta", () => {
  it("erro_de_carga_nao_vira_lista_vazia: com erro, a tela mostra o aviso de falha + 'Tentar de novo' e NÃO o texto de lista vazia", async () => {
    tela.hook = { ...tela.hook, erro: new Error("boom"), itens: [] };
    const t = await montarTela();
    const texto = t.container.textContent ?? "";
    expect(texto).toContain("Não foi possível carregar a lista do CQ.");
    expect(texto).not.toContain(TEXTO_VAZIO);
    expect(t.container.querySelector("[role=alert]")).toBeTruthy();
    const botao = Array.from(t.container.querySelectorAll("button")).find((b) => b.textContent === "Tentar de novo");
    expect(botao).toBeTruthy();
    await clicar(botao);
    expect(tela.hook.recarregar).toHaveBeenCalledTimes(1);
    await t.desmontar();
  });

  it("erro_de_carga_nao_vira_lista_vazia: com erro e itens em cache (refetch que falhou) o aviso aparece e a lista não finge ser a atual", async () => {
    tela.hook = { ...tela.hook, erro: new Error("boom") };
    poeItens([item()]);
    const t = await montarTela();
    expect(t.container.textContent).toContain("Não foi possível carregar a lista do CQ.");
    expect(t.container.textContent).not.toContain(TEXTO_VAZIO);
    expect(linhasDaTela(t.container)).toHaveLength(0);
    await t.desmontar();
  });

  it("carregando: mostra 'Carregando…' — nem a lista vazia nem o aviso de falha", async () => {
    tela.hook = { ...tela.hook, carregando: true };
    const t = await montarTela();
    expect(t.container.textContent).toContain("Carregando");
    expect(t.container.textContent).not.toContain(TEXTO_VAZIO);
    expect(t.container.textContent).not.toContain("Não foi possível carregar");
    await t.desmontar();
  });

  it("vazio_de_verdade: sem erro e 0 item → 'Nenhum produto recebido na Expedição para conferir.'", async () => {
    const t = await montarTela();
    expect(t.container.textContent).toContain(TEXTO_VAZIO);
    expect(t.container.textContent).not.toContain("Não foi possível carregar");
    await t.desmontar();
  });

  it("filtro/busca que esconde tudo NÃO diz que não há produto na Expedição: mostra 'nenhum encontrado' + Limpar filtros", async () => {
    poeItens([item()]);
    const t = await montarTela();
    expect(linhasDaTela(t.container)).toHaveLength(1);
    await digitar(t.container.querySelector("input[aria-label=Buscar]") as HTMLInputElement, "zzz-nao-existe");
    expect(linhasDaTela(t.container)).toHaveLength(0);
    expect(t.container.textContent).not.toContain(TEXTO_VAZIO);
    expect(t.container.textContent).toContain("Nenhum produto encontrado");
    await clicar(Array.from(t.container.querySelectorAll("button")).find((b) => b.textContent === "Limpar filtros"));
    expect(linhasDaTela(t.container)).toHaveLength(1);
    await t.desmontar();
  });
});

describe("PCP › CQ (a tela): cabeçalho, busca, filtros e agrupamento", () => {
  it("Breadcrumb 'PCP › CQ', título e a linha com REF + versão, nome, tecido e o selo de status", async () => {
    poeItens([item({ versao: 2 }), item({ modeloId: "m2", ref: "R-002", nome: "Calça", tecido: null, status: "confirmado" })]);
    const t = await montarTela();
    const texto = t.container.textContent ?? "";
    expect(t.container.querySelector("nav")?.textContent).toContain("PCP");
    expect(t.container.querySelector("nav")?.textContent).toContain("CQ");
    expect(t.container.querySelector("h1")?.textContent).toBe("CQ");
    const linhas = linhasDaTela(t.container);
    expect(linhas).toHaveLength(2);
    expect(linhas[0].textContent).toContain("R-001");
    expect(linhas[0].textContent).toContain("Vestido Longo");
    expect(linhas[0].textContent).toContain("Linho Misto");
    expect(linhas[0].textContent).toContain("Pendente");
    expect(linhas[1].textContent).toContain("Confirmado");
    expect(linhas[1].textContent).toContain("—"); // sem tecido: traço, nunca "null"
    expect(texto).not.toContain("null");
    await t.desmontar();
  });

  it("busca por REF ou por nome (sem acento e sem caixa)", async () => {
    poeItens([item(), item({ modeloId: "m2", ref: "R-002", nome: "Calça Pantalona" })]);
    const t = await montarTela();
    const busca = () => t.container.querySelector("input[aria-label=Buscar]") as HTMLInputElement;
    await digitar(busca(), "r-002");
    expect(linhasDaTela(t.container).map((l) => l.textContent)).toEqual([expect.stringContaining("R-002")]);
    await digitar(busca(), "calca");
    expect(linhasDaTela(t.container)).toHaveLength(1);
    await digitar(busca(), "");
    expect(linhasDaTela(t.container)).toHaveLength(2);
    await t.desmontar();
  });

  it("5 filtros multi (Coleção, Subcoleção, Lançamento, Categoria, Subcategoria) com as opções do que existe na lista; filtrar esconde o resto", async () => {
    poeItens([item(), item({ modeloId: "m2", ref: "R-002", colecao: "Inverno 27", subcolecao: null, lancamento: "S1", categoria: "Calça", subcategoria: null })]);
    const t = await montarTela();
    expect(filtrosDaTela.map((f) => f.label)).toEqual(["Coleção", "Subcoleção", "Lançamento", "Categoria", "Subcategoria"]);
    expect(filtrosDaTela.every((f) => !f.single)).toBe(true);
    expect(filtrosDaTela[0].options.map((o: any) => o.nome)).toEqual(["Inverno 27", "Verão 27"]);
    expect(filtrosDaTela[1].options.map((o: any) => o.nome)).toEqual(["Resort"]); // valor vazio não vira opção
    await act(async () => { filtrosDaTela[0].onChange(["Inverno 27"]); });
    expect(linhasDaTela(t.container)).toHaveLength(1);
    expect(linhasDaTela(t.container)[0].textContent).toContain("R-002");
    // salvo na preferência da pessoa, na tela "pcp-cq" (a Expedição usa "cq")
    expect(tela.prefs.get("pcp-cq:Coleção")).toEqual(["Inverno 27"]);
    await t.desmontar();
  });

  it("agrupamento padrão = 'Pendente × Confirmado': dois grupos com título e contagem; grupo vazio não aparece", async () => {
    poeItens([item(), item({ modeloId: "m2", ref: "R-002", status: "confirmado" }), item({ modeloId: "m3", ref: "R-003" })]);
    const t = await montarTela();
    const titulos = Array.from(t.container.querySelectorAll("[data-grupo]")).map((g) => g.getAttribute("data-grupo"));
    expect(titulos).toEqual(["Pendente", "Confirmado"]);
    expect(t.container.querySelector("[data-grupo=Pendente]")?.textContent).toContain("2");
    expect(t.container.querySelector("[data-select]")?.getAttribute("data-value")).toBe("status");
    await t.desmontar();
    poeItens([item()]); // só pendentes: o grupo "Confirmado" não existe
    const t2 = await montarTela();
    expect(Array.from(t2.container.querySelectorAll("[data-grupo]")).map((g) => g.getAttribute("data-grupo"))).toEqual(["Pendente"]);
    await t2.desmontar();
  });

  it("trocar o agrupamento: por tecido (A–Z, 'Sem tecido' por último), Pendente/Confirmado por tecido e Sem agrupar (sem título)", async () => {
    poeItens([
      item({ modeloId: "m1", tecido: "Linho" }), item({ modeloId: "m2", ref: "R-002", tecido: null, origem: "revenda" }),
      item({ modeloId: "m3", ref: "R-003", tecido: "Algodão", status: "confirmado" }),
    ]);
    const t = await montarTela();
    const grupos = () => Array.from(t.container.querySelectorAll("[data-grupo]")).map((g) => g.getAttribute("data-grupo"));
    await clicar(t.container.querySelector("[data-item=tecido]"));
    expect(grupos()).toEqual(["Algodão", "Linho", "Sem tecido"]);
    await clicar(t.container.querySelector("[data-item=status_tecido]"));
    expect(grupos()).toEqual(["Pendente · Linho", "Pendente · Sem tecido", "Confirmado · Algodão"]);
    await clicar(t.container.querySelector("[data-item=lista]"));
    expect(grupos()).toEqual([]); // 1 grupo sem título: nenhum cabeçalho de grupo
    expect(linhasDaTela(t.container)).toHaveLength(3);
    expect(tela.prefs.get("pcp-cq:Agrupar")).toEqual(["lista"]);
    await t.desmontar();
  });

  it("agrupamento guardado com valor DESCONHECIDO (preferência velha/estragada) cai no padrão 'Pendente × Confirmado' — a tela não quebra", async () => {
    tela.prefs.set("pcp-cq:Agrupar", ["por-cor-do-sapato"]);
    poeItens([item(), item({ modeloId: "m2", ref: "R-002", status: "confirmado" })]);
    const t = await montarTela();
    expect(Array.from(t.container.querySelectorAll("[data-grupo]")).map((g) => g.getAttribute("data-grupo"))).toEqual(["Pendente", "Confirmado"]);
    expect(t.container.querySelector("[data-select]")?.getAttribute("data-value")).toBe("status");
    await t.desmontar();
  });
});

describe("PCP › CQ (a tela): abrir a ficha pela URL", () => {
  it("clicar numa linha põe `modelo` na URL (preservando o resto do search)", async () => {
    poeItens([item(), item({ modeloId: "m2", ref: "R-002" })]);
    const t = await montarTela();
    await clicar(linhasDaTela(t.container)[1]);
    expect(navigate).toHaveBeenCalledTimes(1);
    const arg = navigate.mock.calls[0][0];
    const search = typeof arg.search === "function" ? arg.search({ outro: "x" }) : arg.search;
    expect(search).toEqual({ outro: "x", modelo: "m2" });
    await t.desmontar();
  });

  it("a linha da ficha aberta leva data-aberto e o realce (as outras não)", async () => {
    poeItens([item(), item({ modeloId: "m2", ref: "R-002" })]);
    tela.search = { modelo: "m2" };
    const t = await montarTela();
    const linhas = linhasDaTela(t.container);
    expect(linhas[0].hasAttribute("data-aberto")).toBe(false);
    expect(linhas[1].hasAttribute("data-aberto")).toBe(true);
    expect(linhas[1].className).toContain("data-[aberto]:bg-muted");
    await t.desmontar();
  });

  it("validateSearch: só uma string não vazia vira `modelo`; o resto é ignorado", async () => {
    const t = await montarTela();
    const v = t.Route.options.validateSearch as (s: Record<string, unknown>) => { modelo?: string };
    expect(v({ modelo: "abc" })).toEqual({ modelo: "abc" });
    expect(v({ modelo: "" }).modelo).toBeUndefined();
    expect(v({ modelo: 5 }).modelo).toBeUndefined();
    expect(v({ modelo: ["a"] }).modelo).toBeUndefined();
    expect(v({}).modelo).toBeUndefined();
    await t.desmontar();
  });

  const fichaDaTela = (c: HTMLElement) => c.querySelector<HTMLElement>("[data-ficha]");
  const aSearch = (n = 0) => { const arg = navigate.mock.calls[n][0]; return typeof arg.search === "function" ? arg.search({ outro: "x", modelo: "m2" }) : arg.search; };

  it("sem `modelo` na URL não há ficha nem aviso de produto indisponível", async () => {
    poeItens([item(), item({ modeloId: "m2", ref: "R-002" })]);
    const t = await montarTela();
    expect(fichaDaTela(t.container)).toBeNull();
    expect(t.container.querySelector("[data-indisponivel]")).toBeNull();
    await t.desmontar();
  });

  it("com `?modelo=<id>` a ficha abre com o item e o modelo DAQUELE produto (lidos do hook), uma vez só", async () => {
    poeItens([item(), item({ modeloId: "m2", ref: "R-002" })]);
    tela.search = { modelo: "m2" };
    const t = await montarTela();
    const f = fichaDaTela(t.container)!;
    expect(f.getAttribute("data-ficha")).toBe("m2");
    expect(f.getAttribute("data-ref")).toBe("R-002");
    expect(f.getAttribute("data-modelo-id")).toBe("m2");
    expect(t.container.querySelectorAll("[data-ficha]")).toHaveLength(1);
    expect(ficha.montagens).toBe(1);
    expect(t.container.querySelector("[data-indisponivel]")).toBeNull();
    await t.desmontar();
  });

  it("fechar a ficha tira `modelo` da URL e mantém o resto do search", async () => {
    poeItens([item({ modeloId: "m2", ref: "R-002" })]);
    tela.search = { modelo: "m2" };
    const t = await montarTela();
    await clicar(t.container.querySelector("[data-fechar]"));
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(aSearch()).toEqual({ outro: "x", modelo: undefined });
    await t.desmontar();
  });

  it("a ficha é remontada por produto (trocar o `?modelo=` não leva o que foi digitado para o outro) e nunca mostra o item do produto anterior", async () => {
    poeItens([item(), item({ modeloId: "m2", ref: "R-002" })]);
    tela.search = { modelo: "m1" };
    const t = await montarTela();
    expect(fichaDaTela(t.container)!.getAttribute("data-ficha")).toBe("m1");
    tela.search = { modelo: "m2" };
    await t.renderizar();
    expect(fichaDaTela(t.container)!.getAttribute("data-ficha")).toBe("m2");
    expect(ficha.montagens).toBe(2);
    expect(ficha.desmontagens).toBe(1);
    await t.desmontar();
  });

  it("enquanto a lista carrega, `?modelo=` espera: nem ficha nem 'indisponível'", async () => {
    tela.hook = { ...tela.hook, carregando: true };
    tela.search = { modelo: "m2" };
    const t = await montarTela();
    expect(fichaDaTela(t.container)).toBeNull();
    expect(t.container.querySelector("[data-indisponivel]")).toBeNull();
    await t.desmontar();
  });

  it("com a lista carregada e o produto fora dela (id errado, ou fora do CQ), mostra 'indisponível' e o Voltar limpa a URL", async () => {
    poeItens([item()]);
    tela.search = { modelo: "nao-existe" };
    const t = await montarTela();
    expect(fichaDaTela(t.container)).toBeNull();
    expect(t.container.querySelector("[data-indisponivel]")).not.toBeNull();
    await clicar(t.container.querySelector("[data-voltar]"));
    expect(aSearch()).toEqual({ outro: "x", modelo: undefined });
    await t.desmontar();
  });

  it("erro de carga NÃO vira 'produto indisponível' (a tela já mostra o erro com 'Tentar de novo')", async () => {
    tela.hook = { ...tela.hook, erro: new Error("falhou") };
    tela.search = { modelo: "m2" };
    const t = await montarTela();
    expect(fichaDaTela(t.container)).toBeNull();
    expect(t.container.querySelector("[data-indisponivel]")).toBeNull();
    expect(t.container.querySelector('[role="alert"]')).not.toBeNull();
    await t.desmontar();
  });

  it("o produto SAIR da lista com a ficha aberta (Expedição desfeita) não derruba a ficha: segue aberta com o último item visto (o digitado não se perde) e a ficha recebe `saiuDaLista`", async () => {
    poeItens([item({ modeloId: "m2", ref: "R-002" })]);
    tela.search = { modelo: "m2" };
    const t = await montarTela();
    expect(fichaDaTela(t.container)!.getAttribute("data-ref")).toBe("R-002");
    expect(ficha.ultimo.saiuDaLista).toBe(false); // ainda na lista: nada a avisar
    poeItens([]); // a lista releu (sem erro, sem carga em andamento) e o produto não está mais nela
    await t.renderizar();
    expect(fichaDaTela(t.container)).not.toBeNull();
    expect(fichaDaTela(t.container)!.getAttribute("data-ref")).toBe("R-002");
    expect(t.container.querySelector("[data-indisponivel]")).toBeNull();
    expect(ficha.ultimo.saiuDaLista).toBe(true);
    expect(ficha.montagens).toBe(1); // a MESMA ficha: não foi remontada
    expect(ficha.desmontagens).toBe(0);
    await t.desmontar();
  });

  it("saiu_da_lista: com o produto ainda na lista (mesmo com a lista mudando de outro jeito) a ficha NÃO recebe `saiuDaLista`", async () => {
    poeItens([item({ modeloId: "m2", ref: "R-002" })]);
    tela.search = { modelo: "m2" };
    const t = await montarTela();
    poeItens([item({ modeloId: "m2", ref: "R-002", registro: { rev: 3 } }), item({ modeloId: "m9", ref: "R-009" })]);
    await t.renderizar();
    expect(ficha.ultimo.saiuDaLista).toBe(false);
    poeItens([item({ modeloId: "m9", ref: "R-009" }), item({ modeloId: "m2", ref: "R-002" })]); // outra ordem, o produto segue lá
    await t.renderizar();
    expect(ficha.ultimo.saiuDaLista).toBe(false);
    await t.desmontar();
  });

  it("saiu_da_lista: erro de carga NÃO conta como sumiço (a lista vem vazia por causa do erro): a ficha segue, sem `saiuDaLista`, e a tela mostra o erro", async () => {
    poeItens([item({ modeloId: "m2", ref: "R-002" })]);
    tela.search = { modelo: "m2" };
    const t = await montarTela();
    tela.hook = { ...tela.hook, itens: [], modelos: new Map(), erro: new Error("falhou") };
    await t.renderizar();
    expect(fichaDaTela(t.container)).not.toBeNull();
    expect(ficha.ultimo.saiuDaLista).toBe(false);
    expect(t.container.querySelector('[role="alert"]')).not.toBeNull();
    expect(t.container.querySelector("[data-indisponivel]")).toBeNull();
    await t.desmontar();
  });

  it("saiu_da_lista: carga em andamento (lista ainda vazia) NÃO conta como sumiço", async () => {
    poeItens([item({ modeloId: "m2", ref: "R-002" })]);
    tela.search = { modelo: "m2" };
    const t = await montarTela();
    tela.hook = { ...tela.hook, itens: [], modelos: new Map(), carregando: true };
    await t.renderizar();
    expect(fichaDaTela(t.container)).not.toBeNull();
    expect(ficha.ultimo.saiuDaLista).toBe(false);
    await t.desmontar();
  });

  it("saiu_da_lista: o produto VOLTA para a lista (a Expedição foi refeita) → `saiuDaLista` desliga e a ficha recebe o item novo (o `defasado` de sempre faz o resto); a mesma ficha, sem remontar", async () => {
    poeItens([item({ modeloId: "m2", ref: "R-002", registro: { rev: 1 } })]);
    tela.search = { modelo: "m2" };
    const t = await montarTela();
    poeItens([]);
    await t.renderizar();
    expect(ficha.ultimo.saiuDaLista).toBe(true);
    poeItens([item({ modeloId: "m2", ref: "R-002", registro: { rev: 2 } })]);
    await t.renderizar();
    expect(ficha.ultimo.saiuDaLista).toBe(false);
    expect(ficha.ultimo.item.registro.rev).toBe(2);
    expect(ficha.montagens).toBe(1);
    expect(ficha.desmontagens).toBe(0);
    await t.desmontar();
  });

  it("ficha aberta + busca ou filtro que esconde o item da lista visível → saiuDaLista continua false (o sinal usa a lista completa)", async () => {
    // m2 está aberto; m1 é de outra coleção. Busca e filtro só mudam o que a tabela MOSTRA (`visiveis`): o produto continua na lista relida (`itens`), então nada saiu dela.
    poeItens([item(), item({ modeloId: "m2", ref: "R-002", nome: "Calça Pantalona", colecao: "Inverno 27" })]);
    tela.search = { modelo: "m2" };
    const t = await montarTela();
    const busca = () => t.container.querySelector("input[aria-label=Buscar]") as HTMLInputElement;
    expect(linhasDaTela(t.container)).toHaveLength(2);
    expect(ficha.ultimo.saiuDaLista).toBe(false);
    // 1) a BUSCA esconde o m2 da tabela
    await digitar(busca(), "r-001");
    expect(linhasDaTela(t.container).map((l) => l.textContent)).toEqual([expect.stringContaining("R-001")]);
    expect(linhasDaTela(t.container).some((l) => (l.textContent ?? "").includes("R-002"))).toBe(false);
    expect(fichaDaTela(t.container)!.getAttribute("data-ficha")).toBe("m2");
    expect(ficha.ultimo.saiuDaLista).toBe(false);
    // 2) o FILTRO (Coleção "Verão 27") esconde o m2 da tabela, sem busca
    await digitar(busca(), "");
    expect(linhasDaTela(t.container)).toHaveLength(2);
    await act(async () => { filtrosDaTela[0].onChange(["Verão 27"]); });
    expect(linhasDaTela(t.container).map((l) => l.textContent)).toEqual([expect.stringContaining("R-001")]);
    expect(linhasDaTela(t.container).some((l) => (l.textContent ?? "").includes("R-002"))).toBe(false);
    expect(fichaDaTela(t.container)!.getAttribute("data-ficha")).toBe("m2");
    expect(ficha.ultimo.saiuDaLista).toBe(false);
    expect(ficha.ultimo.item.ref).toBe("R-002"); // a ficha segue com o item real da lista, não com o "último visto"
    expect(ficha.montagens).toBe(1); // a MESMA ficha: não foi remontada
    expect(ficha.desmontagens).toBe(0);
    // contraste: sair DE VERDADE da lista (relida sem o m2) continua acendendo o sinal, mesmo com o filtro ligado
    poeItens([item()]);
    await t.renderizar();
    expect(ficha.ultimo.saiuDaLista).toBe(true);
    await t.desmontar();
  });

  it("saiu_da_lista: produto que NUNCA esteve na lista (`?modelo=` de id errado) continua indo para 'indisponível', não para a ficha com aviso", async () => {
    poeItens([item()]);
    tela.search = { modelo: "nunca-esteve" };
    const t = await montarTela();
    expect(fichaDaTela(t.container)).toBeNull();
    expect(t.container.querySelector("[data-indisponivel]")).not.toBeNull();
    expect(ficha.ultimo).toBeNull();
    await t.desmontar();
  });

  it("a ficha aberta recebe o item NOVO quando a lista muda (o `rev` que outra pessoa gravou chega até ela, que mostra o aviso)", async () => {
    poeItens([item({ modeloId: "m2", ref: "R-002", registro: { rev: 1 } })]);
    tela.search = { modelo: "m2" };
    const t = await montarTela();
    expect(ficha.ultimo.item.registro.rev).toBe(1);
    poeItens([item({ modeloId: "m2", ref: "R-002", registro: { rev: 2 } })]);
    await t.renderizar();
    expect(ficha.ultimo.item.registro.rev).toBe(2);
    expect(ficha.montagens).toBe(1);
    await t.desmontar();
  });

  it("depois de fechar (sem `modelo` na URL) o último item é esquecido: reabrir outro produto ausente dá 'indisponível', não a ficha velha", async () => {
    poeItens([item({ modeloId: "m2", ref: "R-002" })]);
    tela.search = { modelo: "m2" };
    const t = await montarTela();
    tela.search = {};
    await t.renderizar();
    expect(fichaDaTela(t.container)).toBeNull();
    poeItens([]);
    tela.search = { modelo: "m2" };
    await t.renderizar();
    expect(fichaDaTela(t.container)).toBeNull();
    expect(t.container.querySelector("[data-indisponivel]")).not.toBeNull();
    await t.desmontar();
  });
});

// ══ 4. Fonte ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
function arquivosSrc(dir: string, acc: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) arquivosSrc(full, acc);
    else if (/\.(ts|tsx)$/.test(e.name)) acc.push(full);
  }
  return acc;
}

describe("PCP › CQ: fonte", () => {
  it("fonte: a queryKey 'pcp-cq-list' só aparece em useCqPcpLista.ts e no mapa de realtime (nem em comentário na tela)", () => {
    const onde = arquivosSrc(path.join(ROOT, "src"))
      .filter((f) => fs.readFileSync(f, "utf8").includes("pcp-cq-list"))
      .map((f) => path.relative(ROOT, f).split(path.sep).join("/"))
      .sort();
    expect(onde).toEqual(["src/hooks/useCqPcpLista.ts", "src/lib/realtime-invalidation-map.ts"]);
    expect(lerFonte("src/hooks/useCqPcpLista.ts").match(/"pcp-cq-list"/g)).toHaveLength(1); // a chave só é escrita uma vez no hook
  });

  it("fonte: a config da loja passa por normalizarCqPcp (nunca `=== true` nem `?? false`) e o erro por mensagemErro (nunca e.message)", () => {
    const hook = lerFonte("src/hooks/useCqPcpLista.ts");
    const tel = lerFonte("src/routes/_authenticated/pcp.cq.index.tsx");
    expect(hook).toContain("normalizarCqPcp");
    expect(hook).not.toMatch(/cq_pcp_\w+\s*===\s*true/);
    expect(hook).not.toMatch(/cq_pcp_\w+\s*\?\?\s*false/);
    expect(tel).toContain("mensagemErro(");
    expect(`${hook}\n${tel}`).not.toMatch(/\.message\b/);
  });

  it("fonte: a tela não faz a própria consulta (tudo pelo hook) e as preferências usam a chave de tela 'pcp-cq' (a Expedição usa 'cq')", () => {
    const tel = lerFonte("src/routes/_authenticated/pcp.cq.index.tsx");
    expect(tel).not.toContain("supabase");
    expect(tel).toContain('"pcp-cq"');
    expect(tel).not.toMatch(/useFilterState\("cq"/);
  });

  it("fonte (Debugger E3): 'Agrupar por' no celular ocupa a linha inteira (largura fixa de 11rem sai), nenhum texto de modo é cortado seco (o valor tem `truncate`) e o `ui/select.tsx` não foi editado", () => {
    const tel = lerFonte("src/routes/_authenticated/pcp.cq.index.tsx");
    const gatilho = tel.match(/<SelectTrigger aria-label="Agrupar por" className="([^"]*)"/)?.[1] ?? "";
    expect(gatilho).not.toMatch(/max-sm:w-44|max-sm:w-\d/); // a largura fixa que cortava o texto
    expect(gatilho).toContain("max-sm:flex-1");
    expect(gatilho).toContain("max-sm:min-w-0");
    expect(tel).toMatch(/className="ml-auto flex items-center gap-2 max-sm:w-full"/); // a faixa do seletor ocupa a linha inteira no celular
    expect(tel).toMatch(/<SelectValue>\s*<span className="block truncate">\{nomeDoAgrupamento\(modo\)\}<\/span>/); // reticências, nunca corte seco
    // o nome mostrado fechado é o MESMO da lista de opções (um só lugar), para os 4 modos
    for (const nome of ["Pendente × Confirmado", "Por tecido", "Pendente × Confirmado, por tecido", "Sem agrupar"]) expect(tel).toContain(`nome: "${nome}"`);
    expect(lerFonte("src/components/ui/select.tsx")).toContain("whitespace-nowrap"); // o shadcn segue como veio (o conserto é no uso)
  });
});
