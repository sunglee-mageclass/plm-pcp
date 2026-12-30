// @vitest-environment happy-dom
// Bloco "Medidas do CQ do PCP" no fim da seção 1 do Sheet do Planejamento (pós-F, Task 2 do plano `2026-12-30-cq-medidas-no-sheet`) — SÓ LEITURA.
// Cobre: a regra pura (`src/lib/sheet-cq-medidas.ts`), a consulta (`useSheetCqMedidas`), o componente (`CqMedidasBloco`, de verdade, com o `supabase` e os hooks de loja simulados) e a fiação
// (slot da seção 1, contexto que mostra o bloco, chave do Realtime). É `.test.ts` com `createElement` (o `vitest.config.ts` só coleta `tests/**/*.test.ts`; não há `@testing-library`).
// O que o brief manda provar (Review Focus 1–5): sem permissão = nada e sem erro; tamanho fora da grade vai ao fim; registro reaberto mostra "Pendente"; acessório "UN"; linha sem medida = "—".
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  colunasDasMedidas,
  estadoDoCq,
  linhaDaMedida,
  montarRegistroSheet,
  temMedidaNoCq,
  TEXTO_ERRO_CARGA_CQ,
  TITULO_BLOCO_CQ,
} from "@/lib/sheet-cq-medidas";
import { mostraMedidasCq } from "@/components/planejamento/planejamento-detail/contexto";
import type { CqPcpLinha } from "@/lib/cq-pcp";
import { conteudoDaTela } from "@/lib/manual/tipos-conteudo";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const L = (chave: string, rotulo: string, medidas: { tam: string; cm: number }[] = [], manual = false): CqPcpLinha => ({ chave, rotulo, manual, medidas });
const fonte = (rel: string) => fs.readFileSync(path.resolve(__dirname, "../..", rel), "utf8");

// ───────────────────────────────────────────────────────────── regra pura ─────────────────────────────────────────────────────────────
describe("temMedidaNoCq: o bloco só existe com pelo menos 1 cm em alguma linha", () => {
  it("lista vazia e linhas sem medidas = false", () => {
    expect(temMedidaNoCq([])).toBe(false);
    expect(temMedidaNoCq([L("busto", "BUSTO"), L("cintura", "CINTURA", [])])).toBe(false);
  });
  it("uma cm em qualquer linha = true (0 também é medida; lixo não é)", () => {
    expect(temMedidaNoCq([L("busto", "BUSTO"), L("cintura", "CINTURA", [{ tam: "38|P", cm: 70 }])])).toBe(true);
    expect(temMedidaNoCq([L("busto", "BUSTO", [{ tam: "38|P", cm: 0 }])])).toBe(true);
    expect(temMedidaNoCq([L("busto", "BUSTO", [{ tam: "38|P", cm: null as unknown as number }, { tam: "40|M", cm: Number.NaN }])])).toBe(false);
  });
  it("registro torto (linhas que não são lista, medidas ausentes) não quebra", () => {
    expect(temMedidaNoCq(null as unknown as CqPcpLinha[])).toBe(false);
    expect(temMedidaNoCq([{ chave: "x", rotulo: "X", manual: false } as unknown as CqPcpLinha])).toBe(false);
  });
});

describe("colunasDasMedidas: os tamanhos que aparecem em alguma medida", () => {
  it("ordemLoja [P, M, G] e medidas só em G e P → [P, G] (a ordem da loja manda, não a de aparição)", () => {
    const linhas = [L("busto", "BUSTO", [{ tam: "G", cm: 1 }]), L("cintura", "CINTURA", [{ tam: "P", cm: 2 }])];
    expect(colunasDasMedidas(linhas, ["P", "M", "G"])).toEqual(["P", "G"]);
  });
  it('"GG" que a loja tirou da grade vai ao fim, depois dos da loja, na ordem da 1ª aparição; "UN" sozinho → ["UN"]', () => {
    const linhas = [
      L("busto", "BUSTO", [{ tam: "GG", cm: 1 }, { tam: "G", cm: 2 }]),
      L("cintura", "CINTURA", [{ tam: "XGG", cm: 3 }, { tam: "P", cm: 4 }]),
    ];
    expect(colunasDasMedidas(linhas, ["P", "M", "G"])).toEqual(["P", "G", "GG", "XGG"]);
    expect(colunasDasMedidas([L("largura", "LARGURA", [{ tam: "UN", cm: 30 }])], ["P", "M", "G"])).toEqual(["UN"]);
  });
  it("tamanho repetido em várias linhas entra uma vez; célula sem cm não cria coluna; sem medida nenhuma = nenhuma coluna", () => {
    const linhas = [
      L("busto", "BUSTO", [{ tam: "38|P", cm: 1 }, { tam: "40|M", cm: null as unknown as number }]),
      L("cintura", "CINTURA", [{ tam: "38|P", cm: 2 }]),
    ];
    expect(colunasDasMedidas(linhas, ["38|P", "40|M"])).toEqual(["38|P"]);
    expect(colunasDasMedidas([L("busto", "BUSTO")], ["38|P"])).toEqual([]);
  });
  it("a ordem da loja repetida não duplica coluna", () => {
    expect(colunasDasMedidas([L("a", "A", [{ tam: "P", cm: 1 }])], ["P", "P", "M"])).toEqual(["P"]);
  });
});

describe("estadoDoCq: a marca do bloco", () => {
  // 30/12/2026 08:05 no horário de Brasília (UTC-3, sem horário de verão desde 2019) = 11:05 UTC.
  const EM = "2026-12-30T11:05:00.000Z";
  it("pendente com confirmado_* antigo (registro reaberto) → só 'Pendente'", () => {
    expect(estadoDoCq({ status: "pendente", confirmado_por_nome: "Ana", confirmado_em: EM })).toBe("Pendente");
    expect(estadoDoCq({ status: "pendente", confirmado_por_nome: null, confirmado_em: null })).toBe("Pendente");
  });
  it("confirmado → 'Confirmado por Ana em 30/12/2026 08:05' (hora local por padrão; o fuso da loja pode ser passado)", () => {
    const local = new Date(2026, 11, 30, 8, 5, 0).toISOString();
    expect(estadoDoCq({ status: "confirmado", confirmado_por_nome: "Ana", confirmado_em: local })).toBe("Confirmado por Ana em 30/12/2026 08:05");
    expect(estadoDoCq({ status: "confirmado", confirmado_por_nome: "Ana", confirmado_em: EM }, "America/Sao_Paulo")).toBe("Confirmado por Ana em 30/12/2026 08:05");
    expect(estadoDoCq({ status: "confirmado", confirmado_por_nome: "Ana", confirmado_em: EM }, "UTC")).toBe("Confirmado por Ana em 30/12/2026 11:05");
  });
  it("confirmado sem nome (ou nome só de espaços) → 'Confirmado em <data>'; sem data → o que houver; nada → 'Confirmado'", () => {
    expect(estadoDoCq({ status: "confirmado", confirmado_por_nome: null, confirmado_em: EM }, "America/Sao_Paulo")).toBe("Confirmado em 30/12/2026 08:05");
    expect(estadoDoCq({ status: "confirmado", confirmado_por_nome: "   ", confirmado_em: EM }, "America/Sao_Paulo")).toBe("Confirmado em 30/12/2026 08:05");
    expect(estadoDoCq({ status: "confirmado", confirmado_por_nome: "Ana", confirmado_em: null })).toBe("Confirmado por Ana");
    expect(estadoDoCq({ status: "confirmado", confirmado_por_nome: null, confirmado_em: null })).toBe("Confirmado");
    expect(estadoDoCq({ status: "confirmado", confirmado_por_nome: "Ana", confirmado_em: "lixo" })).toBe("Confirmado por Ana");
  });
});

describe("linhaDaMedida / montarRegistroSheet", () => {
  it("célula sem medida = '—'; número com vírgula decimal e sem zero sobrando (o mesmo texto da ficha do CQ do PCP)", () => {
    const l = L("busto", "BUSTO", [{ tam: "38|P", cm: 92.5 }, { tam: "40|M", cm: 96 }, { tam: "42|G", cm: 0 }, { tam: "44|GG", cm: 1234.5 }]);
    expect(linhaDaMedida(l, ["38|P", "40|M", "42|G", "44|GG", "46|XGG"])).toEqual(["92,5", "96", "0", "1.234,5", "—"]);
    expect(linhaDaMedida(L("cintura", "CINTURA"), ["38|P"])).toEqual(["—"]);
  });
  it("registro: a PRIMEIRA linha da lista (a FK não é UNIQUE); lista vazia ou sem lista = null (nunca erro)", () => {
    const cru = { status: "confirmado", linhas: [L("busto", "BUSTO", [{ tam: "P", cm: 1 }])], confirmado_em: "2026-12-30T11:05:00Z", confirmado_por_nome: "Ana" };
    expect(montarRegistroSheet([cru, { ...cru, status: "pendente" }])).toEqual({ status: "confirmado", linhas: cru.linhas, confirmado_em: "2026-12-30T11:05:00Z", confirmado_por_nome: "Ana" });
    expect(montarRegistroSheet([])).toBeNull();
    expect(montarRegistroSheet(null)).toBeNull();
    expect(montarRegistroSheet(undefined)).toBeNull();
  });
  it("status desconhecido = pendente; linhas que não são lista = []", () => {
    expect(montarRegistroSheet([{ status: "x", linhas: "lixo", confirmado_em: null, confirmado_por_nome: null }])).toEqual({ status: "pendente", linhas: [], confirmado_em: null, confirmado_por_nome: null });
  });
});

describe("contexto: onde o bloco aparece", () => {
  it("só no Sheet aberto pela página do Planejamento (não no Desenvolvimento, na Integração, no Produto Acabado nem no PCP › Etapas)", () => {
    expect(mostraMedidasCq("planejamento")).toBe(true);
    for (const c of ["desenvolvimento", "integracao", "produto-acabado", "pcp-etapas"] as const) expect(mostraMedidasCq(c), c).toBe(false);
  });
});

// ───────────────────────────────────────────────────────────── a consulta + o componente ─────────────────────────────────────────────────────────────
type Resp = { data: unknown; error: unknown };
const m = vi.hoisted(() => ({
  resposta: { data: [], error: null } as { data: unknown; error: unknown },
  /** A resposta é uma FUNÇÃO quando o teste quer trocar entre a 1ª e a 2ª leitura (erro e depois certo). */
  respostaFn: null as null | (() => { data: unknown; error: unknown } | Promise<{ data: unknown; error: unknown }>),
  chamadas: [] as { tabela: string; select: string; filtros: [string, unknown][]; usouMaybeSingle: boolean }[],
  tamanhos: { tamanhos: ["34|PPP", "36|PP", "38|P", "40|M", "42|G", "44|GG"], carregando: false, erro: false, tentando: false, tentarDeNovo: () => {} },
  fuso: "America/Sao_Paulo",
  tenant: "loja-1" as string | null,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabela: string) => {
      const reg = { tabela, select: "", filtros: [] as [string, unknown][], usouMaybeSingle: false };
      m.chamadas.push(reg);
      const b: any = {
        select: (c: string) => { reg.select = c; return b; },
        eq: (col: string, v: unknown) => { reg.filtros.push([col, v]); return b; },
        order: () => b,
        maybeSingle: () => { reg.usouMaybeSingle = true; return b; },
        then: (ok: (r: Resp) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(m.respostaFn ? m.respostaFn() : m.resposta).then(ok, ko),
      };
      return b;
    },
  },
}));
vi.mock("@/hooks/useActiveTenantId", () => ({
  useActiveTenant: () => ({ tenantId: m.tenant, resolvido: true, erro: false, tentando: false, tentarDeNovo: () => {} }),
  useActiveTenantId: () => m.tenant,
}));
vi.mock("@/hooks/useTamanhosDaLoja", () => ({ useTamanhosDaLoja: () => m.tamanhos }));
vi.mock("@/hooks/useStoreTimezone", () => ({ useStoreTimezone: () => m.fuso }));

import { useSheetCqMedidas, CHAVE_SHEET_CQ_MEDIDAS } from "@/hooks/useSheetCqMedidas";
import { CqMedidasBloco } from "@/components/planejamento/planejamento-detail/CqMedidasBloco";

let raiz: HTMLDivElement;
let root: Root;
let qc: QueryClient;

function montar(el: React.ReactElement) {
  // O hook pede `retry: 1` (1 nova tentativa antes do aviso, como as outras leituras de carga); o teste só zera o ATRASO entre as duas.
  qc = new QueryClient({ defaultOptions: { queries: { retryDelay: 0, gcTime: Infinity } } });
  act(() => { root.render(createElement(QueryClientProvider, { client: qc }, el)); });
}
async function assentar() { await act(async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0)); }); }

beforeEach(() => {
  m.resposta = { data: [], error: null };
  m.respostaFn = null;
  m.chamadas.length = 0;
  m.tamanhos = { tamanhos: ["34|PPP", "36|PP", "38|P", "40|M", "42|G", "44|GG"], carregando: false, erro: false, tentando: false, tentarDeNovo: () => {} };
  m.fuso = "America/Sao_Paulo";
  m.tenant = "loja-1";
  raiz = document.createElement("div");
  document.body.appendChild(raiz);
  root = createRoot(raiz);
});
afterEach(() => {
  act(() => root.unmount());
  raiz.remove();
});

const registro = (over: Record<string, unknown> = {}) => ({
  status: "pendente",
  linhas: [
    L("ombro_a_ombro", "OMBRO A OMBRO", [{ tam: "38|P", cm: 40 }, { tam: "40|M", cm: 42 }]),
    L("busto", "BUSTO", [{ tam: "38|P", cm: 92.5 }, { tam: "40|M", cm: 96 }]),
    L("cintura", "CINTURA"),
    L("quadril", "QUADRIL", [{ tam: "38|P", cm: 98 }]),
  ],
  confirmado_em: null,
  confirmado_por_nome: null,
  ...over,
});
const celulas = (tr: Element) => [...tr.querySelectorAll("th,td")].map((c) => (c.textContent ?? "").trim());
const tabela = () => [...raiz.querySelectorAll("table tr")].map(celulas);

describe("useSheetCqMedidas: a consulta", () => {
  function Sonda({ id }: { id: string | null }) {
    const q = useSheetCqMedidas(id);
    return createElement("pre", { "data-estado": q.isError ? "erro" : q.isPending ? "carregando" : q.data === null ? "nulo" : "registro" }, JSON.stringify(q.data ?? null));
  }
  const estado = () => raiz.querySelector("pre")?.getAttribute("data-estado");

  it("lê a tabela do CQ do PCP pelo modelo (SELECT direto com as 4 colunas, como lista — sem maybeSingle) e a chave é única por modelo", async () => {
    m.resposta = { data: [registro({ status: "confirmado", confirmado_em: "2026-12-30T11:05:00Z", confirmado_por_nome: "Ana" })], error: null };
    montar(createElement(Sonda, { id: "mod-1" }));
    await assentar();
    const c = m.chamadas.find((x) => x.tabela === "producao_cq_pcp");
    expect(c).toBeTruthy();
    expect(c!.select).toBe("status, linhas, confirmado_em, confirmado_por_nome");
    expect(c!.filtros).toEqual([["modelo_id", "mod-1"]]);
    expect(c!.usouMaybeSingle).toBe(false);
    expect(estado()).toBe("registro");
    expect(qc.getQueryData(["sheet-cq-pcp-medidas", "mod-1"])).toBeTruthy();
    expect(CHAVE_SHEET_CQ_MEDIDAS("mod-1")).toEqual(["sheet-cq-pcp-medidas", "mod-1"]);
  });
  it("Review Focus 1: sem permissão o servidor devolve lista vazia SEM erro → o resultado é null (nunca erro)", async () => {
    m.resposta = { data: [], error: null };
    montar(createElement(Sonda, { id: "mod-1" }));
    await assentar();
    expect(estado()).toBe("nulo");
  });
  it("erro de leitura LANÇA (não vira vazio)", async () => {
    m.resposta = { data: null, error: { code: "500", message: "falhou" } };
    montar(createElement(Sonda, { id: "mod-1" }));
    await assentar();
    expect(estado()).toBe("erro");
  });
  it("sem modelo (card novo) não consulta nada", async () => {
    montar(createElement(Sonda, { id: null }));
    await assentar();
    expect(m.chamadas.filter((x) => x.tabela === "producao_cq_pcp")).toHaveLength(0);
  });
});

describe("CqMedidasBloco: o que a pessoa vê", () => {
  const abrir = async (id: string | null = "mod-1", tipo: string | null = "letra") => {
    montar(createElement(CqMedidasBloco, { modeloId: id, tamanhoTipo: tipo }));
    await assentar();
  };

  it("pendente com medidas: título exato, marca 'Pendente', as linhas na ordem gravada e '—' onde falta (Review Focus 5: a linha CINTURA sem medida aparece, no meio)", async () => {
    m.resposta = { data: [registro()], error: null };
    await abrir();
    expect(raiz.textContent).toContain(TITULO_BLOCO_CQ);
    expect(TITULO_BLOCO_CQ).toBe("Medidas do CQ do PCP");
    expect(raiz.textContent).toContain("Pendente");
    expect(raiz.textContent).not.toContain("Confirmado");
    expect(tabela()).toEqual([
      ["Medida (cm)", "P", "M"],
      ["OMBRO A OMBRO", "40", "42"],
      ["BUSTO", "92,5", "96"],
      ["CINTURA", "—", "—"],
      ["QUADRIL", "98", "—"],
    ]);
  });

  it("confirmado: 'Confirmado por Ana em 30/12/2026 08:05' no fuso da loja (a mesma hora do Sheet do CQ do PCP)", async () => {
    m.resposta = { data: [registro({ status: "confirmado", confirmado_em: "2026-12-30T11:05:00.000Z", confirmado_por_nome: "Ana" })], error: null };
    await abrir();
    expect(raiz.textContent).toContain("Confirmado por Ana em 30/12/2026 08:05");
    expect(raiz.textContent).not.toContain("Pendente");
  });

  it("Review Focus 3: registro reaberto (status volta a pendente com confirmado_* antigo) mostra 'Pendente', nunca 'Confirmado por…'", async () => {
    m.resposta = { data: [registro({ status: "pendente", confirmado_em: "2026-12-29T11:05:00.000Z", confirmado_por_nome: "Ana" })], error: null };
    await abrir();
    expect(raiz.textContent).toContain("Pendente");
    expect(raiz.textContent).not.toContain("Confirmado");
    expect(raiz.textContent).not.toContain("Ana");
  });

  it("Review Focus 1: sem permissão (lista vazia, sem erro) = o bloco não existe e nenhuma mensagem de erro aparece", async () => {
    m.resposta = { data: [], error: null };
    await abrir();
    expect(raiz.textContent).toBe("");
    expect(raiz.querySelector("[role=alert]")).toBeNull();
  });

  it("sem registro, ou registro sem nenhuma medida = nada renderizado", async () => {
    m.resposta = { data: [registro({ linhas: [L("busto", "BUSTO"), L("cintura", "CINTURA", [])] })], error: null };
    await abrir();
    expect(raiz.textContent).toBe("");
  });

  it("Review Focus 2: tamanho que a loja tirou da grade ('46|XGG') aparece no FIM, não some", async () => {
    m.resposta = { data: [registro({ linhas: [L("busto", "BUSTO", [{ tam: "46|XGG", cm: 110 }, { tam: "38|P", cm: 92 }, { tam: "42|G", cm: 100 }])] })], error: null };
    await abrir();
    expect(tabela()[0]).toEqual(["Medida (cm)", "P", "G", "XGG"]);
    expect(tabela()[1]).toEqual(["BUSTO", "92", "100", "110"]);
  });

  it("o título da coluna segue o 'Tamanho em' do produto: número mostra '38', não 'P'", async () => {
    m.resposta = { data: [registro()], error: null };
    await abrir("mod-1", "numero");
    expect(tabela()[0]).toEqual(["Medida (cm)", "38", "40"]);
  });

  it("Review Focus 4: acessório (tamanho 'UN') → uma coluna 'UN', sem quebrar", async () => {
    m.resposta = { data: [registro({ linhas: [L("largura", "LARGURA", [{ tam: "UN", cm: 30 }]), L("m-alca", "ALÇA", [{ tam: "UN", cm: 55.5 }], true)] })], error: null };
    await abrir();
    expect(tabela()).toEqual([["Medida (cm)", "UN"], ["LARGURA", "30"], ["ALÇA", "55,5"]]);
  });

  it("é SÓ LEITURA: nenhum campo, nenhum botão de gravar", async () => {
    m.resposta = { data: [registro()], error: null };
    await abrir();
    expect(raiz.querySelectorAll("input,textarea,select,button")).toHaveLength(0);
  });

  it("a tabela rola de lado DENTRO do bloco (overflow-x-auto) e o bloco aceita encolher (min-w-0)", async () => {
    m.resposta = { data: [registro()], error: null };
    await abrir();
    const rolagem = raiz.querySelector("table")!.parentElement!;
    expect(rolagem.className).toContain("overflow-x-auto");
    expect(rolagem.className).toContain("max-w-full");
    expect(rolagem.className).toContain("pointer-events-auto"); // perfil "só Peça Teste": o grupo A do Sheet é `pointer-events-none` e a rolagem de lado tem de continuar viva
    expect((raiz.firstElementChild as HTMLElement).className).toContain("min-w-0");
  });

  it("M2: a área que rola de lado é alcançável pelo teclado e tem nome — tabindex=0, role=region e aria-label (quem navega sem mouse rola a tabela com as setas)", async () => {
    m.resposta = { data: [registro()], error: null };
    await abrir();
    const rolagem = raiz.querySelector("table")!.parentElement!;
    expect(rolagem.getAttribute("tabindex")).toBe("0");
    expect(rolagem.getAttribute("role")).toBe("region");
    const nome = rolagem.getAttribute("aria-label") ?? "";
    expect(nome).toContain(TITULO_BLOCO_CQ);
    expect(nome).not.toBe(TITULO_BLOCO_CQ); // o leitor de tela anuncia o <section> e a rolagem: nomes iguais soariam repetidos
    // foco visível (sem anel o teclado perderia o lugar) e sem estourar o padrão: a área não vira campo de edição
    expect(rolagem.className).toContain("focus-visible:ring");
    expect(raiz.querySelectorAll("input,textarea,select,button")).toHaveLength(0);
  });

  it("erro de carga NÃO vira 'sem bloco': texto exato + 'Tentar de novo' (um span role=button, que vive em fieldset de só leitura) que relê e traz o bloco", async () => {
    m.respostaFn = () => ({ data: null, error: { code: "500", message: "caiu" } });
    await abrir();
    const alerta = raiz.querySelector("[role=alert]");
    expect(alerta?.textContent).toContain("Não consegui carregar as medidas do CQ.");
    expect(TEXTO_ERRO_CARGA_CQ).toBe("Não consegui carregar as medidas do CQ.");
    expect(raiz.querySelector("table")).toBeNull();
    const botao = [...raiz.querySelectorAll("[role=button]")].find((e) => (e.textContent ?? "").includes("Tentar de novo"))!;
    expect(botao).toBeTruthy();
    expect(raiz.querySelectorAll("button")).toHaveLength(0); // nunca <button>: o fieldset de só leitura o travaria
    m.respostaFn = () => ({ data: [registro()], error: null });
    await act(async () => { (botao as HTMLElement).click(); });
    await assentar();
    expect(raiz.querySelector("[role=alert]")).toBeNull();
    expect(raiz.textContent).toContain("Pendente");
    expect(tabela().length).toBeGreaterThan(1);
  });

  it("M1: no 'Tentar de novo' o aviso NÃO some enquanto a releitura demora — fica 'Tentando…' (desabilitado) e o texto de erro continua; depois traz o bloco", async () => {
    m.respostaFn = () => ({ data: null, error: { code: "500", message: "caiu" } });
    await abrir();
    expect(raiz.querySelector("[role=alert]")?.textContent).toContain(TEXTO_ERRO_CARGA_CQ);
    const botao = [...raiz.querySelectorAll("[role=button]")].find((e) => (e.textContent ?? "").includes("Tentar de novo"))! as HTMLElement;
    let liberar!: (r: { data: unknown; error: unknown }) => void;
    m.respostaFn = () => new Promise((ok) => { liberar = ok; }); // a releitura fica no ar
    await act(async () => { botao.click(); });
    await assentar();
    // a releitura está em curso: o aviso continua, agora com "Tentando…"; nunca um espaço em branco
    const alerta = raiz.querySelector("[role=alert]");
    expect(alerta, "o aviso sumiu durante a releitura").not.toBeNull();
    expect(alerta!.textContent).toContain(TEXTO_ERRO_CARGA_CQ);
    expect(alerta!.textContent).toContain("Tentando…");
    expect(alerta!.textContent).not.toContain("Tentar de novo");
    expect(raiz.textContent).not.toBe("");
    expect(raiz.querySelector("table")).toBeNull();
    // chegou o dado: some o aviso, aparece o bloco
    await act(async () => { liberar({ data: [registro()], error: null }); });
    await assentar();
    expect(raiz.querySelector("[role=alert]")).toBeNull();
    expect(raiz.textContent).toContain("Pendente");
    expect(tabela().length).toBeGreaterThan(1);
  });

  it("M1: se a releitura FALHA de novo, o aviso volta com 'Tentar de novo' (sem ficar travado em 'Tentando…')", async () => {
    m.respostaFn = () => ({ data: null, error: { code: "500", message: "caiu" } });
    await abrir();
    const botao = [...raiz.querySelectorAll("[role=button]")].find((e) => (e.textContent ?? "").includes("Tentar de novo"))! as HTMLElement;
    let falhar!: (r: { data: unknown; error: unknown }) => void;
    // só a 1ª leitura fica no ar; a nova tentativa automática do hook (`retry: 1`) já cai direto no erro
    let leituras = 0;
    m.respostaFn = () => (++leituras === 1 ? new Promise((ok) => { falhar = ok; }) : { data: null, error: { code: "500", message: "caiu de novo" } });
    await act(async () => { botao.click(); });
    await assentar();
    expect(raiz.querySelector("[role=alert]")!.textContent).toContain("Tentando…");
    await act(async () => { falhar({ data: null, error: { code: "500", message: "caiu de novo" } }); });
    await assentar();
    expect(raiz.querySelector("[role=alert]")!.textContent).toContain(TEXTO_ERRO_CARGA_CQ);
    expect(raiz.querySelector("[role=alert]")!.textContent).toContain("Tentar de novo");
    expect(raiz.querySelector("table")).toBeNull();
  });

  it("M1: a 1ª carga lenta (nunca falhou) continua sendo 'nada' — o aviso só vale depois de uma falha", async () => {
    m.respostaFn = () => new Promise(() => {}); // nunca responde
    await abrir();
    expect(raiz.textContent).toBe("");
    expect(raiz.querySelector("[role=alert]")).toBeNull();
  });

  it("refetch que falha DEPOIS de uma carga boa mantém o bloco (sem aviso)", async () => {
    m.respostaFn = () => ({ data: [registro()], error: null });
    await abrir();
    expect(raiz.textContent).toContain("Pendente");
    m.respostaFn = () => ({ data: null, error: { code: "500", message: "caiu" } });
    await act(async () => { await qc.invalidateQueries({ queryKey: ["sheet-cq-pcp-medidas", "mod-1"] }); });
    await assentar();
    expect(raiz.textContent).toContain("Pendente");
    expect(raiz.querySelector("[role=alert]")).toBeNull();
  });

  it("carregando = nada (sem salto de layout): a consulta ainda não voltou, ou a grade da loja ainda não chegou", async () => {
    m.resposta = { data: [registro()], error: null };
    m.tamanhos = { ...m.tamanhos, tamanhos: [], carregando: true };
    await abrir();
    expect(raiz.textContent).toBe("");
  });

  it("grade da loja com erro: o bloco aparece mesmo assim (a ordem é a da 1ª aparição)", async () => {
    m.resposta = { data: [registro()], error: null };
    m.tamanhos = { ...m.tamanhos, tamanhos: [], erro: true };
    await abrir();
    expect(tabela()[0]).toEqual(["Medida (cm)", "P", "M"]);
  });

  it("sem modelo (card novo, Dialog) = nada, e nem consulta", async () => {
    await abrir(null);
    expect(raiz.textContent).toBe("");
    expect(m.chamadas.filter((x) => x.tabela === "producao_cq_pcp")).toHaveLength(0);
  });
});

// ───────────────────────────────────────────────────────────── o Manual ─────────────────────────────────────────────────────────────
describe("Manual: o verbete do bloco diz ONDE ele aparece", () => {
  const verbete = () => {
    const info = conteudoDaTela("criacao_planejamento").find((s) => s.id === "info");
    const campo = info?.campos?.find((c) => c.campo === "medidas_cq_pcp");
    expect(campo, "verbete medidas_cq_pcp na seção info").toBeTruthy();
    return { campo: campo!, texto: JSON.stringify(campo!.ajuda) };
  };
  it("M3: diz que o bloco só aparece no Sheet aberto pela página do Planejamento — e não no quadro do Desenvolvimento", () => {
    const { texto } = verbete();
    expect(texto).toContain("só aparece na ficha aberta pela página do Planejamento");
    expect(texto).toContain("não aparece na ficha aberta pelo quadro do Desenvolvimento");
  });
  it("continua dizendo o que já dizia: só leitura, 'Pendente' / 'Confirmado por', some sem acesso ao CQ do PCP", () => {
    const { campo, texto } = verbete();
    expect(campo.quando).toBe("só leitura");
    expect(texto).toContain("Pendente");
    expect(texto).toContain("Confirmado por (nome) em (data)");
    expect(texto).toContain("some para quem não tem acesso ao CQ do PCP");
  });
});

// ───────────────────────────────────────────────────────────── a fiação ─────────────────────────────────────────────────────────────
describe("fiação (fonte)", () => {
  it("InfoGeraisSecao: o slot `cqMedidas` entra DEPOIS e FORA do fieldset do Peso/Comprimento/Largura/Altura, no fim da seção", () => {
    const src = fonte("src/components/planejamento/planejamento-detail/InfoGeraisSecao.tsx");
    const peso = src.indexOf("{MEDIDAS.map(");
    const fechaFieldset = src.indexOf("</fieldset>", peso);
    const slot = src.indexOf("{cqMedidas}");
    expect(peso).toBeGreaterThan(0);
    expect(slot).toBeGreaterThan(fechaFieldset);
    expect(src.indexOf("</Secao>")).toBeGreaterThan(slot);
    expect(src).toMatch(/cqMedidas\?: React\.ReactNode/);
  });
  it("PlanejamentoDetail: monta o bloco só com card salvo (isEdit) e no contexto que o permite", () => {
    const src = fonte("src/components/planejamento/PlanejamentoDetail.tsx");
    expect(src).toMatch(/cqMedidas=\{isEdit && mostraMedidasCq\(contexto\) \? <CqMedidasBloco modeloId=\{modeloId\} tamanhoTipo=\{draft\.tamanho_tipo\} \/> : null\}/);
    expect(src).toContain("mostraMedidasCq");
  });
  it("a chave do Realtime: producao_cq_pcp também refaz o bloco do Sheet (e só ele, entre as tabelas que não lêem o CQ do PCP)", async () => {
    const { matchesTable, BUSINESS_KEY_TOKENS } = await import("@/lib/realtime-invalidation-map");
    expect(BUSINESS_KEY_TOKENS.producao_cq_pcp).toContain("sheet-cq-pcp-medidas");
    expect(matchesTable("producao_cq_pcp", ["sheet-cq-pcp-medidas", "mod-1"])).toBe(true);
    expect(matchesTable("colecoes", ["sheet-cq-pcp-medidas", "mod-1"])).toBe(false);
  });
  it("a queryKey só é escrita num lugar (o hook); o bloco e a tela a usam por ele", () => {
    const hook = fonte("src/hooks/useSheetCqMedidas.ts");
    expect(hook.match(/"sheet-cq-pcp-medidas"/g)).toHaveLength(1);
    expect(fonte("src/components/planejamento/planejamento-detail/CqMedidasBloco.tsx")).not.toContain("sheet-cq-pcp-medidas");
  });
});
