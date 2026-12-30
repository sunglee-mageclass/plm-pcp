// @vitest-environment happy-dom
// Exportar dados — Task 4 do Configurar guiado: ERRO EXPLICADO (`exportar_campo_invalido: <chave>` vira texto PT com o RÓTULO da coluna + botão
// "Desmarcar essa coluna" na prévia) e o ARQUIVO BAIXADO na tela (toast só com arquivo gerado, prévia = colunas da aba aberta, por padrão a do primeiro nível marcado).
// O `baixarExport` aqui é o REAL (só o `XLSX.writeFile` é capturado): o toast depende do boolean de verdade. O conteúdo do arquivo (colunas por
// aba, grade, Lançamento) é de tests/unit/export-arquivo.test.ts. Sem JSX (arquivo .ts: o vitest só coleta `tests/**/*.test.ts`).
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const rpc = vi.fn();
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }));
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
vi.mock("sonner", () => ({ toast }));
// `baixarExport` grava com o fork `xlsx-js-style` (CJS: o namespace só tem `default` = module.exports, então o mock lê `.default`); o `xlsx` oficial
// fica real (é ele que LÊ o arquivo de volta nos testes).
vi.mock("xlsx-js-style", async (orig) => {
  const m = (await orig()) as { default?: Record<string, unknown> };
  const real = m.default ?? (m as Record<string, unknown>);
  return { default: { ...real, writeFile } };
});

import { ExportarDados } from "@/components/exportar/ExportarDados";
import { chaveExportarCampoInvalido, ehExportarCampoInvalido, mensagemErro } from "@/lib/erro-mensagem";
import { CAMPOS_EXPORT } from "@/lib/integracao/campos-export";

// `baixarExport` carrega o fork de planilha com `import()` no clique de Baixar: na 1ª vez isso é trabalho de verdade (a lib minificada), mais longo do que as
// poucas voltas do `folgar` depois do clique. Aquece o módulo (mockado) antes dos testes para o clique resolver em microtarefas, como o resto da tela.
beforeAll(async () => { await import("xlsx-js-style"); }, 30_000);

const montados: { unmount: () => void; el: HTMLElement }[] = [];
async function folgar(n = 4) {
  for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
async function montar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  montados.push({ unmount: () => root.unmount(), el: container });
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client: qc }, createElement(ExportarDados)));
  });
  await folgar(6);
  return container;
}
const botaoPorTexto = (raiz: ParentNode, re: RegExp) =>
  Array.from(raiz.querySelectorAll("button")).find((b) => re.test(b.textContent ?? "")) as HTMLButtonElement | undefined;
async function clicar(el: HTMLElement | null | undefined) {
  expect(el).toBeTruthy();
  await act(async () => { el!.click(); });
  await folgar(3);
}
async function abrirConfig(c: HTMLElement): Promise<HTMLElement> {
  await clicar(botaoPorTexto(c, /configurar/i));
  return document.body;
}
const caixaNivel = (d: ParentNode, valor: string) => d.querySelector(`#exportar-nivel-${valor}`) as HTMLButtonElement | null;
/** Cabeçalhos (rótulos) da tabela da prévia, na ordem em que aparecem. */
const cabecalhosDaPrevia = (c: ParentNode) => Array.from(c.querySelectorAll("thead th span[title]")).map((s) => s.getAttribute("title"));

const PREFIXO = "wish360:uipref:export:anon:";
const lerPref = (tela: string, chave: string): string[] | null => {
  const raw = localStorage.getItem(`${PREFIXO}${tela}:${chave}`);
  return raw === null ? null : JSON.parse(raw);
};
const semear = (tela: string, chave: string, valor: string[]) => localStorage.setItem(`${PREFIXO}${tela}:${chave}`, JSON.stringify(valor));
const semearProduto = (colunas: string[], niveis: string[]) => {
  semear("integracao", "colecao", ["Verão"]);
  semear("integracao", "colunas", colunas);
  semear("integracao", "niveis", niveis);
};

/** Catálogo do BANCO de produção (sem as migrations do conjunto): o do front SEM `preco_conjunto`. `semChaves` = chaves a mais que ele não conhece. */
const CHAVES_DO_BANCO = new Set(CAMPOS_EXPORT.filter((c) => c.key !== "preco_conjunto").map((c) => c.key));
let semChaves = new Set<string>();
let respostaNiveis: "completa" | "vazia" = "completa";
/** O servidor de mentira: recusa, como o real, o pedido INTEIRO que tenha uma chave fora do catálogo dele. */
function bancoFake() {
  rpc.mockImplementation(async (nome: string, args: Record<string, unknown>) => {
    if (nome === "opcoes_colecao_modelos") return { data: { colecoes: ["Verão"], subcolecoes: [] }, error: null };
    if (nome === "exportar_subcolecoes") return { data: [], error: null };
    if (nome === "exportar_produtos") {
      const campos = args._campos as string[];
      const ruim = campos.find((k) => !CHAVES_DO_BANCO.has(k) || semChaves.has(k));
      if (ruim) return { data: null, error: { code: "P0001", message: `exportar_campo_invalido: ${ruim}` } };
      // os 2 mestres de grade expandem em colunas dinâmicas (como o `_core`); o resto volta como foi pedido
      const colunas = campos.filter((k) => k !== "grade_qtd_planejada" && k !== "grade_qtd_real");
      if (campos.includes("grade_qtd_planejada")) colunas.push("gplan__40|M");
      const linha = { nome: "Vestido A", cor_base: "Azul", servico_nome: "Corte", lancamento: "3", "gplan__40|M": 5 };
      const niveis = respostaNiveis === "vazia" ? {} : { "1": [linha], "2": [linha] };
      return { data: { colunas, total: 1, niveis }, error: null };
    }
    return { data: null, error: null };
  });
}
const chamadasProduto = () => rpc.mock.calls.filter((a) => a[0] === "exportar_produtos");
const camposDaUltima = () => (chamadasProduto().pop()?.[1] as { _campos: string[] } | undefined)?._campos;

afterEach(() => {
  for (const m of montados.splice(0)) { act(() => m.unmount()); m.el.remove(); }
});
beforeEach(() => {
  rpc.mockReset();
  toast.success.mockReset(); toast.error.mockReset(); toast.warning.mockReset();
  writeFile.mockReset();
  localStorage.clear();
  // Aqui o Baixar é o de sempre (CSV com 1 nível): o "Destacar em vermelho" (ligado por padrão, arquivo .xlsx) tem o teste próprio `exportar-destacar-vermelho`.
  localStorage.setItem(`${PREFIXO}integracao:destacar`, JSON.stringify(["off"]));
  semChaves = new Set();
  respostaNiveis = "completa";
  vi.spyOn(console, "error").mockImplementation(() => {}); // mensagemErro loga o erro cru em DEV
  bancoFake();
});

const TEXTO_SEM_CHAVE = "Uma coluna marcada não está disponível agora. Desmarque-a em Configurar e tente de novo.";
const TEXTO = (rotulo: string) => `A coluna “${rotulo}” não está disponível agora. Desmarque-a em Configurar e tente de novo.`;
const erroCampo = (chave: string) => ({ code: "P0001", message: `exportar_campo_invalido: ${chave}` });

describe("mensagemErro — `exportar_campo_invalido: <chave>` vira texto PT com o rótulo do catálogo", () => {
  it.each([
    ["produto", "lancamento", "Lançamento"],
    ["produto", "preco_conjunto", "Preço do conjunto"], // coluna oculta pelo recurso: o rótulo continua achável
    ["tecido", "rendimento", "Rendimento"],
    ["aviamento", "material", "Material"],
    ["insumo", "tipo_insumo", "Tipo de insumo"],
  ])("%s: %s → “%s”", (_tipo, chave, rotulo) => {
    expect(mensagemErro(erroCampo(chave), "fallback")).toBe(TEXTO(rotulo));
  });

  it("chave que existe em mais de um catálogo usa o rótulo do 1º (produto, tecido, aviamento, insumo) — determinístico", () => {
    expect(mensagemErro(erroCampo("largura"), "fallback")).toBe(TEXTO("Largura")); // produto "Largura"; o tecido "Largura estimada" fica atrás
  });

  it("chave desconhecida = o mesmo texto com a própria chave", () => {
    expect(mensagemErro(erroCampo("coluna_que_nao_existe"), "fallback")).toBe(TEXTO("coluna_que_nao_existe"));
  });

  it("a string 'null' do RAISE (`coalesce(v_ruim,'null')`: o servidor não soube dizer qual) vale como SEM chave: texto genérico, nunca “null”", () => {
    const txt = mensagemErro(erroCampo("null"), "fallback");
    expect(txt).toBe(TEXTO_SEM_CHAVE);
    expect(txt).not.toContain("null");
  });

  it("sem chave nenhuma na mensagem: texto sem a chave, nunca o cru", () => {
    const txt = mensagemErro({ code: "P0001", message: "exportar_campo_invalido:" }, "fallback");
    expect(txt).toBe(TEXTO_SEM_CHAVE);
    expect(chaveExportarCampoInvalido({ code: "P0001", message: "exportar_campo_invalido:" })).toBeNull(); // sem chave, não há o que desmarcar
  });

  it("o texto não é o cru do servidor e não tem o prefixo técnico", () => {
    expect(mensagemErro(erroCampo("lancamento"))).not.toContain("exportar_campo_invalido");
  });

  it("só vale para o P0001 do servidor (outro código com o mesmo texto não é traduzido por aqui)", () => {
    expect(mensagemErro({ code: "42501", message: "exportar_campo_invalido: lancamento" }, "fallback")).not.toBe(TEXTO("Lançamento"));
  });

  it("chaveExportarCampoInvalido: devolve a chave; null para qualquer outro erro", () => {
    expect(chaveExportarCampoInvalido(erroCampo("lancamento"))).toBe("lancamento");
    expect(chaveExportarCampoInvalido(erroCampo("null"))).toBeNull(); // 'null' = o servidor não disse qual: não há chave para desmarcar
    expect(ehExportarCampoInvalido(erroCampo("null"))).toBe(true); // …mas o erro é desse tipo (o retry olha o prefixo)
    expect(ehExportarCampoInvalido({ code: "P0001", message: "exportar_campo_invalido:" })).toBe(true);
    expect(ehExportarCampoInvalido({ code: "P0001", message: "exportar_filtro_invalido" })).toBe(false);
    expect(ehExportarCampoInvalido({ code: "42501", message: "exportar_campo_invalido: x" })).toBe(false);
    expect(chaveExportarCampoInvalido({ code: "P0001", message: "exportar_filtro_invalido" })).toBeNull();
    expect(chaveExportarCampoInvalido({ code: "P0001", message: "outra coisa" })).toBeNull();
    expect(chaveExportarCampoInvalido(new Error("rede"))).toBeNull();
    expect(chaveExportarCampoInvalido(null)).toBeNull();
  });
});

describe("prévia com coluna que o servidor recusa: texto explicado + botão 'Desmarcar essa coluna'", () => {
  it("mostra o texto com o rótulo na hora (sem esperar tentativa nova), e o botão tira SÓ aquela chave — as demais (inclusive as ocultas) ficam", async () => {
    // site novo + banco velho: o banco ainda não conhece "lancamento". Nível 2: "servico_nome" e "preco_conjunto" estão OCULTAS (e marcadas).
    semChaves = new Set(["lancamento"]);
    semearProduto(["nome", "lancamento", "servico_nome", "preco_conjunto"], ["2"]);
    const c = await montar();
    expect(c.textContent).toContain(TEXTO("Lançamento"));
    expect(c.textContent).not.toContain("exportar_campo_invalido");
    expect(chamadasProduto()).toHaveLength(1); // sem 2ª tentativa: o erro é determinístico
    const botao = botaoPorTexto(c, /desmarcar essa coluna/i);
    expect(botao).toBeTruthy();
    await clicar(botao);
    // só a chave recusada saiu; as ocultas seguem guardadas, na mesma ordem
    expect(lerPref("integracao", "colunas")).toEqual(["nome", "servico_nome", "preco_conjunto"]);
    // a prévia refez a consulta sem a coluna e mostra os dados
    expect(camposDaUltima()).toEqual(["nome"]);
    expect(c.textContent).toContain("Vestido A");
    expect(c.textContent).not.toContain(TEXTO("Lançamento"));
    expect(botaoPorTexto(c, /desmarcar essa coluna/i)).toBeUndefined();
  });

  it("outras prefs não são tocadas pelo botão (níveis, ordem, recorte)", async () => {
    semChaves = new Set(["lancamento"]);
    semearProduto(["nome", "lancamento"], ["1", "2"]);
    semear("integracao", "ordem", ["lancamento", "nome"]);
    const c = await montar();
    await clicar(botaoPorTexto(c, /desmarcar essa coluna/i));
    expect(lerPref("integracao", "colunas")).toEqual(["nome"]);
    expect(lerPref("integracao", "niveis")).toEqual(["1", "2"]);
    expect(lerPref("integracao", "ordem")).toEqual(["lancamento", "nome"]);
    expect(lerPref("integracao", "colecao")).toEqual(["Verão"]);
  });

  it.each([
    ["'null' do RAISE", "null"],
    ["sem chave nenhuma", ""],
  ])("servidor sem dizer a chave (%s): texto genérico sem “null”, SEM o botão, sem 2ª tentativa, e a pessoa pode tentar de novo", async (_nome, chave) => {
    semearProduto(["nome"], ["1"]);
    rpc.mockImplementation(async (nome: string) => {
      if (nome === "opcoes_colecao_modelos") return { data: { colecoes: ["Verão"], subcolecoes: [] }, error: null };
      if (nome === "exportar_subcolecoes") return { data: [], error: null };
      return { data: null, error: erroCampo(chave) };
    });
    const c = await montar();
    expect(c.textContent).toContain(TEXTO_SEM_CHAVE);
    expect(c.textContent).not.toContain("“null”");
    expect(chamadasProduto()).toHaveLength(1); // o retry olha o PREFIXO do erro, não só a chave: erro determinístico não repete
    expect(botaoPorTexto(c, /desmarcar essa coluna/i)).toBeUndefined();
    expect(botaoPorTexto(c, /tentar de novo/i)).toBeTruthy();
    expect(lerPref("integracao", "colunas")).toEqual(["nome"]);
  });

  it("erro de prévia que NÃO é de coluna segue como antes: 1 nova tentativa, depois o aviso + 'Tentar de novo', sem 'Desmarcar essa coluna'", async () => {
    semearProduto(["nome"], ["1"]);
    rpc.mockImplementation(async (nome: string) => {
      if (nome === "opcoes_colecao_modelos") return { data: { colecoes: ["Verão"], subcolecoes: [] }, error: null };
      if (nome === "exportar_subcolecoes") return { data: [], error: null };
      return { data: null, error: { code: "XX000", message: "boom" } };
    });
    const c = await montar();
    // A exceção de `retry` vale SÓ para `exportar_campo_invalido`: este erro ganha a 2ª tentativa (espera de ~1 s do react-query) antes do estado de erro.
    expect(c.textContent).toContain("Carregando a prévia");
    await act(async () => { await new Promise((r) => setTimeout(r, 1300)); });
    await folgar(2);
    expect(chamadasProduto()).toHaveLength(2);
    expect(c.textContent).toContain("Não foi possível carregar a prévia.");
    expect(botaoPorTexto(c, /tentar de novo/i)).toBeTruthy();
    expect(botaoPorTexto(c, /desmarcar essa coluna/i)).toBeUndefined();
  });

  it("Baixar com a coluna recusada: o toast de erro traz o mesmo texto explicado", async () => {
    semearProduto(["nome", "lancamento"], ["1"]);
    const c = await montar(); // a prévia carrega (o banco ainda conhece a coluna)…
    expect(cabecalhosDaPrevia(c)).toEqual(["Nome", "Lançamento"]);
    semChaves = new Set(["lancamento"]); // …e, antes do Baixar, deixa de conhecer
    await clicar(botaoPorTexto(c, /baixar/i));
    expect(toast.error).toHaveBeenCalledWith(TEXTO("Lançamento"));
    expect(writeFile).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("pref antiga com 'Preço do conjunto' + banco SEM a migration do conjunto (Review Focus 1)", () => {
  it("a prévia funciona, o Baixar gera o arquivo, nenhuma chamada manda a chave e a pref segue guardando-a", async () => {
    semearProduto(["nome", "preco_conjunto"], ["1"]);
    const c = await montar();
    expect(c.textContent).toContain("Vestido A");
    expect(c.textContent).not.toContain("não está disponível agora");
    expect(camposDaUltima()).toEqual(["nome"]);
    await clicar(botaoPorTexto(c, /baixar/i));
    expect(writeFile).toHaveBeenCalledTimes(1);
    expect(writeFile.mock.calls[0][1]).toMatch(/^produtos-\d{8}-\d{4}\.csv$/);
    for (const [, args] of chamadasProduto()) expect((args as { _campos: string[] })._campos).not.toContain("preco_conjunto");
    expect(toast.error).not.toHaveBeenCalled();
    expect(lerPref("integracao", "colunas")).toEqual(["nome", "preco_conjunto"]);
  });
});

describe("toast do Baixar: 'Arquivo gerado…' só quando o arquivo foi gerado", () => {
  it("gerou: toast de sucesso com a contagem; nenhum aviso", async () => {
    semearProduto(["nome"], ["1"]);
    const c = await montar();
    await clicar(botaoPorTexto(c, /baixar/i));
    expect(writeFile).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(toast.success.mock.calls[0][0]).toBe("Arquivo gerado com 1 produto.");
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it("não gerou (o servidor não trouxe nenhum dos níveis marcados): toast de AVISO 'Nenhum nível com dados para exportar.', sem o de sucesso", async () => {
    semearProduto(["nome"], ["1"]);
    const c = await montar();
    respostaNiveis = "vazia"; // a resposta do Baixar vem sem os níveis
    await clicar(botaoPorTexto(c, /baixar/i));
    expect(writeFile).not.toHaveBeenCalled();
    expect(toast.warning).toHaveBeenCalledWith("Nenhum nível com dados para exportar.");
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe("prévia = só as colunas do nível que ela mostra (o menor marcado)", () => {
  const COLUNAS = ["nome", "cor_base", "servico_nome", "lancamento", "grade_qtd_planejada"];

  it("SKU + Até cor: a prévia (linhas do SKU) não tem as colunas só de cor, mas tem as de serviço e a de grade (dinâmica)", async () => {
    semearProduto(COLUNAS, ["1", "2"]);
    const c = await montar();
    expect(cabecalhosDaPrevia(c)).toEqual(["Nome", "Serviço", "Lançamento", "M (plan)"]);
    // o servidor, porém, recebe a UNIÃO: o arquivo precisa das colunas dos dois níveis
    expect(camposDaUltima()).toEqual(["nome", "cor_base", "servico_nome", "lancamento", "grade_qtd_planejada"]);
  });

  it("só Até cor: a prévia não tem as de serviço por linha, mas tem as de cor", async () => {
    semearProduto(COLUNAS, ["2"]);
    const c = await montar();
    expect(cabecalhosDaPrevia(c)).toEqual(["Nome", "Cor base", "Lançamento", "M (plan)"]);
  });

  it("trocar o primeiro nível marcado (tirar o SKU) troca as colunas da prévia sem apagar a marcação", async () => {
    semearProduto(COLUNAS, ["1", "2"]);
    const c = await montar();
    const d = await abrirConfig(c);
    await clicar(caixaNivel(d, "1")); // tira o SKU → a prévia passa a mostrar o nível Até cor
    expect(cabecalhosDaPrevia(c)).toEqual(["Nome", "Cor base", "Lançamento", "M (plan)"]);
    expect(lerPref("integracao", "colunas")).toEqual(COLUNAS.slice().sort((a, b) => CAMPOS_EXPORT.findIndex((x) => x.key === a) - CAMPOS_EXPORT.findIndex((x) => x.key === b)));
  });

  it("o arquivo de 2 abas sai com as colunas certas em cada aba (a aba SKU sem Cor base, a Até cor sem Serviço)", async () => {
    semearProduto(["nome", "cor_base", "servico_nome", "lancamento"], ["1", "2"]);
    const c = await montar();
    await clicar(botaoPorTexto(c, /baixar/i));
    expect(writeFile).toHaveBeenCalledTimes(1);
    const [wb, nome] = writeFile.mock.calls[0];
    expect(nome).toMatch(/^produtos-\d{8}-\d{4}\.xlsx$/);
    expect(wb.SheetNames).toEqual(["SKU", "Até cor"]);
    const linha1 = (aba: string) => (Object.keys(wb.Sheets[aba]).filter((k) => /^[A-Z]+1$/.test(k)).map((k) => wb.Sheets[aba][k].v));
    expect(linha1("SKU")).toEqual(["Nome", "Serviço", "Lançamento"]);
    expect(linha1("Até cor")).toEqual(["Nome", "Cor base", "Lançamento"]);
  });
});
