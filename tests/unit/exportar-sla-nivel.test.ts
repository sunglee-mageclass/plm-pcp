// @vitest-environment happy-dom
// Exportar dados › Produto › nível "5. SLA por etapa" — a LIGAÇÃO ao Exportar (pos-f, Task 6). A conta é da Task 5 (`@/lib/exportar/sla-etapas`); a RPC é da Task 4.
// Parte 1: portas puras (argsProdutoComSla, colunasDoNivel, colunasDaPrevia, colunas próprias, catálogo, etiqueta, nível do driver).
// Parte 2: o driver (`chamarRpc` do Produto com RPCs simuladas): o que vai (e o que NUNCA vai) ao `exportar_produtos`, UMA leitura do SLA por exportação,
//   colunas fixas entre páginas, falha que não fica em cache, "Nome" que a pessoa não marcou não vaza.
// Parte 3: `baixarExport` com os níveis "1" e "5": a aba "SLA por etapa" com o cabeçalho de `rotulosExtras` e a coluna dinâmica que não é descartada.
// Sem JSX (arquivo .ts).
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as XLSX from "xlsx";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const rpc = vi.fn();
const writeFile = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...a: unknown[]) => rpc(...a),
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: { tenant_id: "t1" }, error: null }),
          order: async () => ({ data: [], error: null }),
        }),
      }),
    }),
  },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: null, loading: false, canView: () => true, canEdit: () => true }) }));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));
// `baixarExport` grava com o fork `xlsx-js-style`: só o `writeFile` é capturado (o resto é o fork real).
vi.mock("xlsx-js-style", async (orig) => {
  const m = (await orig()) as { default?: Record<string, unknown> };
  const real = m.default ?? (m as Record<string, unknown>);
  return { default: { ...real, writeFile } };
});

import { argsProdutoComSla, driverProduto, NIVEIS_PRODUTO, NOME_ABA_PRODUTO, juntarNivelSla } from "@/components/exportar/drivers/produto";
import type { RecorteAtivo, RespostaExport } from "@/components/exportar/drivers/tipos";
import { CAMPOS_EXPORT } from "@/lib/integracao/campos-export";
import { catalogoDoTipo, keysValidasDoTipo, rotuloEmQualquerCatalogo, rotulosDoTipo } from "@/lib/exportar/campos-por-tipo";
import { colunasDoNivel } from "@/lib/exportar/visibilidade";
import { colunasDaPrevia } from "@/lib/exportar/grade-nivel";
import { colunasPropriasDoNivel } from "@/lib/exportar/previa-abas";
import { CAMPOS_SLA_ETAPA, chaveSlaDinamica } from "@/lib/exportar/sla-etapas";
import { ehEditavel } from "@/lib/exportar/colunas-editaveis";
import { estadoCelula } from "@/components/exportar/PreviaTabela";
import { ETIQUETA_SKU_E_COR, ETIQUETA_SO_SLA, etiquetaDaColuna } from "@/components/exportar/etiqueta-coluna";
import { baixarExport } from "@/lib/integracao/export";
import { mensagemErro } from "@/lib/erro-mensagem";

const SETE = CAMPOS_SLA_ETAPA.map((c) => c.key);

// ---------------------------------------------------------------------------------------------------------------------
// Parte 1 — portas puras
// ---------------------------------------------------------------------------------------------------------------------
describe("argsProdutoComSla — o que vai ao servidor", () => {
  it("tira toda chave de SLA e o nível 5; com SLA pedido garante o nível 1 (que traz o `_modelo_id`)", () => {
    expect(argsProdutoComSla(["nome", "sla_etapa_dias", "mov_dias"], ["4", "5"])).toEqual({
      camposServidor: ["nome", "mov_dias"], niveisServidor: ["1", "4"], querSla: true, querNivel1: false,
    });
  });
  it("só colunas de SLA: o servidor recebe ao menos 1 coluna (nome)", () => {
    expect(argsProdutoComSla(["sla_total_dias"], ["5"]).camposServidor).toEqual(["nome"]);
    expect(argsProdutoComSla(["sla_total_dias"], ["5"]).niveisServidor).toEqual(["1"]);
  });
  it("sem o nível 5 nada muda (nenhum nível ou coluna some, ordem mantida)", () => {
    expect(argsProdutoComSla(["nome"], ["1", "2"])).toEqual({ camposServidor: ["nome"], niveisServidor: ["1", "2"], querSla: false, querNivel1: true });
  });
  it("nível 1 marcado junto do 5: o 1 fica e a resposta o levará", () => {
    const r = argsProdutoComSla(["nome", "sla_total_dias"], ["1", "5"]);
    expect(r).toEqual({ camposServidor: ["nome"], niveisServidor: ["1"], querSla: true, querNivel1: true });
  });
  it("coluna dinâmica por etapa (`sla__…`) também não vai ao servidor; chave de SLA com o nível 5 desmarcado (pref antiga) idem", () => {
    expect(argsProdutoComSla(["nome", chaveSlaDinamica("servicos", "dias"), "sla_etapa_ideal"], ["1"]).camposServidor).toEqual(["nome"]);
  });
  it("não muta as entradas", () => {
    const c = Object.freeze(["nome", "sla_total_dias"]) as string[];
    const n = Object.freeze(["5"]) as string[];
    expect(() => argsProdutoComSla(c, n)).not.toThrow();
  });
});

describe("colunasDoNivel / colunasDaPrevia — as colunas dinâmicas de SLA", () => {
  const cat = catalogoDoTipo("produto");
  const dias = chaveSlaDinamica("servicos", "dias");
  it("a coluna por etapa e os totais valem SÓ no nível 5; o nome vale em todos", () => {
    expect(colunasDoNivel(["nome", "cor_base", dias, "sla_total_dias"], "5", cat)).toEqual(["nome", dias, "sla_total_dias"]);
    expect(colunasDoNivel(["nome", dias, "sla_total_dias"], "1", cat)).toEqual(["nome"]);
    expect(colunasDoNivel(["nome", dias], "4", cat)).toEqual(["nome"]);
  });
  it("a prévia leva também as dinâmicas de SLA que a resposta trouxe (e só elas: o mestre marcado não vira coluna)", () => {
    expect(colunasDaPrevia(["nome", "sla_etapa_dias"], ["nome", dias])).toEqual(["nome", dias]);
    expect(colunasDaPrevia(["nome", "sla_etapa_dias", "sla_total_dias"], ["nome", "sla_total_dias", dias])).toEqual(["nome", "sla_total_dias", dias]);
  });
  it("colunas próprias do nível 5 = as 7 do catálogo", () => {
    expect(colunasPropriasDoNivel(cat, "5")).toHaveLength(7);
    expect(colunasPropriasDoNivel(cat, "5")).toEqual(SETE);
  });
});

describe("catálogo do Produto com o grupo SLA por etapa", () => {
  it("`catalogoDoTipo('produto')` = os campos de sempre + os 7 do SLA, e é UM objeto só (o driver o usa por identidade)", () => {
    const cat = catalogoDoTipo("produto");
    expect(cat).toBe(catalogoDoTipo("produto"));
    expect(cat.slice(0, CAMPOS_EXPORT.length)).toEqual(CAMPOS_EXPORT);
    expect(cat.slice(CAMPOS_EXPORT.length).map((c) => c.key)).toEqual(SETE);
    expect(driverProduto.catalogo).toBe(cat);
  });
  it("CAMPOS_EXPORT NÃO muda (o anti-drift com o `v_catalogo` do banco segue valendo)", () => {
    expect(CAMPOS_EXPORT.some((c) => c.key.startsWith("sla_"))).toBe(false);
  });
  it("as 7 chaves são válidas e têm rótulo (mensagem de erro do servidor, `rotulosDoTipo`)", () => {
    const validas = keysValidasDoTipo("produto");
    const rotulos = rotulosDoTipo("produto");
    for (const k of SETE) {
      expect(validas.has(k), k).toBe(true);
      expect(rotulos.get(k), k).toBeTruthy();
      expect(rotuloEmQualquerCatalogo(k), k).toBe(rotulos.get(k));
    }
  });
  it("nenhuma chave nova repete uma de `CAMPOS_EXPORT`, nem do tecido/aviamento/insumo (o rótulo único por chave)", () => {
    const antigas = new Set(CAMPOS_EXPORT.map((c) => c.key));
    for (const k of SETE) expect(antigas.has(k), k).toBe(false);
  });
});

describe("o nível 5 é SÓ LEITURA (a edição inline é opt-in por chave e só existe na Visão Geral, que só tem os níveis 1 e 2)", () => {
  it("nenhuma das 7 colunas do SLA nem a coluna por etapa é editável, para qualquer origem, estado e permissão; a célula é de leitura", () => {
    const chaves = [...CAMPOS_SLA_ETAPA.map((c) => c.key), chaveSlaDinamica("kanban:desenho", "dias"), chaveSlaDinamica("kanban:desenho", "ideal"), chaveSlaDinamica("kanban:desenho", "desvio")];
    for (const k of chaves) {
      for (const origem of ["interno", "revenda", "importado"]) {
        expect(ehEditavel(k, origem, "nao", true, true), `${k} (${origem})`).toBe(false);
        expect(estadoCelula(k, origem, "nao", true, true).tipo, `${k} (${origem})`).toBe("leitura");
      }
    }
  });
});

describe("etiqueta do nível 5", () => {
  const por = (k: string) => CAMPOS_SLA_ETAPA.find((c) => c.key === k)!;
  it("coluna com `niveis` contendo '5' leva 'só SLA por etapa' (antes do caso do 4)", () => {
    expect(ETIQUETA_SO_SLA.texto).toBe("só SLA por etapa");
    for (const c of CAMPOS_SLA_ETAPA) expect(etiquetaDaColuna(c, "produto"), c.key).toBe(ETIQUETA_SO_SLA);
    expect(etiquetaDaColuna(por("sla_total_dias"), "produto")).not.toBe(ETIQUETA_SKU_E_COR);
  });
});

describe("níveis e abas do driver Produto", () => {
  it("o nível 5 é oferecido, marca as próprias colunas e tem o texto do brief; a aba chama 'SLA por etapa'", () => {
    expect(NIVEIS_PRODUTO.map((n) => n.valor)).toEqual(["1", "2", "4", "5"]);
    const n5 = NIVEIS_PRODUTO.find((n) => n.valor === "5")!;
    expect(n5.rotulo).toBe("5. SLA por etapa");
    expect(n5.ajuda).toBe("1 linha por produto; para cada etapa, os dias, o SLA ideal e o desvio (os números do Dashboard › Leadtime)");
    expect(n5.marcaColunasProprias).toBe(true);
    expect(NOME_ABA_PRODUTO["5"]).toBe("SLA por etapa");
    expect(driverProduto.nomeAba).toBe(NOME_ABA_PRODUTO);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Parte 2 — o driver (`chamarRpc`) com as RPCs simuladas
// ---------------------------------------------------------------------------------------------------------------------
const PREFIXO = "wish360:uipref:export:anon:";
const semear = (chave: string, valor: string[]) => localStorage.setItem(`${PREFIXO}integracao:${chave}`, JSON.stringify(valor));

const ETAPAS = [
  { etapa: "planejamento", tipo: "macro", label: "Planejamento", idealDias: 7 },
  { etapa: "servicos", tipo: "macro", label: "Tempo em produção", idealDias: 7 },
  { etapa: "cq", tipo: "macro", label: "CQ", idealDias: 3 },
];
/** A loja inteira (como a RPC devolve): A e B no recorte da página 1; Z só existe fora do recorte e foi o único a medir o CQ. */
const SLA_LOJA = {
  etapas: ETAPAS,
  kanbanOrder: null,
  slaServico: "servicos",
  itens: [
    { modelo_id: "mA", ref: "R-A", nome: "A", duracoes: { planejamento: 3, servicos: 10 } },
    { modelo_id: "mB", ref: "R-B", nome: "B", duracoes: { planejamento: 4 } },
    { modelo_id: "mZ", ref: "R-Z", nome: "Z", duracoes: { cq: 2 } },
  ],
};
const LINHAS = {
  pagina1: [{ _modelo_id: "mA", nome: "A", lancamento: "1" }, { _modelo_id: "mB", nome: "B", lancamento: "1" }],
  pagina2: [{ _modelo_id: "mZ", nome: "Z", lancamento: "1" }],
};
let respostaSla: { data: unknown; error: unknown };
let paginaServidor: keyof typeof LINHAS;
function bancoFake() {
  rpc.mockImplementation(async (nome: string, args?: Record<string, unknown>) => {
    if (nome === "opcoes_colecao_modelos") return { data: { colecoes: ["Verão"], subcolecoes: [] }, error: null };
    if (nome === "exportar_subcolecoes") return { data: [], error: null };
    if (nome === "lancamento_opcoes" || nome === "listar_lancamento_opcoes") return { data: [], error: null };
    if (nome === "exportar_produtos") {
      const linhas = LINHAS[paginaServidor];
      const campos = args?._campos as string[];
      const todos: Record<string, Record<string, unknown>[]> = { "1": linhas, "2": [{ nome: "A", cor_base: "Preto" }] };
      const pedidos = (args?._niveis as string[]) ?? [];
      // o servidor de mentira só devolve os níveis pedidos (e recusa o que não conhece, como o de verdade)
      expect(pedidos.every((n) => n in todos), `níveis que o servidor não conhece: ${pedidos}`).toBe(true);
      return { data: { colunas: campos, total: 3, niveis: Object.fromEntries(pedidos.map((n) => [n, todos[n]])) }, error: null };
    }
    if (nome === "exportar_sla_etapas") return respostaSla;
    return { data: null, error: null };
  });
}
const chamadas = (nome: string) => rpc.mock.calls.filter((a) => a[0] === nome);

const montados: { unmount: () => void; el: HTMLElement }[] = [];
async function folgar(n = 4) {
  for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
/** Monta um hospedeiro mínimo que entrega o `recorte` do driver Produto (o hook só vive dentro de um componente). */
async function recorteDoProduto(): Promise<() => RecorteAtivo> {
  semear("colecao", ["Verão"]);
  let atual: RecorteAtivo | null = null;
  function Hospedeiro() {
    atual = driverProduto.useRecorte(["1", "5"]);
    return null;
  }
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  montados.push({ unmount: () => root.unmount(), el: container });
  await act(async () => { root.render(createElement(QueryClientProvider, { client: qc }, createElement(Hospedeiro))); });
  await folgar(6);
  return () => atual!;
}

afterEach(() => {
  for (const m of montados.splice(0)) { act(() => m.unmount()); m.el.remove(); }
});
beforeEach(() => {
  rpc.mockReset();
  writeFile.mockReset();
  localStorage.clear();
  respostaSla = { data: SLA_LOJA, error: null };
  paginaServidor = "pagina1";
  bancoFake();
});

const CAMPOS_TELA = ["nome", "sla_etapa_dias", "sla_etapa_ideal", "sla_etapa_desvio", "sla_total_dias", "sla_total_desvio"];

describe("driver Produto › chamarRpc com o nível 5", () => {
  it("o `exportar_produtos` NUNCA recebe o nível 5 nem chave de SLA; recebe o nível 1 (o `_modelo_id` das linhas)", async () => {
    const recorte = await recorteDoProduto();
    await recorte().chamarRpc(CAMPOS_TELA, ["5"], 50, 0, false);
    const args = chamadas("exportar_produtos")[0][1] as Record<string, unknown>;
    expect(args._niveis).toEqual(["1"]);
    expect(args._campos).toEqual(["nome"]);
    expect(JSON.stringify(args)).not.toMatch(/sla_|sla__|"5"/);
  });

  it("o SLA é lido UMA vez por exportação: 2 chamadas (páginas da prévia, o Baixar) usam o mesmo cache", async () => {
    const recorte = await recorteDoProduto();
    await recorte().chamarRpc(CAMPOS_TELA, ["5"], 50, 0, false);
    paginaServidor = "pagina2";
    await recorte().chamarRpc(CAMPOS_TELA, ["5"], 50, 50, false);
    await recorte().chamarRpc(CAMPOS_TELA, ["5"], null, 0, false);
    expect(chamadas("exportar_sla_etapas")).toHaveLength(1);
    expect(chamadas("exportar_produtos")).toHaveLength(3);
  });

  it("sem o nível 5 a RPC do SLA nem é chamada, e a resposta é a do servidor como veio", async () => {
    const recorte = await recorteDoProduto();
    const r = await recorte().chamarRpc(["nome"], ["1", "2"], 50, 0, false);
    expect(chamadas("exportar_sla_etapas")).toHaveLength(0);
    expect(Object.keys(r.niveis).sort()).toEqual(["1", "2"]);
    expect(r.rotulosExtras).toBeUndefined();
  });

  it("as colunas por etapa saem de TODA a loja: a mesma lista na página 1 e na página 2, e no Baixar (Ruling T5-2)", async () => {
    const recorte = await recorteDoProduto();
    const p1 = await recorte().chamarRpc(CAMPOS_TELA, ["5"], 50, 0, false);
    paginaServidor = "pagina2";
    const p2 = await recorte().chamarRpc(CAMPOS_TELA, ["5"], 50, 50, false);
    expect(p1.colunas).toEqual(p2.colunas);
    expect(p1.rotulosExtras).toEqual(p2.rotulosExtras);
    // o CQ só foi medido pelo produto Z (fora da página 1), e a coluna dele existe nas duas
    expect(p1.colunas).toContain(chaveSlaDinamica("cq", "dias"));
    // o produto Z da página 2 tem o número dele; os da página 1 ficam com a célula vazia
    expect(p2.niveis["5"][0][chaveSlaDinamica("cq", "dias")]).toBe(2);
    expect(p1.niveis["5"][0][chaveSlaDinamica("cq", "dias")]).toBeNull();
  });

  it("devolve `colunas` = as marcadas do servidor + os totais marcados + as dinâmicas; o mestre NUNCA é coluna; `rotulosExtras` dá o cabeçalho de cada uma", async () => {
    const recorte = await recorteDoProduto();
    const r = await recorte().chamarRpc(CAMPOS_TELA, ["5"], 50, 0, false);
    expect(r.colunas.slice(0, 3)).toEqual(["nome", "sla_total_dias", "sla_total_desvio"]);
    for (const mestre of ["sla_etapa_dias", "sla_etapa_ideal", "sla_etapa_desvio"]) expect(r.colunas).not.toContain(mestre);
    const dinamicas = r.colunas.slice(3);
    expect(dinamicas.length).toBeGreaterThan(0);
    expect(dinamicas).toContain(chaveSlaDinamica("servicos", "dias"));
    expect(r.rotulosExtras?.[chaveSlaDinamica("servicos", "dias")]).toBe("Tempo em produção — dias");
    expect(r.rotulosExtras?.[chaveSlaDinamica("servicos", "ideal")]).toBe("Tempo em produção — SLA ideal");
    for (const k of dinamicas) expect(r.rotulosExtras?.[k], k).toBeTruthy();
  });

  it("(M1) a ordem das colunas do arquivo é a da marcação (a mesma da prévia, inclusive depois de arrastar um total para antes do Nome)", async () => {
    const recorte = await recorteDoProduto();
    const campos = ["sla_total_desvio", "nome", "sla_etapa_dias", "sla_total_dias", "sla_etapa_ideal"];
    const r = await recorte().chamarRpc(campos, ["5"], 50, 0, false);
    // os totais ficam onde a pessoa os pôs; as por etapa vêm depois (como a prévia as põe); mestre nunca é coluna
    expect(r.colunas.slice(0, 3)).toEqual(["sla_total_desvio", "nome", "sla_total_dias"]);
    expect(r.colunas.slice(3).every((k) => k.startsWith("sla__"))).toBe(true);
    // a prévia (colunasDaPrevia sobre a marcação e a resposta) dá a MESMA lista que o arquivo (baixarExport usa `colunas` da resposta)
    expect(colunasDaPrevia(campos, r.colunas)).toEqual(r.colunas);
  });

  it("nível 1 NÃO marcado: a resposta só traz o nível 5; marcado junto: traz os dois", async () => {
    const recorte = await recorteDoProduto();
    const so5 = await recorte().chamarRpc(CAMPOS_TELA, ["5"], 50, 0, false);
    expect(Object.keys(so5.niveis)).toEqual(["5"]);
    const dois = await recorte().chamarRpc(CAMPOS_TELA, ["1", "5"], 50, 0, false);
    expect(Object.keys(dois.niveis).sort()).toEqual(["1", "5"]);
    expect(dois.niveis["1"]).toHaveLength(2);
    expect(dois.niveis["5"].map((l) => l.nome)).toEqual(["A", "B"]);
  });

  it("o 'Nome' que o servidor foi obrigado a devolver (só havia coluna de SLA marcada) NÃO vira coluna do arquivo", async () => {
    const recorte = await recorteDoProduto();
    const r = await recorte().chamarRpc(["sla_total_dias"], ["5"], 50, 0, false);
    expect(chamadas("exportar_produtos")[0][1]).toMatchObject({ _campos: ["nome"] });
    expect(r.colunas).not.toContain("nome");
    expect(r.colunas[0]).toBe("sla_total_dias");
  });

  it("o nome do Lançamento (que o driver troca no nível 1) chega às linhas do nível 5", async () => {
    const recorte = await recorteDoProduto();
    const r = await recorte().chamarRpc(["nome", "lancamento", "sla_total_dias"], ["5"], 50, 0, false);
    // sem lista de lançamentos configurada o número fica como veio, mas a coluna existe na linha do nível 5 (a troca roda ANTES de montar o nível 5)
    expect(r.niveis["5"][0].lancamento).toBeDefined();
    expect(r.colunas).toContain("lancamento");
  });

  it("(M2) erro da RPC do SLA (função ausente = site novo com banco sem a 999950; erro interno): a tela diz «Não foi possível ler o SLA por etapa.»", async () => {
    const recorte = await recorteDoProduto();
    for (const erro of [
      { code: "PGRST202", message: "Could not find the function public.exportar_sla_etapas without parameters in the schema cache" },
      { code: "42883", message: "function public.exportar_sla_etapas() does not exist" },
      { code: "XX000", message: "internal error" },
    ]) {
      respostaSla = { data: null, error: erro };
      const rej = await recorte().chamarRpc(CAMPOS_TELA, ["5"], 50, 0, false).then(() => null, (e: unknown) => e);
      expect(rej, erro.code).toBeInstanceOf(Error);
      expect(mensagemErro(rej, "Não foi possível carregar a prévia."), erro.code).toBe("Não foi possível ler o SLA por etapa.");
    }
  });

  it("(M2) permissão (42501), sessão vencida e falha de conexão seguem com o texto próprio deles (o `mensagemErro` já os traduz)", async () => {
    const recorte = await recorteDoProduto();
    const casos: [unknown, string][] = [
      [{ code: "42501", message: "Sem permissao para exportar dados" }, "Você não tem permissão para esta ação."],
      [{ code: "PGRST301", message: "JWT expired" }, "Sua sessão expirou. Entre novamente."],
      // PostgREST v14: JWT vencido vem como PGRST303 (PGRST301 ficou para a assinatura inválida); o texto da pessoa é o mesmo
      [{ code: "PGRST303", message: "JWT expired" }, "Sua sessão expirou. Entre novamente."],
      [new TypeError("Failed to fetch"), "Falha de conexão. Verifique sua internet e tente novamente."],
    ];
    for (const [erro, texto] of casos) {
      respostaSla = { data: null, error: erro };
      const rej = await recorte().chamarRpc(CAMPOS_TELA, ["5"], 50, 0, false).then(() => null, (e: unknown) => e);
      expect(rej).toBe(erro); // o mesmo erro, sem embrulhar
      expect(mensagemErro(rej, "Não foi possível carregar a prévia.")).toBe(texto);
    }
  });

  it("falha ao ler o SLA (RPC com erro) rejeita e NÃO fica em cache: a chamada seguinte tenta de novo", async () => {
    const recorte = await recorteDoProduto();
    respostaSla = { data: null, error: { code: "42501", message: "Sem permissão" } };
    await expect(recorte().chamarRpc(CAMPOS_TELA, ["5"], 50, 0, false)).rejects.toBeTruthy();
    respostaSla = { data: SLA_LOJA, error: null };
    const ok = await recorte().chamarRpc(CAMPOS_TELA, ["5"], 50, 0, false);
    expect(ok.niveis["5"]).toHaveLength(2);
    expect(chamadas("exportar_sla_etapas")).toHaveLength(2);
  });

  it("resposta do SLA sem a lista de etapas/itens: erro com o texto da tela, e também sem cache", async () => {
    const recorte = await recorteDoProduto();
    respostaSla = { data: { foo: 1 }, error: null };
    await expect(recorte().chamarRpc(CAMPOS_TELA, ["5"], 50, 0, false)).rejects.toThrow("Não foi possível ler o SLA por etapa.");
    respostaSla = { data: SLA_LOJA, error: null };
    await expect(recorte().chamarRpc(CAMPOS_TELA, ["5"], 50, 0, false)).resolves.toBeTruthy();
    expect(chamadas("exportar_sla_etapas")).toHaveLength(2);
  });
});

describe("juntarNivelSla — a junção pura", () => {
  const dados: RespostaExport = { colunas: ["nome", "gplan__40|M"], total: 2, niveis: { "1": [{ _modelo_id: "mA", nome: "A", "gplan__40|M": 3 }] } };
  const sla = { ...SLA_LOJA } as unknown as Parameters<typeof juntarNivelSla>[3];
  it("a coluna dinâmica de GRADE que o servidor expandiu continua, e o resto do que ele devolveu não se perde (total)", () => {
    const r = juntarNivelSla(dados, ["nome", "grade_qtd_planejada", "sla_total_dias"], { querNivel1: true }, sla);
    expect(r.colunas[0]).toBe("nome");
    expect(r.colunas).toContain("gplan__40|M");
    expect(r.total).toBe(2);
    expect(dados.niveis["1"]).toHaveLength(1); // a resposta do servidor (do cache do React Query) não é mutada
    expect(Object.keys(dados.niveis)).toEqual(["1"]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Parte 3 — o arquivo
// ---------------------------------------------------------------------------------------------------------------------
describe("baixarExport — níveis 1 e 5", () => {
  beforeAll(async () => { await import("xlsx-js-style"); }, 30_000);
  let escrito: { wb: XLSX.WorkBook; nome: string } | null;
  beforeEach(() => {
    escrito = null;
    writeFile.mockImplementation((wb: XLSX.WorkBook, nome: string) => { escrito = { wb, nome }; });
  });
  const aba = (nome: string): string[][] => XLSX.utils.sheet_to_json(escrito!.wb.Sheets[nome], { header: 1, raw: false }) as string[][];

  it("a aba 'SLA por etapa' tem o cabeçalho que veio em `rotulosExtras` e a coluna dinâmica NÃO é descartada; a aba SKU não leva nada de SLA; nenhum mestre vira cabeçalho", async () => {
    const recorte = await recorteDoProduto();
    const dados = await recorte().chamarRpc(["nome", "sla_etapa_dias", "sla_etapa_ideal", "sla_etapa_desvio", "sla_total_dias", "sla_total_ideal"], ["1", "5"], null, 0, false);
    const rotulos = new Map([...rotulosDoTipo("produto"), ...Object.entries(dados.rotulosExtras ?? {})]);
    const gerou = await baixarExport(dados, ["1", "5"], "exp", {
      rotulos, nomeAba: NOME_ABA_PRODUTO, keysValidas: keysValidasDoTipo("produto"), catalogo: catalogoDoTipo("produto"),
    });
    expect(gerou).toBe(true);
    expect(escrito?.nome).toBe("exp.xlsx");
    const sla = aba("SLA por etapa");
    expect(sla[0]).toContain("Tempo em produção — dias");
    expect(sla[0]).toContain("Planejamento — SLA ideal");
    expect(sla[0]).toContain("Total (dias) — todas as etapas");
    expect(sla[0]).toContain("SLA total (dias)");
    expect(sla[0]).not.toContain("Dias em cada etapa"); // o mestre nunca é coluna
    expect(sla[0]).not.toContain("SLA ideal de cada etapa");
    expect(sla[0][0]).toBe("Nome");
    expect(sla.length).toBe(3); // cabeçalho + A + B
    const colDias = sla[0].indexOf("Planejamento — dias");
    expect(sla[1][colDias]).toBe("3");
    // a aba do nível 1 só tem o que vale para ele
    expect(aba("SKU")[0]).toEqual(["Nome"]);
  });

  it("só o nível 5 marcado: 1 aba e a extensão é .csv (como qualquer nível único)", async () => {
    const recorte = await recorteDoProduto();
    const dados = await recorte().chamarRpc(["nome", "sla_total_dias"], ["5"], null, 0, false);
    const gerou = await baixarExport(dados, ["5"], "exp", {
      rotulos: new Map([...rotulosDoTipo("produto"), ...Object.entries(dados.rotulosExtras ?? {})]),
      nomeAba: NOME_ABA_PRODUTO, keysValidas: keysValidasDoTipo("produto"), catalogo: catalogoDoTipo("produto"),
    });
    expect(gerou).toBe(true);
    expect(escrito?.nome).toBe("exp.csv");
  });
});
