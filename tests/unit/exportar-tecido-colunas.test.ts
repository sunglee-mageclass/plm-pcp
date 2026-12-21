// @vitest-environment happy-dom
// Exportar dados > Tecido: as 12 colunas de OC / estoque / CQ / compras (lado TS; o banco é o _exportar_tecidos_core da
// migration 20261226110000). Aqui: o seletor (grupos, níveis, "Marcar tudo/grupo", contador, etiquetas, legenda) e os VALORES
// que o servidor devolve (0 é valor real, null = vazio, negativo mantém o sinal, data DD/MM/AAAA) na prévia e no arquivo.
// No fim (T7): o tecido POR MÊS na tela — a prévia mostra as linhas de mês E as de total (subtotal por Tipo + Total geral, em cinza claro + negrito, pedido do dono),
// o aviso do Nº do pedido, o Baixar com totais/cor pelo `prepararArquivo` do driver, e os 2 textos do Configurar que o T6 deixou desatualizados.
// Sem JSX (arquivo .ts: o vitest só coleta `tests/**/*.test.ts`). Dados fictícios: nada daqui toca banco.
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as XLSX from "xlsx";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const rpc = vi.fn();
const opcoes = vi.hoisted(() => ({} as Record<string, { id: string; nome: string }[]>));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...a: unknown[]) => rpc(...a),
    from: (tabela: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: { tenant_id: "t1" }, error: null }),
          order: async () => ({ data: opcoes[tabela] ?? [], error: null }),
        }),
      }),
    }),
  },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: null, loading: false, canView: () => true, canEdit: () => true }) }));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

// `XLSX.writeFile` dispararia o download no navegador: captura (workbook, nome) e deixa o resto do xlsx real (o arquivo é lido de volta aqui).
const writeFile = vi.hoisted(() => vi.fn());
// `baixarExport` grava com o fork `xlsx-js-style` (CJS: o namespace só tem `default` = module.exports, então o mock lê `.default`); o `xlsx` oficial
// fica real (é ele que LÊ o arquivo de volta nos testes).
vi.mock("xlsx-js-style", async (orig) => {
  const m = (await orig()) as { default?: Record<string, unknown> };
  const real = m.default ?? (m as Record<string, unknown>);
  return { default: { ...real, writeFile } };
});

import { ExportarDados } from "@/components/exportar/ExportarDados";
import { PreviaTabela } from "@/components/exportar/PreviaTabela";
import { agruparPorGrupo } from "@/components/exportar/agrupar-campos";
import { camposVisiveis } from "@/lib/exportar/visibilidade";
import { baixarExport, montarMatriz } from "@/lib/integracao/export";
import { CAMPOS_TECIDO, keysValidasDoTipo, rotulosDoTipo } from "@/lib/exportar/campos-por-tipo";
import { NIVEIS_TECIDO, NOME_ABA_TECIDO } from "@/components/exportar/drivers/tecido";
import { COR_LINHA_TOTAL } from "@/lib/integracao/export-estilo";

const N12 = ["1", "2"];
const NOVAS = [
  "oc_pedido_m", "oc_recebido_m", "oc_a_receber_m",
  "est_fisico_m", "est_previsto_m", "est_reservado_m",
  "cq_ok_m", "cq_pendente_m", "cq_alerta_m",
  "oc_qtd", "oc_cancelado_m", "oc_ultima_entrega",
];
const VARIANTE = ["cor_base", "cor_apelido", "tonalidade", "codigo_variante"];
// `oc_pedido_m` segue no catálogo (o servidor a aceita) mas é OCULTA na tela (20261231110000, decisão do dono 10/dez): das 12 só 11 aparecem
const NOVAS_VISIVEIS = NOVAS.filter((k) => k !== "oc_pedido_m");
// A 13ª coluna de OC/compras (20261231111000, opção A do dono 14/dez): Nº do pedido, no FIM do catálogo, grupo "Compras"; visível nos 2 níveis, sem `niveis`.
// Total do catálogo = 30 (as 29 de antes + ela); visíveis = 29 (menos a oculta `oc_pedido_m`).
const PEDIDO = "oc_numero_pedido";
// As 5 colunas da Entrada da OC (20261231260000, frente "Entrada da OC Tecido"): no FIM do catálogo, grupo "Compras", visíveis nos 2 níveis, sem `niveis`.
// Total do catálogo = 35 (as 30 + elas); visíveis = 34 (menos a oculta `oc_pedido_m`).
const ENTRADA = ["oc_entrada", "oc_entrada_colecao", "oc_entrada_subcolecao", "oc_entrada_mes", "oc_entrada_ano"];
const keys = (cs: readonly { key: string }[]) => cs.map((c) => c.key);
/** O catálogo do tecido como a tela o oferece (sem as `oculto`). */
const visiveisTecido = () => CAMPOS_TECIDO.filter((c) => !c.oculto);

// ---------------------------------------------------------------------------------------------------------------------
// Catálogo: as 12 valem nos DOIS níveis (nível 1 = total do artigo; nível 2 = por variante, e a linha-pai também é o total do artigo).
// ---------------------------------------------------------------------------------------------------------------------
describe("catálogo do tecido: as 12 colunas novas valem nos 2 níveis", () => {
  it("nível 1 SÓ: as 11 visíveis aparecem (nenhuma é soVariante nem tem `niveis`; Pedido é oculta), as 3 de variante somem", () => {
    const v = keys(camposVisiveis(CAMPOS_TECIDO, ["1"], N12));
    for (const k of NOVAS_VISIVEIS) expect(v, k).toContain(k);
    expect(v, "oc_pedido_m: oculta, nunca visível").not.toContain("oc_pedido_m");
    for (const k of VARIANTE) expect(v, k).not.toContain(k);
    expect(v).toContain(PEDIDO);
    for (const k of ENTRADA) expect(v, k).toContain(k);
    expect(v).toHaveLength(14 + 11 + 1 + 5); // 17 de cadastro (com `tipo`) − 3 de variante + as 11 visíveis + o Nº do pedido + as 5 da Entrada
    const ESTOQUE = new Set(["est_fisico_m", "est_previsto_m", "est_reservado_m"]);
    for (const k of [...NOVAS, ...ENTRADA]) {
      const c = CAMPOS_TECIDO.find((x) => x.key === k)!;
      expect(c.soVariante, k).toBe(false);
      if (ESTOQUE.has(k)) expect(c.niveis, k).toEqual(["1", "2"]);
      else expect(c.niveis, k).toBeUndefined();
    }
  });

  it("nível 2 / os dois níveis / nenhum marcado: todas as 35 visíveis (as 36 do catálogo menos a oculta oc_pedido_m)", () => {
    expect(CAMPOS_TECIDO).toHaveLength(36);
    for (const sel of [["2"], ["1", "2"], []]) expect(camposVisiveis(CAMPOS_TECIDO, sel, N12)).toHaveLength(35);
  });

  it("a legenda de variante do driver continua só dependendo das `soVariante`: as 12 não a ligam sozinhas", () => {
    const soNovas = CAMPOS_TECIDO.filter((c) => NOVAS.includes(c.key));
    expect(soNovas.some((c) => c.soVariante)).toBe(false);
    // nível 1: nenhuma soVariante visível => sem legenda; nível 2: as 3 voltam => legenda
    expect(camposVisiveis(CAMPOS_TECIDO, ["1"], N12).some((c) => c.soVariante)).toBe(false);
    expect(camposVisiveis(CAMPOS_TECIDO, ["2"], N12).some((c) => c.soVariante)).toBe(true);
  });

  it("agrupamento do seletor: Cadastro (as 16 de antes) + OC / Estoque / CQ / Compras, cada campo em 1 grupo só, nenhum se perde", () => {
    const nivel2 = agruparPorGrupo(camposVisiveis(CAMPOS_TECIDO, ["1", "2"], N12));
    expect(nivel2.map((g) => g.grupo)).toEqual(["Cadastro", "OC", "Estoque", "CQ", "Compras"]);
    // Cadastro = as 16 de antes + `tipo` + `tonalidade`; OC = Recebido e A receber (o Pedido saiu da tela)
    expect(nivel2.map((g) => g.campos.length)).toEqual([18, 2, 3, 3, 9]); // Compras = Nº de OCs, Cancelado, Última entrega + Nº do pedido + as 5 da Entrada
    expect(keys(nivel2[4].campos)).toEqual(["oc_qtd", "oc_cancelado_m", "oc_ultima_entrega", PEDIDO, ...ENTRADA]);
    expect(nivel2.flatMap((g) => keys(g.campos))).toEqual(keys(visiveisTecido()));
    expect(keys(nivel2[1].campos)).toEqual(["oc_recebido_m", "oc_a_receber_m"]);
    // nível 1: o grupo Cadastro perde só as 3 de variante; os 4 grupos novos ficam inteiros
    const nivel1 = agruparPorGrupo(camposVisiveis(CAMPOS_TECIDO, ["1"], N12));
    expect(nivel1.map((g) => g.campos.length)).toEqual([14, 2, 3, 3, 9]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Tela: seletor de colunas do Exportar dados > Tecido
// ---------------------------------------------------------------------------------------------------------------------
const montados: { unmount: () => void; el: HTMLElement }[] = [];
async function montar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  montados.push({ unmount: () => root.unmount(), el: container });
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client: qc }, createElement(ExportarDados, {})));
  });
  for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return container;
}
async function folgar(n = 4) {
  for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
const botaoPorTexto = (raiz: ParentNode, re: RegExp) =>
  Array.from(raiz.querySelectorAll("button")).find((b) => re.test(b.textContent ?? "")) as HTMLButtonElement | undefined;
async function abrirConfig(c: HTMLElement): Promise<HTMLElement> {
  await act(async () => { botaoPorTexto(c, /configurar/i)!.click(); });
  await folgar(2);
  return document.body;
}
const caixaColuna = (d: ParentNode, key: string) => d.querySelector(`button[role="checkbox"]#exportar-col-${key}`) as HTMLButtonElement | null;
const caixaNivel = (d: ParentNode, valor: string) => d.querySelector(`#exportar-nivel-${valor}`) as HTMLButtonElement | null;
async function clicar(el: HTMLElement | null | undefined) {
  expect(el).toBeTruthy();
  await act(async () => { el!.click(); });
  await folgar(3);
}
const PREFIXO = "wish360:uipref:export:anon:";
const lerPref = (tela: string, chave: string): string[] | null => {
  const raw = localStorage.getItem(`${PREFIXO}${tela}:${chave}`);
  return raw === null ? null : JSON.parse(raw);
};
const semear = (tela: string, chave: string, valor: string[]) => localStorage.setItem(`${PREFIXO}${tela}:${chave}`, JSON.stringify(valor));
const semearTecido = (colunas: string[], niveis: string[]) => {
  semear("tipo", "tipo", ["tecido"]);
  semear("tecido", "categoria", ["__todos__"]);
  semear("tecido", "colunas", colunas);
  semear("tecido", "niveis", niveis);
  rpc.mockImplementation(async (nome: string) =>
    nome === "exportar_tecidos"
      ? { data: { colunas: ["nome"], total: 1, niveis: { "1": [{ nome: "x" }], "2": [{ nome: "x" }] } }, error: null }
      : { data: null, error: null });
};
const chamadasTecido = () => rpc.mock.calls.filter((a) => a[0] === "exportar_tecidos");
const ultimaChamadaTecido = () => chamadasTecido().pop()?.[1] as Record<string, unknown> | undefined;
const visiveisNaTela = (d: ParentNode) =>
  Array.from(d.querySelectorAll('button[role="checkbox"][id^="exportar-col-"]')).map((b) => b.id.replace("exportar-col-", ""));
const contador = (d: ParentNode) => d.querySelector('[data-testid="contador-colunas"]')?.textContent;
const subtitulos = (d: ParentNode) => Array.from(d.querySelectorAll("h3")).map((h) => h.textContent);

afterEach(() => {
  for (const m of montados.splice(0)) { act(() => m.unmount()); m.el.remove(); }
});
beforeEach(() => {
  rpc.mockReset();
  writeFile.mockReset();
  for (const k of Object.keys(opcoes)) delete opcoes[k];
  localStorage.clear();
  rpc.mockResolvedValue({ data: null, error: null });
});

describe("seletor de colunas do Tecido com as 12 novas", () => {
  it("nível 1 só: as 11 visíveis aparecem (as 3 de variante e o Pedido não), agrupadas OC / Estoque / CQ / Compras, na ordem do catálogo", async () => {
    semearTecido(["nome"], ["1"]);
    const d = await abrirConfig(await montar());
    expect(visiveisNaTela(d)).toEqual(keys(visiveisTecido().filter((c) => !VARIANTE.includes(c.key))));
    for (const k of NOVAS_VISIVEIS) expect(caixaColuna(d, k), k).toBeTruthy();
    expect(caixaColuna(d, "oc_pedido_m"), "Pedido: oculta").toBeNull();
    expect(caixaColuna(d, "tipo"), "Tipo: nova, visível").toBeTruthy();
    for (const k of VARIANTE) expect(caixaColuna(d, k), k).toBeNull();
    expect(subtitulos(d)).toEqual(["Cadastro", "OC", "Estoque", "CQ", "Compras"]);
    // o rótulo que a pessoa lê é o do catálogo
    for (const c of CAMPOS_TECIDO.filter((x) => NOVAS_VISIVEIS.includes(x.key) || x.key === "tipo")) {
      expect(d.querySelector(`label[for="exportar-col-${c.key}"]`)?.textContent, c.key).toBe(c.rotulo);
    }
  });

  it("etiquetas e legenda coerentes: as 11 visíveis NÃO levam etiqueta 'só variante' (valem nos 2 níveis); a legenda 'vazios no cabeçalho' só com variante visível", async () => {
    semearTecido(["nome"], ["1"]);
    const d = await abrirConfig(await montar());
    for (const k of NOVAS_VISIVEIS) {
      expect(d.querySelector(`[data-testid="etiqueta-${k}"]`), k).toBeNull();
      expect(caixaColuna(d, k)!.hasAttribute("aria-describedby"), k).toBe(false);
    }
    expect(d.textContent).not.toContain("vazios no cabeçalho"); // nível 1: nenhuma coluna de variante visível => sem legenda (como antes)
    await clicar(caixaNivel(d, "2"));
    for (const k of VARIANTE) expect(d.querySelector(`[data-testid="etiqueta-${k}"]`)?.textContent, k).toBe("só variante");
    for (const k of NOVAS_VISIVEIS) expect(d.querySelector(`[data-testid="etiqueta-${k}"]`), k).toBeNull(); // continuam sem etiqueta
    expect(d.textContent).toContain("vazios no cabeçalho"); // com variante visível a legenda volta, igual a antes das 12
  });

  it("a dica do outro nível (nível 1) lista SÓ as 4 de variante: as 12 não são 'só do outro nível'", async () => {
    semearTecido(["nome"], ["1"]);
    const d = await abrirConfig(await montar());
    expect(d.querySelector('[data-testid="dica-outro-nivel"]')?.textContent)
      .toBe("Com o outro nível também aparecem: Cor base, Cor apelido, Tonalidade, Código da variante.");
  });

  it("'Marcar tudo' no nível 1 marca as 31 visíveis (inclui as 11 de OC/estoque/CQ/compras, o Tipo, o Nº do pedido e as 5 da Entrada; não o Pedido) e é isso que vai ao servidor; contador acompanha", async () => {
    semearTecido(["nome"], ["1"]);
    const d = await abrirConfig(await montar());
    expect(contador(d)).toBe("1 de 31 colunas marcadas");
    await clicar(botaoPorTexto(d, /^marcar tudo$/i));
    expect(contador(d)).toBe("31 de 31 colunas marcadas");
    const pref = lerPref("tecido", "colunas")!;
    for (const k of NOVAS_VISIVEIS) expect(pref, k).toContain(k);
    expect(pref, "Pedido: oculta, 'Marcar tudo' não a marca").not.toContain("oc_pedido_m");
    for (const k of VARIANTE) expect(pref, k).not.toContain(k);
    expect(ultimaChamadaTecido()?._campos).toEqual(keys(visiveisTecido().filter((c) => !VARIANTE.includes(c.key))));
    expect(ultimaChamadaTecido()?._niveis).toEqual(["1"]);
  });

  it("'Marcar tudo' com os 2 níveis: as 35 visíveis (36 − a oculta); 'Desmarcar tudo' zera o contador", async () => {
    semearTecido(["nome"], ["1", "2"]);
    const d = await abrirConfig(await montar());
    expect(contador(d)).toBe("1 de 35 colunas marcadas");
    await clicar(botaoPorTexto(d, /^marcar tudo$/i));
    expect(contador(d)).toBe("35 de 35 colunas marcadas");
    expect(ultimaChamadaTecido()?._campos).toEqual(keys(visiveisTecido()));
    await clicar(botaoPorTexto(d, /^desmarcar tudo$/i));
    expect(contador(d)).toBe("0 de 35 colunas marcadas");
  });

  it("'Marcar grupo' no grupo OC marca só as 2 de OC visíveis (Recebido e A receber; o Pedido saiu) e 'Desmarcar grupo' tira só elas", async () => {
    semearTecido(["nome"], ["1"]);
    const d = await abrirConfig(await montar());
    // o botão do grupo fica logo depois do subtítulo "OC"
    const titulo = Array.from(d.querySelectorAll("h3")).find((h) => h.textContent === "OC")!;
    const botaoGrupo = () => titulo.parentElement!.querySelector("button") as HTMLButtonElement;
    expect(botaoGrupo().textContent).toMatch(/marcar grupo/i);
    await clicar(botaoGrupo());
    expect(lerPref("tecido", "colunas")).toEqual(["nome", "oc_recebido_m", "oc_a_receber_m"]);
    expect(ultimaChamadaTecido()?._campos).toEqual(["nome", "oc_recebido_m", "oc_a_receber_m"]);
    expect(botaoGrupo().textContent).toMatch(/desmarcar grupo/i);
    await clicar(botaoGrupo());
    expect(lerPref("tecido", "colunas")).toEqual(["nome"]);
  });

  it("pref antiga só com colunas de cadastro continua válida (nada novo vira marcado sozinho)", async () => {
    semearTecido(["nome", "preco", "cor_base"], ["1"]);
    const d = await abrirConfig(await montar());
    expect(contador(d)).toBe("2 de 31 colunas marcadas"); // cor_base é oculta no nível 1: não conta
    for (const k of NOVAS_VISIVEIS) expect(caixaColuna(d, k)!.getAttribute("aria-checked"), k).toBe("false");
    expect(ultimaChamadaTecido()?._campos).toEqual(["nome", "preco"]);
  });

  it("a marcação de uma das 12 é guardada na pref e vai à RPC na ORDEM do catálogo (não na ordem do clique)", async () => {
    semearTecido(["nome"], ["1"]);
    const d = await abrirConfig(await montar());
    await clicar(caixaColuna(d, "oc_ultima_entrega"));
    await clicar(caixaColuna(d, "est_previsto_m"));
    expect(lerPref("tecido", "colunas")).toEqual(["nome", "est_previsto_m", "oc_ultima_entrega"]);
    expect(ultimaChamadaTecido()?._campos).toEqual(["nome", "est_previsto_m", "oc_ultima_entrega"]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Valores: prévia (PreviaTabela) e arquivo (montarMatriz / baixarExport) com o que o servidor devolve
// ---------------------------------------------------------------------------------------------------------------------
/** Linha fictícia no formato do servidor: metros = número JSON (até 2 casas; 0 é valor REAL; previsto pode ser negativo), oc_qtd inteiro, data DD/MM/AAAA ou null. */
const LINHA_COM_DADOS = {
  nome: "Viscose Teste", codigo_variante: "VT-AZ",
  oc_pedido_m: 1234.5, oc_recebido_m: 1000, oc_a_receber_m: 234.5,
  est_fisico_m: 87.25, est_previsto_m: -113.09, est_reservado_m: 200.34,
  cq_ok_m: 60, cq_pendente_m: 0, cq_alerta_m: 27.25,
  oc_qtd: 3, oc_cancelado_m: 0, oc_ultima_entrega: "20/05/2026",
};
const LINHA_SEM_NADA = {
  nome: "Linho Sem Movimento", codigo_variante: null,
  oc_pedido_m: 0, oc_recebido_m: 0, oc_a_receber_m: 0,
  est_fisico_m: 0, est_previsto_m: 0, est_reservado_m: 0,
  cq_ok_m: 0, cq_pendente_m: 0, cq_alerta_m: 0,
  oc_qtd: 0, oc_cancelado_m: 0, oc_ultima_entrega: null,
};
const COLUNAS = ["nome", "codigo_variante", ...NOVAS];

describe("valores na PRÉVIA (PreviaTabela)", () => {
  async function previa() {
    const el = document.createElement("div");
    document.body.appendChild(el);
    const root = createRoot(el);
    montados.push({ unmount: () => root.unmount(), el });
    await act(async () => {
      root.render(createElement(PreviaTabela, {
        colunas: COLUNAS,
        linhas: [LINHA_COM_DADOS, LINHA_SEM_NADA],
        rotulos: rotulosDoTipo("tecido"),
        setOrdem: vi.fn(), largura: [], setLargura: vi.fn(), congeladas: [], setCongeladas: vi.fn(),
      }));
    });
    return el;
  }
  const celulas = (el: HTMLElement, i: number) => Array.from(el.querySelectorAll("tbody tr")[i].querySelectorAll("td")).map((c) => c.textContent);

  it("cabeçalho = rótulos do catálogo, na ordem", async () => {
    const el = await previa();
    expect(Array.from(el.querySelectorAll("thead th")).map((t) => t.textContent?.trim())).toEqual(
      ["Nome", "Código da variante", ...CAMPOS_TECIDO.filter((c) => NOVAS.includes(c.key)).map((c) => c.rotulo)],
    );
  });

  it("0 aparece como 0 (nunca vazio), null vira vazio, negativo mantém o sinal, data fica DD/MM/AAAA, metros sem formatação nova (texto cru, como preço/rendimento)", async () => {
    const el = await previa();
    expect(celulas(el, 0)).toEqual([
      "Viscose Teste", "VT-AZ",
      "1234.5", "1000", "234.5", "87.25", "-113.09", "200.34", "60", "0", "27.25", "3", "0", "20/05/2026",
    ]);
    expect(celulas(el, 1)).toEqual([
      "Linho Sem Movimento", "",
      "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "", // zeros são valor REAL; só a última entrega (null) fica vazia
    ]);
  });
});

describe("valores no ARQUIVO (montarMatriz / baixarExport)", () => {
  const ROT = rotulosDoTipo("tecido");

  it("montarMatriz: metros/nº de OCs saem como NÚMERO (0 é 0, negativo mantém o sinal sem apóstrofo), null sai vazio, data (texto) intacta", () => {
    const m = montarMatriz([LINHA_COM_DADOS, LINHA_SEM_NADA], COLUNAS, ROT);
    expect(m[0]).toEqual(["Nome", "Código da variante", ...CAMPOS_TECIDO.filter((c) => NOVAS.includes(c.key)).map((c) => c.rotulo)]);
    expect(m[1]).toEqual([
      "Viscose Teste", "VT-AZ",
      1234.5, 1000, 234.5, 87.25, -113.09, 200.34, 60, 0, 27.25, 3, 0, "20/05/2026",
    ]);
    expect(m[2]).toEqual(["Linho Sem Movimento", "", 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ""]);
  });

  it("o sinal de menos de um NÚMERO não é fórmula: não ganha apóstrofo; texto livre que começa com '-' continua escapado", () => {
    const m = montarMatriz([{ nome: "-2", est_previsto_m: -2 }], ["nome", "est_previsto_m"], ROT);
    expect(m[1]).toEqual(["'-2", -2]); // texto "-2" escapado (fórmula em potencial); número -2 não (e vai como número)
  });

  it("baixarExport (tecido, 2 níveis): aba por nível com os valores acima; as 12 passam pelo filtro de chaves do catálogo", async () => {
    let escrito: { wb: XLSX.WorkBook; nome: string } | null = null;
    writeFile.mockImplementation((wb: XLSX.WorkBook, nome: string) => { escrito = { wb, nome }; });
    const dados = {
      colunas: COLUNAS,
      niveis: { "1": [LINHA_COM_DADOS], "2": [LINHA_COM_DADOS, LINHA_SEM_NADA] },
    };
    await baixarExport(dados, ["1", "2"], "export-tecido-todas", {
      rotulos: ROT, nomeAba: NOME_ABA_TECIDO, keysValidas: keysValidasDoTipo("tecido"),
    });
    expect(escrito!.nome).toBe("export-tecido-todas.xlsx");
    expect(escrito!.wb.SheetNames).toEqual(["Cabeçalho", "Até variante"]);
    const aba = (nome: string) => XLSX.utils.sheet_to_json(escrito!.wb.Sheets[nome], { header: 1, raw: false }) as string[][];
    const cab = ["Nome", "Código da variante", ...CAMPOS_TECIDO.filter((c) => NOVAS.includes(c.key)).map((c) => c.rotulo)];
    expect(aba("Cabeçalho")[0]).toEqual(cab);
    expect(aba("Cabeçalho")[1]).toEqual(montarMatriz([LINHA_COM_DADOS], COLUNAS, ROT)[1].map(String)); // `aba` lê formatado (raw:false) = texto da célula
    expect(aba("Até variante")[0]).toEqual(cab);
    expect(aba("Até variante")[1][6]).toBe("-113.09"); // est_previsto_m (negativo) sem apóstrofo
    const tipoDe = (nomeAba: string, c: number, r: number) => (escrito!.wb.Sheets[nomeAba][XLSX.utils.encode_cell({ c, r })] as XLSX.CellObject).t;
    expect(tipoDe("Até variante", 6, 1)).toBe("n"); // …e é CÉLULA NUMÉRICA (o SOMA do Excel a enxerga)
    expect([2, 3, 4, 5, 7, 8, 9, 10, 11, 12].map((c) => tipoDe("Até variante", c, 1))).toEqual(Array(10).fill("n")); // metros e nº de OCs: todos números
    expect(tipoDe("Até variante", 13, 1)).toBe("s"); // a última entrega (DD/MM/AAAA) é texto
    // linha sem movimento: 0 continua '0'; a última entrega (null) e o código (null) ficam vazios. (sheet_to_json devolve células vazias como ausentes no fim.)
    const sem = aba("Até variante")[2];
    expect(sem[0]).toBe("Linho Sem Movimento");
    expect(sem.slice(2, 13)).toEqual(Array(11).fill("0"));
    expect(sem[13] ?? "").toBe("");
  });

  it("baixarExport (tecido, 1 nível = CSV) leva as 12 colunas; os níveis do driver são 1, 2 e 3", async () => {
    let escrito: { nome: string } | null = null;
    writeFile.mockImplementation((_wb: XLSX.WorkBook, nome: string) => { escrito = { nome }; });
    await baixarExport({ colunas: COLUNAS, niveis: { "1": [LINHA_COM_DADOS] } }, ["1"], "export-tecido-malha", {
      rotulos: ROT, nomeAba: NOME_ABA_TECIDO, keysValidas: keysValidasDoTipo("tecido"),
    });
    expect(escrito!.nome).toBe("export-tecido-malha.csv");
    expect(NIVEIS_TECIDO.map((n) => n.valor)).toEqual(["1", "2", "3"]);
  });
});


// ---------------------------------------------------------------------------------------------------------------------
// Tecido POR MÊS na tela (T7): prévia com as linhas de mês + aviso; Baixar com totais e cor; avisos do Nº do pedido; textos do Configurar
// ---------------------------------------------------------------------------------------------------------------------
beforeAll(async () => { await import("xlsx-js-style"); }, 30_000); // o 1º `import()` do fork no clique de Baixar é trabalho de verdade

// Os totais APARECEM na prévia (cinza + negrito): o aviso do mês é só a frase de cada montagem (a cor do ARQUIVO só existe no Excel / a prévia mostra o Cabeçalho).
const AVISO_MES_EXCEL = "No arquivo, a cor (azul nas cores com meses, cinza nos totais) e o negrito só existem no Excel: com um nível só o arquivo sai em CSV, sem cor.";
const AVISO_MES_CABECALHO = "A prévia mostra o nível “Cabeçalho”; as linhas de mês estão no nível “Até variante”.";
const AVISO_MES_1_NIVEL = AVISO_MES_EXCEL;
const AVISO_MES_2_NIVEIS = AVISO_MES_CABECALHO;
const AVISO_PEDIDO_NIVEL = "O Nº do pedido aparece só no nível “Até variante”.";
const AVISO_PEDIDO_MEDIDA = "O Nº do pedido só aparece com Recebido e/ou A receber marcados.";
const COLS_MES = ["nome", "tipo", "mes", "ano", "oc_recebido_m", "oc_a_receber_m"];
const lArtigo = (nome: string, tipo: string, rec: number, ar: number) =>
  ({ nome, tipo, mes: null, ano: null, oc_recebido_m: rec, oc_a_receber_m: ar, _linha: "artigo", _tipo: tipo });
const lVariante = (nome: string, tipo: string, rec: number, ar: number) => ({ ...lArtigo(nome, tipo, rec, ar), _linha: "variante" });
const lMes = (tipo: string, m: string, ano: string, rec: number, ar: number) =>
  ({ nome: null, tipo: null, mes: m, ano, oc_recebido_m: rec, oc_a_receber_m: ar, _linha: "mes", _tipo: tipo });
/** Nível 1 = 1 linha por artigo; nível 2 = pai + variante + meses (formato do servidor no modo por mês). */
const N1_MES = [lArtigo("Viscose", "Tecido", 100, 50), lArtigo("Forro X", "Forro", 40, 0)];
const N2_MES = [
  lArtigo("Viscose", "Tecido", 999, 999), lVariante("Viscose", "Tecido", 100, 50),
  lMes("Tecido", "Janeiro", "2026", 0, 100), lMes("Tecido", "Fevereiro", "2026", 100, 0),
  lArtigo("Forro X", "Forro", 888, 888), lVariante("Forro X", "Forro", 40, 0), lMes("Forro", "Abril", "2026", 40, 0),
];
function bancoMes() {
  rpc.mockImplementation(async (nome: string, args: Record<string, unknown>) =>
    nome === "exportar_tecidos"
      ? { data: { colunas: args._campos as string[], total: 2, niveis: { "1": N1_MES, "2": N2_MES } }, error: null }
      : { data: null, error: null });
}
/** Desmonta tudo o que já foi montado (vários `montar()` no mesmo teste não podem enxergar o aviso um do outro). */
const desmontarTudo = () => { for (const m of montados.splice(0)) { act(() => m.unmount()); m.el.remove(); } };
const avisoPrevia = () => document.body.querySelector('[data-testid="aviso-previa"]')?.textContent ?? null;
/** Linhas da tabela da prévia como { rótulo da coluna: texto da célula }. */
function linhasDaPrevia(c: HTMLElement): Record<string, string>[] {
  const cab = Array.from(c.querySelectorAll("thead th")).map((t) => t.textContent?.trim() ?? "");
  return Array.from(c.querySelectorAll("tbody tr")).map((tr) =>
    Object.fromEntries(Array.from(tr.querySelectorAll("td")).map((td, i) => [cab[i], td.textContent ?? ""])));
}
async function baixarEEsperar(c: HTMLElement): Promise<[XLSX.WorkBook, string]> {
  await act(async () => { botaoPorTexto(c, /baixar/i)!.click(); });
  for (let i = 0; i < 40 && writeFile.mock.calls.length === 0; i++) await folgar(1);
  expect(writeFile).toHaveBeenCalledTimes(1);
  return writeFile.mock.calls[0] as [XLSX.WorkBook, string];
}
type CelEstilo = { v?: unknown; s?: { fill?: { fgColor?: { rgb?: string } }; font?: { bold?: boolean } } };
const celulaXlsx = (wb: XLSX.WorkBook, aba: string, endereco: string) => wb.Sheets[aba][endereco] as CelEstilo | undefined;
const algumaCelulaComEstilo = (wb: XLSX.WorkBook, aba: string) =>
  Object.entries(wb.Sheets[aba]).some(([k, v]) => !k.startsWith("!") && (v as CelEstilo)?.s !== undefined);

/** As `<tr>` do corpo da tabela da prévia (na mesma ordem de `linhasDaPrevia`). */
const trsDaPrevia = (c: HTMLElement) => Array.from(c.querySelectorAll("tbody tr")) as HTMLElement[];
const ehDestaque = (tr: HTMLElement) => tr.getAttribute("data-destaque") === "true";
const textoMostrando = (c: HTMLElement) => Array.from(c.querySelectorAll("p")).map((p) => p.textContent ?? "").find((t) => /^Mostrando /.test(t)) ?? "";

describe("tecido por mês: a PRÉVIA mostra as linhas de mês E as de total (cinza claro + negrito), com o aviso", () => {
  it("nível 2 + Mês + Ano + Recebido/A receber: as linhas do servidor (pai, variante, meses) + Total <Tipo> + Total geral, e o aviso só fala da cor do arquivo", async () => {
    semear("tipo", "tipo", ["tecido"]); semear("tecido", "categoria", ["__todos__"]);
    semear("tecido", "colunas", COLS_MES); semear("tecido", "niveis", ["2"]);
    bancoMes();
    const c = await montar();
    const linhas = linhasDaPrevia(c);
    expect(linhas).toHaveLength(N2_MES.length + 3); // 7 do servidor + Total Tecido + Total Forro + Total geral (fonte única: `comTotaisTecido`)
    expect(linhas.map((l) => l.Nome).filter((n) => /^Total/.test(n))).toEqual(["Total Tecido", "Total Forro", "Total geral"]);
    // posições: pai, variante, Janeiro, Fevereiro, Total Tecido, pai Forro, variante Forro, Abril, Total Forro, Total geral
    expect(linhas[4]).toEqual({ Nome: "Total Tecido", Mês: "", Ano: "", Tipo: "", "Recebido (m)": "100", "A receber (m)": "50" });
    expect(linhas[8]).toEqual({ Nome: "Total Forro", Mês: "", Ano: "", Tipo: "", "Recebido (m)": "40", "A receber (m)": "0" });
    expect(linhas[9]).toEqual({ Nome: "Total geral", Mês: "", Ano: "", Tipo: "", "Recebido (m)": "140", "A receber (m)": "50" }); // só as 2 variantes: nunca o pai (999/888) nem os meses
    const jan = linhas.find((l) => l["Mês"] === "Janeiro")!;
    expect(jan).toEqual({ Nome: "", Mês: "Janeiro", Ano: "2026", Tipo: "", "Recebido (m)": "0", "A receber (m)": "100" }); // a linha de mês: só Mês, Ano, Recebido e A receber
    expect(linhas[1]).toMatchObject({ Nome: "Viscose", Tipo: "Tecido", "Recebido (m)": "100", "A receber (m)": "50" }); // a variante
    expect(avisoPrevia()).toBe(AVISO_MES_1_NIVEL);
    expect(avisoPrevia()).not.toMatch(/só no arquivo/); // o aviso antigo ("subtotais só no arquivo baixado") não é mais verdade
    expect(ultimaChamadaTecido()?._niveis).toEqual(["2"]);
  });

  it("as linhas de total levam o TOKEN de tema (fundo cinza claro `bg-accent` + `font-semibold`); pai, variante e meses não; e nenhuma cor solta (`#hex`/`style` de cor) nas linhas", async () => {
    semear("tipo", "tipo", ["tecido"]); semear("tecido", "categoria", ["__todos__"]);
    semear("tecido", "colunas", COLS_MES); semear("tecido", "niveis", ["2"]);
    bancoMes();
    const c = await montar();
    const trs = trsDaPrevia(c);
    expect(trs).toHaveLength(N2_MES.length + 3);
    const totais = trs.filter(ehDestaque);
    expect(totais).toHaveLength(3);
    expect(totais.map((tr) => tr.querySelector("td")?.textContent)).toEqual(["Total Tecido", "Total Forro", "Total geral"]);
    for (const tr of totais) {
      expect(tr.className).toMatch(/\bbg-accent\b/);
      expect(tr.className).toMatch(/\bfont-semibold\b/);
      expect(tr.outerHTML).not.toMatch(/#[0-9a-fA-F]{3,8}\b/); // anti-drift (a): cor só por token de tema
      expect(tr.getAttribute("style") ?? "").not.toMatch(/background|color/);
    }
    for (const tr of trs.filter((t) => !ehDestaque(t))) {
      expect(tr.className).not.toMatch(/bg-accent/);
      expect(tr.className).not.toMatch(/font-semibold/);
    }
  });

  it("a contagem “Mostrando N … de M” segue sendo de TECIDOS (a linha de total é sintética: não é item)", async () => {
    semear("tipo", "tipo", ["tecido"]); semear("tecido", "categoria", ["__todos__"]);
    semear("tecido", "colunas", COLS_MES); semear("tecido", "niveis", ["2"]);
    bancoMes(); // total: 2 tecidos; 10 linhas na tabela (7 do servidor + 3 de total)
    const c = await montar();
    expect(trsDaPrevia(c)).toHaveLength(10);
    expect(textoMostrando(c)).toMatch(/^Mostrando 2 tecidos de 2 · linhas do nível “2\. Até variante”/);
  });

  it("prévia CORTADA (80 tecidos no recorte, a prévia traz 50): o aviso ganha a frase de que os totais dela somam só os 50 primeiros (e que os subtotais por Tipo podem não aparecer)", async () => {
    semear("tipo", "tipo", ["tecido"]); semear("tecido", "categoria", ["__todos__"]);
    semear("tecido", "colunas", COLS_MES); semear("tecido", "niveis", ["2"]);
    rpc.mockImplementation(async (nome: string, args: Record<string, unknown>) =>
      nome === "exportar_tecidos"
        ? { data: { colunas: args._campos as string[], total: 80, niveis: { "2": N2_MES } }, error: null }
        : { data: null, error: null });
    const c = await montar();
    expect(avisoPrevia()).toBe(`Os totais da prévia somam só os 50 primeiros tecidos de 80 — e, com a prévia cortada, os subtotais por Tipo podem não aparecer; o arquivo traz o total e os subtotais de todos. ${AVISO_MES_EXCEL}`);
    expect(textoMostrando(c)).toMatch(/^Mostrando 50 tecidos de 80/);
    expect(trsDaPrevia(c).filter(ehDestaque)).toHaveLength(3); // as linhas de total continuam aparecendo
  });

  it("sem o gatilho NÃO há total nem aviso: sem Recebido/A receber; só o nível 1 (a prévia não tem linhas de mês); sem Mês/Ano", async () => {
    bancoMes();
    for (const [colunas, niveis] of [[["nome", "mes", "ano"], ["2"]], [COLS_MES, ["1"]], [["nome", "oc_recebido_m"], ["2"]], [["nome", "mes", "oc_recebido_m"], ["2"]]] as const) {
      desmontarTudo();
      localStorage.clear();
      semear("tipo", "tipo", ["tecido"]); semear("tecido", "categoria", ["__todos__"]);
      semear("tecido", "colunas", [...colunas]); semear("tecido", "niveis", [...niveis]);
      const c = await montar();
      expect(linhasDaPrevia(c).length, `${colunas}|${niveis}`).toBeGreaterThan(0); // a prévia carregou (a ausência do aviso não é por falta de prévia)
      expect(avisoPrevia(), `${colunas}|${niveis}`).toBeNull();
      expect(trsDaPrevia(c).filter(ehDestaque), `${colunas}|${niveis}`).toHaveLength(0); // nada de linha de total
      expect(linhasDaPrevia(c).some((l) => /^Total/.test(l.Nome ?? "")), `${colunas}|${niveis}`).toBe(false);
    }
  });

  it("com os 2 níveis a prévia mostra o menor (nível 1: 1 linha por tecido) E os totais dele; o aviso é o da prévia no Cabeçalho", async () => {
    semear("tipo", "tipo", ["tecido"]); semear("tecido", "categoria", ["__todos__"]);
    semear("tecido", "colunas", COLS_MES); semear("tecido", "niveis", ["1", "2"]);
    bancoMes();
    const c = await montar();
    const linhas = linhasDaPrevia(c);
    expect(linhas.map((l) => l.Nome)).toEqual(["Viscose", "Total Tecido", "Forro X", "Total Forro", "Total geral"]); // 2 tecidos + 2 subtotais + o geral
    expect(linhas[4]["Recebido (m)"]).toBe("140");
    expect(trsDaPrevia(c).filter(ehDestaque)).toHaveLength(3);
    expect(avisoPrevia()).toBe(AVISO_MES_2_NIVEIS);
  });
});

describe("PreviaTabela: `destaqueLinha` (linha de total) não quebra reordenar nem congelar colunas", () => {
  const LINHAS = [
    { nome: "Viscose", oc_recebido_m: 100, _linha: "variante" },
    { nome: "Total geral", oc_recebido_m: 140, _linha: "total" },
  ];
  const destaque = (l: Record<string, unknown>) => l._linha === "total";
  async function tabela(colunas: string[], congeladas: string[], comDestaque = true) {
    const el = document.createElement("div");
    document.body.appendChild(el);
    const root = createRoot(el);
    montados.push({ unmount: () => root.unmount(), el });
    await act(async () => {
      root.render(createElement(PreviaTabela, {
        colunas, linhas: LINHAS, rotulos: new Map([["nome", "Nome"], ["oc_recebido_m", "Recebido (m)"]]),
        setOrdem: vi.fn(), largura: [], setLargura: vi.fn(), congeladas, setCongeladas: vi.fn(),
        ...(comDestaque ? { destaqueLinha: destaque } : {}),
      }));
    });
    return el;
  }
  const tds = (tr: Element) => Array.from(tr.querySelectorAll("td")) as HTMLElement[];

  it("sem `destaqueLinha` a tabela é a de sempre (nenhuma linha destacada) — tecido fora do modo por mês, aviamento, insumo e produto", async () => {
    const el = await tabela(["nome", "oc_recebido_m"], [], false);
    expect(el.querySelectorAll("tbody tr[data-destaque]")).toHaveLength(0);
    expect(el.querySelector("tbody")!.innerHTML).not.toMatch(/bg-accent/);
  });

  it("a linha destacada pinta a LINHA e, nas colunas CONGELADAS (sticky, que têm fundo próprio), a CÉLULA também — senão o rótulo fica numa faixa branca", async () => {
    const el = await tabela(["nome", "oc_recebido_m"], ["nome"]);
    const [normal, total] = Array.from(el.querySelectorAll("tbody tr"));
    expect(tds(normal)[0].className).toMatch(/sticky/);
    expect(tds(normal)[0].className).toMatch(/\bbg-card\b/);
    expect(tds(normal)[0].className).not.toMatch(/bg-accent/);
    expect(tds(total)[0].className).toMatch(/sticky/);
    expect(tds(total)[0].className).toMatch(/\bbg-accent\b/);
    expect(tds(total)[0].className).not.toMatch(/\bbg-card\b/);
    expect(tds(total)[1].className).not.toMatch(/sticky/); // a coluna solta herda o fundo da linha
    expect(total.className).toMatch(/\bbg-accent\b/);
  });

  it("com as colunas em OUTRA ordem (reordenar) a linha de total segue o cabeçalho: cada número sob a sua coluna e o rótulo sob “Nome”", async () => {
    const el = await tabela(["oc_recebido_m", "nome"], ["oc_recebido_m"]);
    expect(Array.from(el.querySelectorAll("thead th")).map((t) => t.textContent?.trim())).toEqual(["Recebido (m)", "Nome"]);
    const total = el.querySelectorAll("tbody tr")[1];
    expect(tds(total).map((t) => t.textContent)).toEqual(["140", "Total geral"]);
    expect(tds(total)[0].className).toMatch(/\bbg-accent\b/); // a congelada agora é a de Recebido
  });
});

describe("Nº do pedido: o aviso da prévia", () => {
  async function previaComPedido(colunas: string[], niveis: string[]) {
    semear("tipo", "tipo", ["tecido"]); semear("tecido", "categoria", ["__todos__"]);
    semear("tecido", "colunas", colunas); semear("tecido", "niveis", niveis);
    bancoMes();
    const c = await montar();
    expect(linhasDaPrevia(c).length).toBeGreaterThan(0);
    return c;
  }

  it("marcado SEM o nível 2 (só 'Cabeçalho'): avisa que só vale em 'Até variante'", async () => {
    await previaComPedido(["nome", "oc_numero_pedido", "oc_recebido_m"], ["1"]);
    expect(avisoPrevia()).toBe(AVISO_PEDIDO_NIVEL);
  });

  it("marcado com o nível 2 mas SEM Recebido nem A receber: avisa que precisa deles (a coluna sairia vazia)", async () => {
    await previaComPedido(["nome", "oc_numero_pedido"], ["2"]);
    expect(avisoPrevia()).toBe(AVISO_PEDIDO_MEDIDA);
  });

  it("modo por pedido de verdade (nível 2 + Recebido): nenhum aviso; sem a coluna marcada também nenhum", async () => {
    await previaComPedido(["nome", "oc_numero_pedido", "oc_recebido_m"], ["2"]);
    expect(avisoPrevia()).toBeNull();
    desmontarTudo();
    localStorage.clear();
    await previaComPedido(["nome", "oc_recebido_m"], ["1"]);
    expect(avisoPrevia()).toBeNull();
  });

  it("com SÓ “Até variante” a coluna vale e o aviso é só o do mês; com os 2 níveis a prévia mostra o Cabeçalho e o aviso do pedido VOLTA junto com o do mês", async () => {
    await previaComPedido(["nome", "mes", "ano", "oc_numero_pedido", "oc_recebido_m"], ["2"]);
    expect(avisoPrevia()).toBe(AVISO_MES_1_NIVEL);
    desmontarTudo();
    localStorage.clear();
    await previaComPedido(["nome", "mes", "ano", "oc_numero_pedido", "oc_recebido_m"], ["1", "2"]);
    expect(avisoPrevia()).toBe(`${AVISO_MES_2_NIVEIS} ${AVISO_PEDIDO_NIVEL}`);
  });

  it("modo por pedido (sem Mês/Ano) com os 2 níveis: a prévia mostra o nível 1, onde a coluna é sempre vazia — avisa que só vale em “Até variante”", async () => {
    await previaComPedido(["nome", "oc_numero_pedido", "oc_recebido_m"], ["1", "2"]);
    expect(avisoPrevia()).toBe(AVISO_PEDIDO_NIVEL);
  });
});

describe("tecido por mês: o BAIXAR leva totais, cor e negrito pelo `prepararArquivo` do driver", () => {
  const semearMes = (colunas: string[], niveis: string[]) => {
    semear("tipo", "tipo", ["tecido"]); semear("tecido", "categoria", ["__todos__"]);
    semear("tecido", "colunas", colunas); semear("tecido", "niveis", niveis);
    bancoMes();
  };

  it("nível 2 só: sai .csv (1 aba, sem forçar Excel) COM as linhas de mês e as de total (Total Tecido, Total Forro, Total geral)", async () => {
    semearMes(COLS_MES, ["2"]);
    const c = await montar();
    const [wb, nome] = await baixarEEsperar(c);
    expect(nome).toMatch(/^tecidos-\d{8}-\d{4}\.csv$/);
    const linhas = XLSX.utils.sheet_to_json(wb.Sheets["Até variante"], { header: 1, raw: true }) as unknown[][];
    expect(linhas).toHaveLength(1 + N2_MES.length + 3);
    expect(linhas.map((r) => r[0]).filter((x) => typeof x === "string" && x.startsWith("Total"))).toEqual(["Total Tecido", "Total Forro", "Total geral"]);
    // Recebido do Total geral = só as 2 variantes (100 + 40), nunca o pai (999/888) nem os meses
    const geral = linhas[linhas.length - 1];
    expect(geral.map((x) => x ?? "")).toEqual(["Total geral", "", "", "", 140, 50]); // nome, mes, ano, tipo (catálogo: nome, mes, ano, tipo, recebido, a receber)
  });

  it("nível 1 + 2: sai .xlsx; a variante com mês é azul em TODAS as colunas, os totais em cinza claro + negrito, o pai e os meses sem estilo", async () => {
    semearMes(COLS_MES, ["1", "2"]);
    const c = await montar();
    const [wb, nome] = await baixarEEsperar(c);
    expect(nome).toMatch(/^tecidos-\d{8}-\d{4}\.xlsx$/);
    expect(wb.SheetNames).toEqual(["Cabeçalho", "Até variante"]);
    // aba "Até variante" (colunas A..F: nome, mes, ano, tipo, recebido, a receber): lista final = pai, variante, 2 meses, Total Tecido, pai, variante, mês, Total Forro, Total geral
    for (const col of "ABCDEF") {
      expect(celulaXlsx(wb, "Até variante", `${col}3`)?.s?.fill?.fgColor?.rgb, `${col}3 variante Viscose`).toBe("DDEBF7");
      expect(celulaXlsx(wb, "Até variante", `${col}8`)?.s?.fill?.fgColor?.rgb, `${col}8 variante Forro`).toBe("DDEBF7");
    }
    for (const linha of [2, 4, 5, 7, 9]) for (const col of "ABCDEF") expect(celulaXlsx(wb, "Até variante", `${col}${linha}`)?.s, `${col}${linha}`).toBeUndefined();
    for (const linha of [6, 10, 11]) {
      for (const col of "ABCDEF") {
        expect(celulaXlsx(wb, "Até variante", `${col}${linha}`)?.s?.font?.bold, `${col}${linha}`).toBe(true);
        expect(celulaXlsx(wb, "Até variante", `${col}${linha}`)?.s?.fill?.fgColor?.rgb, `${col}${linha} cinza`).toBe(COR_LINHA_TOTAL);
      }
    }
    expect(celulaXlsx(wb, "Até variante", "A6")?.v).toBe("Total Tecido");
    expect(celulaXlsx(wb, "Até variante", "A11")?.v).toBe("Total geral");
    expect(celulaXlsx(wb, "Até variante", "E11")?.v).toBe(140);
    // aba "Cabeçalho": totais por Tipo dos 2 artigos
    const cab = XLSX.utils.sheet_to_json(wb.Sheets["Cabeçalho"], { header: 1, raw: true }) as unknown[][];
    expect(cab.map((r) => r[0])).toEqual(["Nome", "Viscose", "Total Tecido", "Forro X", "Total Forro", "Total geral"]);
    expect(cab[5][4]).toBe(140);
  });

  it("sem o gatilho (sem Mês/Ano) o arquivo sai como sempre: nenhuma linha de total e nenhuma célula estilizada", async () => {
    semearMes(["nome", "oc_recebido_m", "oc_a_receber_m"], ["1", "2"]);
    const c = await montar();
    const [wb, nome] = await baixarEEsperar(c);
    expect(nome).toMatch(/^tecidos-\d{8}-\d{4}\.xlsx$/); // 2 níveis = Excel por si só
    const linhas = XLSX.utils.sheet_to_json(wb.Sheets["Até variante"], { header: 1, raw: true }) as unknown[][];
    expect(linhas).toHaveLength(1 + N2_MES.length);
    expect(linhas.some((r) => typeof r[0] === "string" && r[0].startsWith("Total"))).toBe(false);
    expect(algumaCelulaComEstilo(wb, "Até variante")).toBe(false);
    expect(algumaCelulaComEstilo(wb, "Cabeçalho")).toBe(false);
  });

  it("só o nível 1 com Mês/Ano/Recebido (sem nível 2 não é o modo por mês): .csv simples, sem total", async () => {
    semearMes(COLS_MES, ["1"]);
    const c = await montar();
    const [wb, nome] = await baixarEEsperar(c);
    expect(nome).toMatch(/^tecidos-\d{8}-\d{4}\.csv$/);
    const linhas = XLSX.utils.sheet_to_json(wb.Sheets["Cabeçalho"], { header: 1, raw: true }) as unknown[][];
    expect(linhas).toHaveLength(1 + N1_MES.length);
  });
});

describe("textos do Configurar (os 2 que o T6 deixou desatualizados)", () => {
  const dicaFormato = () => document.body.querySelector('[data-testid="dica-formato-arquivo"]')?.textContent ?? "";
  const descricao = () => Array.from(document.body.querySelectorAll('[role="dialog"] p')).map((p) => p.textContent ?? "").find((t) => /A tabela atualiza sozinha/.test(t)) ?? "";

  it("Produto: a dica dos níveis diz que, com 'Destacar em vermelho' ligado, sai Excel (.xlsx) mesmo com 1 nível; a descrição cita a seção '4. Arquivo'", async () => {
    rpc.mockImplementation(async (nome: string) => {
      if (nome === "opcoes_colecao_modelos") return { data: { colecoes: ["Verão"], subcolecoes: [] }, error: null };
      if (nome === "exportar_subcolecoes") return { data: [], error: null };
      return { data: null, error: null };
    });
    semear("integracao", "colecao", ["Verão"]); semear("integracao", "colunas", ["nome"]); semear("integracao", "niveis", ["1"]);
    const d = await abrirConfig(await montar());
    expect(Array.from(d.querySelectorAll("h2")).map((h) => h.textContent)).toContain("4. Arquivo");
    expect(dicaFormato()).toMatch(/Um nível gera um arquivo CSV/);
    expect(dicaFormato()).toMatch(/Produto/);
    expect(dicaFormato()).toMatch(/Destacar em vermelho/);
    expect(dicaFormato()).toMatch(/\.xlsx/);
    expect(dicaFormato()).toMatch(/mesmo com um nível/);
    expect(descricao()).toMatch(/4\. Arquivo/);
  });

  it("Tecido (sem seção '4. Arquivo' nem Destacar): nada disso aparece nos textos — e a dica avisa que, no tecido por mês, cor e negrito só existem no Excel (1 nível = CSV sem cor)", async () => {
    semearTecido(["nome"], ["1"]);
    const d = await abrirConfig(await montar());
    expect(Array.from(d.querySelectorAll("h2")).map((h) => h.textContent)).not.toContain("4. Arquivo");
    expect(dicaFormato()).toMatch(/Um nível gera um arquivo CSV/);
    expect(dicaFormato()).toMatch(/Tecido por mês/);
    expect(dicaFormato()).toMatch(/cor e o negrito só existem no Excel/);
    expect(dicaFormato()).toMatch(/sem cor/);
    expect(dicaFormato()).not.toMatch(/Destacar/);
    expect(descricao()).toMatch(/Tipo, recorte, níveis e colunas/);
    expect(descricao()).not.toMatch(/4\. Arquivo/);
  });
});
