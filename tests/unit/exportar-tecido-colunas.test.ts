// @vitest-environment happy-dom
// Exportar dados > Tecido: as 12 colunas de OC / estoque / CQ / compras (lado TS; o banco é o _exportar_tecidos_core da
// migration 20261226110000). Aqui: o seletor (grupos, níveis, "Marcar tudo/grupo", contador, etiquetas, legenda) e os VALORES
// que o servidor devolve (0 é valor real, null = vazio, negativo mantém o sinal, data DD/MM/AAAA) na prévia e no arquivo.
// Sem JSX (arquivo .ts: o vitest só coleta `tests/**/*.test.ts`). Dados fictícios: nada daqui toca banco.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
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

const N12 = ["1", "2"];
const NOVAS = [
  "oc_pedido_m", "oc_recebido_m", "oc_a_receber_m",
  "est_fisico_m", "est_previsto_m", "est_reservado_m",
  "cq_ok_m", "cq_pendente_m", "cq_alerta_m",
  "oc_qtd", "oc_cancelado_m", "oc_ultima_entrega",
];
const VARIANTE = ["cor_base", "cor_apelido", "codigo_variante"];
// `oc_pedido_m` segue no catálogo (o servidor a aceita) mas é OCULTA na tela (20261231110000, decisão do dono 10/dez): das 12 só 11 aparecem
const NOVAS_VISIVEIS = NOVAS.filter((k) => k !== "oc_pedido_m");
// A 13ª coluna de OC/compras (20261231111000, opção A do dono 14/dez): Nº do pedido, no FIM do catálogo, grupo "Compras"; visível nos 2 níveis, sem `niveis`.
// Total do catálogo = 30 (as 29 de antes + ela); visíveis = 29 (menos a oculta `oc_pedido_m`).
const PEDIDO = "oc_numero_pedido";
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
    expect(v).toHaveLength(14 + 11 + 1); // 17 de cadastro (com `tipo`) − 3 de variante + as 11 visíveis + o Nº do pedido
    for (const k of NOVAS) {
      const c = CAMPOS_TECIDO.find((x) => x.key === k)!;
      expect(c.soVariante, k).toBe(false);
      expect(c.niveis, k).toBeUndefined();
    }
  });

  it("nível 2 / os dois níveis / nenhum marcado: todas as 29 visíveis (as 30 do catálogo menos a oculta oc_pedido_m)", () => {
    expect(CAMPOS_TECIDO).toHaveLength(30);
    for (const sel of [["2"], ["1", "2"], []]) expect(camposVisiveis(CAMPOS_TECIDO, sel, N12)).toHaveLength(29);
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
    // Cadastro = as 16 de antes + `tipo`; OC = Recebido e A receber (o Pedido saiu da tela)
    expect(nivel2.map((g) => g.campos.length)).toEqual([17, 2, 3, 3, 4]); // Compras = Nº de OCs, Cancelado, Última entrega + Nº do pedido
    expect(keys(nivel2[4].campos)).toEqual(["oc_qtd", "oc_cancelado_m", "oc_ultima_entrega", PEDIDO]);
    expect(nivel2.flatMap((g) => keys(g.campos))).toEqual(keys(visiveisTecido()));
    expect(keys(nivel2[1].campos)).toEqual(["oc_recebido_m", "oc_a_receber_m"]);
    // nível 1: o grupo Cadastro perde só as 3 de variante; os 4 grupos novos ficam inteiros
    const nivel1 = agruparPorGrupo(camposVisiveis(CAMPOS_TECIDO, ["1"], N12));
    expect(nivel1.map((g) => g.campos.length)).toEqual([14, 2, 3, 3, 4]);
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

  it("a dica do outro nível (nível 1) lista SÓ as 3 de variante: as 12 não são 'só do outro nível'", async () => {
    semearTecido(["nome"], ["1"]);
    const d = await abrirConfig(await montar());
    expect(d.querySelector('[data-testid="dica-outro-nivel"]')?.textContent)
      .toBe("Com o outro nível também aparecem: Cor base, Cor apelido, Código da variante.");
  });

  it("'Marcar tudo' no nível 1 marca as 26 visíveis (inclui as 11 de OC/estoque/CQ/compras, o Tipo e o Nº do pedido; não o Pedido) e é isso que vai ao servidor; contador acompanha", async () => {
    semearTecido(["nome"], ["1"]);
    const d = await abrirConfig(await montar());
    expect(contador(d)).toBe("1 de 26 colunas marcadas");
    await clicar(botaoPorTexto(d, /^marcar tudo$/i));
    expect(contador(d)).toBe("26 de 26 colunas marcadas");
    const pref = lerPref("tecido", "colunas")!;
    for (const k of NOVAS_VISIVEIS) expect(pref, k).toContain(k);
    expect(pref, "Pedido: oculta, 'Marcar tudo' não a marca").not.toContain("oc_pedido_m");
    for (const k of VARIANTE) expect(pref, k).not.toContain(k);
    expect(ultimaChamadaTecido()?._campos).toEqual(keys(visiveisTecido().filter((c) => !VARIANTE.includes(c.key))));
    expect(ultimaChamadaTecido()?._niveis).toEqual(["1"]);
  });

  it("'Marcar tudo' com os 2 níveis: as 29 visíveis (30 − a oculta); 'Desmarcar tudo' zera o contador", async () => {
    semearTecido(["nome"], ["1", "2"]);
    const d = await abrirConfig(await montar());
    expect(contador(d)).toBe("1 de 29 colunas marcadas");
    await clicar(botaoPorTexto(d, /^marcar tudo$/i));
    expect(contador(d)).toBe("29 de 29 colunas marcadas");
    expect(ultimaChamadaTecido()?._campos).toEqual(keys(visiveisTecido()));
    await clicar(botaoPorTexto(d, /^desmarcar tudo$/i));
    expect(contador(d)).toBe("0 de 29 colunas marcadas");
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
    expect(contador(d)).toBe("2 de 26 colunas marcadas"); // cor_base é oculta no nível 1: não conta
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

  it("baixarExport (tecido, 1 nível = CSV) leva as 12 colunas; os níveis do driver são 1 e 2", async () => {
    let escrito: { nome: string } | null = null;
    writeFile.mockImplementation((_wb: XLSX.WorkBook, nome: string) => { escrito = { nome }; });
    await baixarExport({ colunas: COLUNAS, niveis: { "1": [LINHA_COM_DADOS] } }, ["1"], "export-tecido-malha", {
      rotulos: ROT, nomeAba: NOME_ABA_TECIDO, keysValidas: keysValidasDoTipo("tecido"),
    });
    expect(escrito!.nome).toBe("export-tecido-malha.csv");
    expect(NIVEIS_TECIDO.map((n) => n.valor)).toEqual(["1", "2"]);
  });
});
