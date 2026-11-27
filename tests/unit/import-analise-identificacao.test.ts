// @vitest-environment happy-dom
// Importar Dados — duplicatas (Task 5): a TELA de análise. Coluna "Identificação" (selo + tooltip + "N linhas juntadas"),
// botões de decisão (cada clique troca `decisao` e o destaque; "Não importar" em TODAS e resolve a pendência), contadores,
// pendência que bloqueia o Confirmar, nomes únicos (aviamento/insumo) sem "criar novo", relatório final e traduções.
// Render real (react-dom/client + happy-dom) com entidades montadas pelo MESMO pipeline da análise (`aplicarIdentificacao`).
import { describe, it, expect, afterEach } from "vitest";
import { createElement, act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { join } from "node:path";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { AbaAnalise, contarPendencias } from "@/components/importar/AbaAnalise";
import { IdentificacaoCelula } from "@/components/importar/IdentificacaoCelula";
import { RelatorioImportacao } from "@/components/importar/RelatorioImportacao";
import { aplicarIdentificacao, type ItemCadastroImport } from "@/lib/import/identificacao";
import { aplicarDecisao, decisaoPadrao } from "@/lib/import/decisao";
import {
  contarAnalise,
  decisaoDoClique,
  linhasTooltip,
  listaPtBr,
  opcoesDecisao,
  ROTULO_IDENTIFICADOR,
  rotuloDoAlvo,
  rotuloPorQuais,
  seloDe,
  textosContagem,
} from "@/lib/import/identificacao-ui";
import { linhaDoRelatorio } from "@/lib/import/relatorio-ui";
import { tecidoDescriptor } from "@/lib/import/entities/tecido.descriptor";
import { aviamentoDescriptor } from "@/lib/import/entities/aviamento.descriptor";
import { insumoDescriptor } from "@/lib/import/entities/insumo.descriptor";
import { produtoDescriptor } from "@/lib/import/entities/produto.descriptor";
import { mensagemBackend, mensagemErro, TEXTO_IMPORT_ALVO_INVALIDO } from "@/lib/erro-mensagem";
import type { EntidadeAgregada, ImportReportItem } from "@/lib/import/types";

// ── fixtures ─────────────────────────────────────────────────────────────────────────────────────────────────────────
function ent(chave: string, cab: Record<string, unknown>): EntidadeAgregada {
  return { raw: { __linha: 2, nome: String(cab.nome ?? "") } as never, cabecalho: cab, variantes: [], fotoNome: null, problemas: [], chave };
}
const item = (id: string, rotulo: string, over: Partial<ItemCadastroImport> = {}): ItemCadastroImport =>
  ({ id, rotulo, nome: rotulo, fornecedorId: null, ...over }) as ItemCadastroImport;

/** Cadastro: Malha Azul (REF R1), Algodão A/B (mesmo nome → conflito), Malha Vermelho (parecido de "Malha Vermelha"). */
const CADASTRO: ItemCadastroImport[] = [
  item("a1", "Malha Azul", { ref: "R1", detalhe: "REF R1, fornecedor Silva" }),
  item("c1", "Algodão A", { nome: "Algodão", detalhe: "fornecedor Silva" }),
  item("c2", "Algodão B", { nome: "Algodão", detalhe: "fornecedor Costa" }),
  item("p1", "Malha Vermelho", { detalhe: "REF V9" }),
];

function analisar(): EntidadeAgregada[] {
  const es = [
    ent("novo", { nome: "Seda Pura" }),
    ent("existe", { nome: "Malha Azul", ref: "R1" }),
    ent("conflito", { nome: "Algodão" }),
    ent("parecido", { nome: "Malha Vermelha" }),
    ent("dup1", { nome: "Linho 1", ref: "DUP" }),
    ent("dup2", { nome: "Linho 2", ref: "DUP" }),
  ];
  aplicarIdentificacao(es, {
    itensPorGrupo: { "": CADASTRO },
    identsDe: (e) => ({ nome: String(e.cabecalho.nome), fornecedorId: null, ref: (e.cabecalho.ref as string | undefined) ?? undefined }),
    comVariantes: false,
  });
  return es;
}
const por = (es: EntidadeAgregada[], chave: string) => es.find((e) => e.chave === chave)!;

// ── render ───────────────────────────────────────────────────────────────────────────────────────────────────────────
let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(async () => {
  await act(async () => { root?.unmount(); });
  root = null;
  host?.remove();
  host = null;
  while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});
async function montar(el: ReturnType<typeof createElement>) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(el); });
  return host;
}
const clicar = async (b: Element | null | undefined) => {
  if (!b) throw new Error("elemento não encontrado");
  await act(async () => { (b as HTMLElement).click(); });
};
/** Aba de análise COM estado (o `onPatch` da página, sem o revalidar): cada clique de decisão re-renderiza. */
function Aba({ inicial, desc = tecidoDescriptor }: { inicial: EntidadeAgregada[]; desc?: typeof tecidoDescriptor }) {
  const [es, setEs] = useState(inicial);
  return createElement(AbaAnalise, {
    descriptor: desc,
    entidades: es,
    opcoes: {},
    fotos: [],
    onPatch: (chave: string, patch: Partial<EntidadeAgregada>) => setEs((cur) => cur.map((e) => (e.chave === chave ? { ...e, ...patch } : e))),
    onCadastrar: () => {},
    fotosManuais: new Map(),
    onTrocarFoto: () => {},
  });
}
const celula = (chave: string) => host!.querySelector<HTMLElement>(`[data-ent="${chave}"]`)!;
const botoes = (chave: string) => Array.from(celula(chave).querySelectorAll<HTMLButtonElement>("button[data-decisao]"));
const botao = (chave: string, id: string) => celula(chave).querySelector<HTMLButtonElement>(`button[data-decisao="${id}"]`)!;
const rotulos = (chave: string) => botoes(chave).map((b) => b.textContent?.trim());
const ativos = (chave: string) => botoes(chave).filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.textContent?.trim());
const contadores = () => Array.from(host!.querySelectorAll("[data-contador]")).map((n) => n.textContent?.trim());
const badgePendencia = () => Array.from(host!.querySelectorAll("div,span")).find((n) => /pendência\(s\)/.test(n.textContent ?? "") && n.children.length === 0)?.textContent;

// ── 1. funções puras ─────────────────────────────────────────────────────────────────────────────────────────────────
describe("rótulos PT dos identificadores (mapa único)", () => {
  it("cobre os 6 tipos", () => {
    expect(ROTULO_IDENTIFICADOR).toEqual({
      nome: "Nome", codigo: "Código", ref: "REF", ref_fornecedor: "Ref. do fornecedor", sku: "SKU", codigo_variante: "Código da variante",
    });
  });
  it("lista em português", () => {
    expect(listaPtBr([])).toBe("");
    expect(listaPtBr(["SKU"])).toBe("SKU");
    expect(listaPtBr(["SKU", "Nome"])).toBe("SKU e Nome");
    expect(listaPtBr(["Nome", "REF", "SKU"])).toBe("Nome, REF e SKU");
    expect(rotuloPorQuais(["nome", "ref_fornecedor", "codigo_variante"])).toBe("Nome, Ref. do fornecedor e Código da variante");
  });
});

describe("análise de teste (sanidade do pipeline)", () => {
  it("cada entidade cai no estado esperado, com a decisão padrão", () => {
    const es = analisar();
    expect(por(es, "novo").identificacao?.estado).toBe("novo");
    expect(por(es, "existe").identificacao?.estado).toBe("existe");
    expect(por(es, "conflito").identificacao?.estado).toBe("conflito");
    expect(por(es, "parecido").identificacao?.estado).toBe("parecido");
    expect(por(es, "dup1").duplicadoNaPlanilha).toBe(true);
    expect(por(es, "existe").decisao).toEqual({ tipo: "complementar", alvoId: "a1" });
    expect(por(es, "conflito").decisao?.tipo).toBe("pendente");
    expect(por(es, "parecido").decisao).toEqual({ tipo: "criar" });
    expect(por(es, "dup1").decisao?.tipo).toBe("pendente");
  });
});

describe("selo e tooltip", () => {
  it("selo por estado", () => {
    const es = analisar();
    expect(seloDe(por(es, "novo"))).toMatchObject({ rotulo: "Novo", tom: "success" });
    expect(seloDe(por(es, "existe"))).toMatchObject({ rotulo: "Já existe" });
    expect(seloDe(por(es, "conflito"))).toMatchObject({ rotulo: "Conflito", tom: "danger" });
    expect(seloDe(por(es, "parecido"))).toMatchObject({ rotulo: "Parecido", tom: "warning" });
  });
  it("já existe: 'Casou por Nome e REF com <item> (<detalhe>)'", () => {
    expect(linhasTooltip(por(analisar(), "existe"))).toEqual(["Casou por Nome e REF com Malha Azul (REF R1, fornecedor Silva)."]);
  });
  it("conflito: lista os candidatos; parecido: lista os nomes parecidos; novo: nada", () => {
    const es = analisar();
    const c = linhasTooltip(por(es, "conflito"));
    expect(c[0]).toBe("Mais de um cadastro casou:");
    expect(c).toContain("• Algodão A (fornecedor Silva) — por Nome");
    expect(c).toContain("• Algodão B (fornecedor Costa) — por Nome");
    expect(linhasTooltip(por(es, "parecido"))).toEqual(["Nome parecido com item já cadastrado:", "• Malha Vermelho (REF V9)"]);
    expect(linhasTooltip(por(es, "novo"))).toEqual([]);
  });
  it("duplicado na planilha entra no tooltip", () => {
    expect(linhasTooltip(por(analisar(), "dup1")).join(" ")).toMatch(/Duplicado na planilha/);
  });
});

describe("opções de decisão por estado", () => {
  const C = { criarNovo: true };
  it("novo → Criar · Não importar", () => {
    expect(opcoesDecisao(por(analisar(), "novo"), C).opcoes.map((o) => o.rotulo)).toEqual(["Criar", "Não importar"]);
  });
  it("existe → Complementar este · Não é o mesmo → criar novo · Não importar (o padrão vem ativo)", () => {
    const { opcoes } = opcoesDecisao(por(analisar(), "existe"), C);
    expect(opcoes.map((o) => o.rotulo)).toEqual(["Complementar este", "Não é o mesmo → criar novo", "Não importar"]);
    expect(opcoes.filter((o) => o.ativa).map((o) => o.rotulo)).toEqual(["Complementar este"]);
  });
  it("conflito → um Usar por candidato · Criar novo · Não importar (nada ativo: pendente)", () => {
    const { opcoes } = opcoesDecisao(por(analisar(), "conflito"), C);
    expect(opcoes.map((o) => o.rotulo)).toEqual(["Usar Algodão A", "Usar Algodão B", "Criar novo", "Não importar"]);
    expect(opcoes.some((o) => o.ativa)).toBe(false);
  });
  it("parecido → Usar este <item> · Seguir como novo (padrão) · Não importar", () => {
    const { opcoes } = opcoesDecisao(por(analisar(), "parecido"), C);
    expect(opcoes.map((o) => o.rotulo)).toEqual(["Usar este Malha Vermelho", "Seguir como novo", "Não importar"]);
    expect(opcoes.filter((o) => o.ativa).map((o) => o.rotulo)).toEqual(["Seguir como novo"]);
  });
  it("duplicado novo: 'Criar mesmo assim' (nada ativo até a pessoa escolher)", () => {
    const { opcoes } = opcoesDecisao(por(analisar(), "dup1"), C);
    expect(opcoes.map((o) => o.rotulo)).toEqual(["Criar mesmo assim", "Não importar"]);
    expect(opcoes.some((o) => o.ativa)).toBe(false);
  });
  it("só casou pelo código da variante → Complementar <item> (pendente até confirmar)", () => {
    const e = ent("cv", { nome: "Seda" });
    const ident = { estado: "existe" as const, candidatos: [{ id: "a1", porQuais: ["codigo_variante" as const] }], parecidos: [], variantes: [] };
    Object.assign(e, { identificacao: ident, itensCitados: [{ id: "a1", rotulo: "Malha Azul", nome: "Malha Azul", porQuais: ["codigo_variante"] }], decisao: decisaoPadrao(ident, false) });
    expect(e.decisao?.tipo).toBe("pendente");
    expect(opcoesDecisao(e, C).opcoes.map((o) => o.rotulo)).toEqual(["Complementar Malha Azul", "Não é o mesmo → criar novo", "Não importar"]);
  });
  it("aviamento/insumo (sem criarNovo): SEM 'criar novo' e com o aviso de renomear", () => {
    for (const desc of [aviamentoDescriptor, insumoDescriptor]) {
      expect(desc.criarNovo).toBeFalsy();
      for (const chave of ["existe", "conflito"]) {
        const r = opcoesDecisao(por(analisar(), chave), desc);
        expect(r.avisoRenomeie).toBe(true);
        expect(r.opcoes.some((o) => /criar novo/i.test(o.rotulo))).toBe(false);
        expect(r.opcoes.at(-1)?.rotulo).toBe("Não importar");
      }
      // novo / parecido não precisam do aviso
      expect(opcoesDecisao(por(analisar(), "novo"), desc).avisoRenomeie).toBe(false);
      expect(opcoesDecisao(por(analisar(), "parecido"), desc).avisoRenomeie).toBe(false);
    }
    expect(tecidoDescriptor.criarNovo && produtoDescriptor.criarNovo).toBe(true);
  });
  it('"Não importar" existe em TODAS as combinações', () => {
    const es = analisar();
    for (const e of es) {
      for (const desc of [tecidoDescriptor, aviamentoDescriptor]) {
        expect(opcoesDecisao(e, desc).opcoes.some((o) => o.tipo === "pular" && o.decisao.tipo === "pular")).toBe(true);
      }
    }
  });
  it('clicar em "Não importar" ATIVO desfaz: volta à decisão padrão (conflito volta a pendente)', () => {
    const e = por(analisar(), "conflito");
    const pular = opcoesDecisao(e, tecidoDescriptor).opcoes.find((o) => o.tipo === "pular")!;
    expect(decisaoDoClique(e, pular)).toEqual({ tipo: "pular" });
    const e2 = { ...e, ...aplicarDecisao(e, { tipo: "pular" }) };
    const pular2 = opcoesDecisao(e2, tecidoDescriptor).opcoes.find((o) => o.tipo === "pular")!;
    expect(pular2.ativa).toBe(true);
    expect(decisaoDoClique(e2, pular2).tipo).toBe("pendente");
  });
});

describe("contadores e pendências", () => {
  it("um balde por entidade; soma = nº de entidades", () => {
    const es = analisar();
    const c = contarAnalise(es);
    expect(c).toEqual({ novos: 1, jaExistem: 1, conflitos: 1, parecidos: 1, duplicados: 2, naoImportar: 0 });
    expect(Object.values(c).reduce((a, b) => a + b, 0)).toBe(es.length);
    expect(textosContagem(c).map((t) => t.texto)).toEqual(["1 novo", "1 já existe", "1 conflito", "1 parecido", "2 duplicados na planilha"]);
  });
  it("Não importar vai para o próprio balde (inclusive o duplicado)", () => {
    const es = analisar();
    const dup1 = por(es, "dup1");
    Object.assign(dup1, aplicarDecisao(dup1, { tipo: "pular" }));
    const c = contarAnalise(es);
    expect(c.naoImportar).toBe(1);
    expect(c.duplicados).toBe(1);
    expect(textosContagem(c).map((t) => t.texto)).toContain("1 não importar");
  });
  it("conflito/duplicado SEM decisão = pendência; decidir OU Não importar resolve", () => {
    const es = analisar();
    expect(contarPendencias(es)).toBe(3); // conflito + 2 duplicados
    const conf = por(es, "conflito");
    Object.assign(conf, aplicarDecisao(conf, { tipo: "complementar", alvoId: "c2" }));
    expect(contarPendencias(es)).toBe(2);
    const d1 = por(es, "dup1");
    Object.assign(d1, aplicarDecisao(d1, { tipo: "pular" }));
    const d2 = por(es, "dup2");
    Object.assign(d2, aplicarDecisao(d2, { tipo: "criar" }));
    expect(contarPendencias(es)).toBe(0);
  });
  it('"Não importar" resolve também os campos em vermelho da entidade (ela não vai ao servidor)', () => {
    const e = ent("x", { nome: "Z" });
    e.problemas = [{ nivel: "erro", campo: "cor_base", mensagem: "Cor não encontrada" }];
    expect(contarPendencias([e])).toBe(1);
    expect(contarPendencias([{ ...e, decisao: { tipo: "pular" } }])).toBe(0);
  });
  it("Confirmar fica bloqueado enquanto houver pendência (regra da página, fonte)", () => {
    const fonte = readFileSync(join(process.cwd(), "src/routes/_authenticated/cadastro.importar.tsx"), "utf8");
    // R7 (Task 6): só a PENDÊNCIA bloqueia; com tudo "Não importar" (aImportarTotal 0) o Confirmar segue habilitado — o motor
    // processa (tudo "pulado", sem RPC) e a pessoa chega à planilha dos itens de fora.
    expect(fonte).toMatch(/disabled=\{readOnly \|\| pendenciasTotal > 0\}/);
    expect(fonte).not.toMatch(/disabled=\{[^}]*aImportarTotal === 0/);
    expect(fonte).toContain("contarPendencias(porTipo[t].agregado.entidades as EntidadeAgregada[])");
    // a tela antiga (Sim/Não, Ignorar) saiu
    expect(fonte).not.toMatch(/onToggleIgnorar|ignoradasTotal|est\.ignoradas|ignoradas: new Set/);
  });
});

// ── 2. render ────────────────────────────────────────────────────────────────────────────────────────────────────────
describe("coluna Identificação (render)", () => {
  it("cabeçalho 'Identificação', sem a coluna Ignorar nem os botões Sim/Não do conflito antigo", async () => {
    await montar(createElement(Aba, { inicial: analisar() }));
    const heads = Array.from(host!.querySelectorAll("th")).map((t) => t.textContent?.trim());
    expect(heads).toContain("Identificação");
    expect(heads).not.toContain("Ignorar");
    expect(host!.textContent).not.toContain("Mesmo item?");
    expect(host!.querySelector('input[type="checkbox"]')).toBeNull();
  });

  it("cada estado mostra o selo certo", async () => {
    await montar(createElement(Aba, { inicial: analisar() }));
    const selo = (chave: string) => celula(chave);
    expect(selo("novo").getAttribute("data-identificacao")).toBe("novo");
    expect(selo("novo").textContent).toContain("Novo");
    expect(selo("existe").textContent).toContain("Já existe");
    expect(selo("conflito").textContent).toContain("Conflito");
    expect(selo("parecido").textContent).toContain("Parecido");
    expect(selo("dup1").textContent).toContain("Duplicado na planilha");
  });

  it("tooltip: o 'i' abre 'Casou por Nome e REF com Malha Azul (…)'", async () => {
    await montar(createElement(Aba, { inicial: analisar() }));
    const linha = Array.from(host!.querySelectorAll("tr")).find((tr) => tr.textContent?.includes("Já existe"))!;
    await clicar(linha.querySelector('button[aria-label="Por que foi identificado assim"]'));
    expect(document.body.textContent).toContain("Casou por Nome e REF com Malha Azul (REF R1, fornecedor Silva).");
  });

  it("'N linhas juntadas' quando a entidade agregou várias linhas", async () => {
    const e = por(analisar(), "novo");
    await montar(createElement(Aba, { inicial: [{ ...e, linhasJuntadas: 3 }] }));
    expect(host!.textContent).toContain("3 linhas juntadas");
  });
  it("não mostra 'linhas juntadas' com 1 linha só", async () => {
    await montar(createElement(Aba, { inicial: [{ ...por(analisar(), "novo"), linhasJuntadas: 1 }] }));
    expect(host!.textContent).not.toContain("linhas juntadas");
  });
});

async function montarMarcado(inicial: EntidadeAgregada[], desc = tecidoDescriptor) {
  await montar(createElement(Aba, { inicial, desc }));
}
async function clicarBotao(chave: string, id: string) {
  await clicar(botao(chave, id));
}

describe("decisões (render)", () => {
  it("existe: padrão = Complementar este; trocar destaca a escolhida e Não importar resolve", async () => {
    await montarMarcado(analisar());
    expect(rotulos("existe")).toEqual(["Complementar este", "Não é o mesmo → criar novo", "Não importar"]);
    expect(ativos("existe")).toEqual(["Complementar este"]);
    await clicarBotao("existe", "criar_novo");
    expect(ativos("existe")).toEqual(["Não é o mesmo → criar novo"]);
    await clicarBotao("existe", "pular");
    expect(ativos("existe")).toEqual(["Não importar"]);
    expect(contadores()).toContain("1 não importar");
    // clicar de novo em Não importar desfaz (volta ao padrão)
    await clicarBotao("existe", "pular");
    expect(ativos("existe")).toEqual(["Complementar este"]);
    expect(contadores()).not.toContain("1 não importar");
  });

  it("conflito: começa pendente (bloqueia); 'Usar B' escolhe o candidato e libera", async () => {
    await montarMarcado(analisar());
    expect(ativos("conflito")).toEqual([]);
    expect(celula("conflito").querySelector("[data-pendencia]")?.textContent).toMatch(/Mais de um cadastro casou/);
    expect(badgePendencia()).toBe("3 pendência(s)");
    await clicarBotao("conflito", "alvo:c2");
    expect(ativos("conflito")).toEqual(["Usar Algodão B"]);
    expect(celula("conflito").querySelector("[data-pendencia]")).toBeNull();
    expect(badgePendencia()).toBe("2 pendência(s)");
  });

  it("conflito resolvido por 'Não importar' (sem escolher candidato)", async () => {
    await montarMarcado(analisar());
    await clicarBotao("conflito", "pular");
    expect(ativos("conflito")).toEqual(["Não importar"]);
    expect(badgePendencia()).toBe("2 pendência(s)");
    expect(contadores()).toContain("1 não importar");
  });

  it("duplicado na planilha: pendente até escolher (Criar mesmo assim ou Não importar)", async () => {
    await montarMarcado(analisar());
    expect(celula("dup1").textContent).toContain("Duplicado na planilha");
    await clicarBotao("dup1", "criar");
    expect(ativos("dup1")).toEqual(["Criar mesmo assim"]);
    await clicarBotao("dup2", "pular");
    expect(badgePendencia()).toBe("1 pendência(s)"); // sobra só o conflito
  });

  it("parecido: Seguir como novo é o padrão; 'Usar este' troca para complementar o item parecido", async () => {
    await montarMarcado(analisar());
    expect(ativos("parecido")).toEqual(["Seguir como novo"]);
    await clicarBotao("parecido", "alvo:p1");
    expect(ativos("parecido")).toEqual(["Usar este Malha Vermelho"]);
  });

  it("novo: Criar (padrão) e Não importar", async () => {
    await montarMarcado(analisar());
    expect(rotulos("novo")).toEqual(["Criar", "Não importar"]);
    expect(ativos("novo")).toEqual(["Criar"]);
    await clicarBotao("novo", "pular");
    expect(ativos("novo")).toEqual(["Não importar"]);
    expect(host!.querySelector("tr")).not.toBeNull();
  });

  it("a decisão fica na entidade (o que o motor lê): patch de aplicarDecisao", async () => {
    const vistos: Partial<EntidadeAgregada>[] = [];
    const e = por(analisar(), "existe");
    await montar(createElement(IdentificacaoCelula, { ent: e, descriptor: tecidoDescriptor, onPatch: (_c, p) => vistos.push(p) }));
    await clicar(host!.querySelector('button[data-decisao="criar_novo"]'));
    expect(vistos[0]).toMatchObject({ decisao: { tipo: "criar_novo" } });
    await clicar(host!.querySelector('button[data-decisao="pular"]'));
    expect(vistos[1]).toMatchObject({ decisao: { tipo: "pular" } });
  });

  it("aviamento/insumo: sem 'criar novo' e com 'Renomeie na planilha para criar outro'", async () => {
    for (const desc of [aviamentoDescriptor, insumoDescriptor]) {
      await montar(createElement(IdentificacaoCelula, { ent: por(analisar(), "existe"), descriptor: desc, onPatch: () => {} }));
      expect(host!.textContent).toContain("Renomeie na planilha para criar outro");
      expect(host!.textContent).not.toMatch(/criar novo/i);
      expect(Array.from(host!.querySelectorAll("button[data-decisao]")).map((b) => b.textContent)).toEqual(["Complementar este", "Não importar"]);
      await act(async () => { root!.unmount(); });
      host!.remove();
      root = null;
    }
  });
});

describe("contadores (render)", () => {
  it("topo da aba: novos · já existem · conflitos · parecidos · duplicados na planilha", async () => {
    await montar(createElement(Aba, { inicial: analisar() }));
    expect(contadores()).toEqual(["1 novo", "1 já existe", "1 conflito", "1 parecido", "2 duplicados na planilha"]);
  });
});

// ── 3. relatório final ───────────────────────────────────────────────────────────────────────────────────────────────
describe("relatório final", () => {
  const it0 = (over: Partial<ImportReportItem>): ImportReportItem => ({ chave: "k", tipo: "tecido", nome: "Malha Azul", status: "criado", ...over });
  it("criado / complementado (com qual item) / não importado (motivo) / recusado (motivo traduzido)", () => {
    expect(linhaDoRelatorio(it0({ status: "criado" })).situacao).toBe("criado");
    expect(linhaDoRelatorio(it0({ status: "complementado", alvoId: "a1" }), { rotuloAlvo: (id) => (id === "a1" ? "Malha Azul (REF R1)" : undefined) }).situacao)
      .toBe("complementado — Malha Azul (REF R1)");
    expect(linhaDoRelatorio(it0({ status: "complementado" })).situacao).toBe("complementado");
    expect(linhaDoRelatorio(it0({ status: "pulado", motivo: "Você marcou Não importar" }))).toMatchObject({ natureza: "nao_importado", situacao: "não importado", motivo: "Você marcou Não importar" });
    const r = linhaDoRelatorio(it0({ status: "erro", motivo: mensagemErro({ code: "42501", message: "integracao_travado: nome" }) }));
    expect(r.natureza).toBe("recusado");
    expect(r.motivo).toMatch(/Produto travado pela Integração/);
  });
  it("variantes recusadas ganham o nome da cor", () => {
    const l = linhaDoRelatorio(it0({ status: "complementado", variantesRecusadas: [{ indiceLinha: 1, motivo: "Código da variante já usado" }] }), {
      nomeVariante: (i) => (i === 1 ? "Azul · Marinho" : undefined),
    });
    expect(l.variantesRecusadas).toEqual(["Azul · Marinho: Código da variante já usado"]);
    expect(linhaDoRelatorio(it0({ variantesRecusadas: [{ indiceLinha: 0, motivo: "x" }] })).variantesRecusadas).toEqual(["Variante 1: x"]);
  });
  it("rotuloDoAlvo usa os itens citados da identificação", () => {
    const e = por(analisar(), "existe");
    expect(rotuloDoAlvo(e, "a1")).toBe("Malha Azul (REF R1, fornecedor Silva)");
    expect(rotuloDoAlvo(e, "zzz")).toBeUndefined();
    expect(rotuloDoAlvo(undefined, "a1")).toBeUndefined();
  });
  it("render: uma linha por entidade com o item complementado e o motivo", async () => {
    const es = analisar();
    const itens: ImportReportItem[] = [
      { chave: "novo", tipo: "tecido", nome: "Seda Pura", status: "criado" },
      { chave: "existe", tipo: "tecido", nome: "Malha Azul", status: "complementado", alvoId: "a1" },
      { chave: "conflito", tipo: "tecido", nome: "Algodão", status: "pulado", motivo: "Você marcou Não importar" },
      { chave: "parecido", tipo: "tecido", nome: "Malha Vermelha", status: "erro", motivo: "O item escolhido para complementar não é válido." },
    ];
    await montar(createElement(RelatorioImportacao, {
      itens,
      rotuloAlvo: (i, alvo) => rotuloDoAlvo(por(es, i.chave), alvo),
    }));
    const linhas = Array.from(host!.querySelectorAll("[data-relatorio]")).map((n) => [n.getAttribute("data-relatorio"), n.textContent]);
    expect(linhas[0]).toEqual(["gravado", "Seda Puracriado"]);
    expect(linhas[1][1]).toContain("complementado — Malha Azul (REF R1, fornecedor Silva)");
    expect(linhas[2]).toEqual(["nao_importado", "Algodãonão importado— Você marcou Não importar"]);
    expect(linhas[3][0]).toBe("recusado");
  });
});

// ── 4. traduções ─────────────────────────────────────────────────────────────────────────────────────────────────────
describe("tradução de erros da importação", () => {
  it("import_alvo_invalido: produto|modelo|tecido → texto PT (pelo code P0001, ASCII)", () => {
    for (const ent of ["produto", "modelo", "tecido"]) {
      const e = { code: "P0001", message: `import_alvo_invalido: ${ent}` };
      expect(mensagemBackend("P0001", e.message)).toBe(TEXTO_IMPORT_ALVO_INVALIDO);
      expect(mensagemErro(e, "fb")).toBe(TEXTO_IMPORT_ALVO_INVALIDO);
    }
    expect(TEXTO_IMPORT_ALVO_INVALIDO).toBe("O item escolhido para complementar não é válido (outra loja ou tipo diferente). Recarregue e tente de novo.");
  });
  it("os textos antigos 'Tecido/Aviamento/Insumo alvo não encontrado na loja.' têm o mesmo texto", () => {
    for (const t of ["Tecido", "Aviamento", "Insumo"]) {
      expect(mensagemErro({ code: "P0001", message: `${t} alvo não encontrado na loja.` }, "fb")).toBe(TEXTO_IMPORT_ALVO_INVALIDO);
    }
  });
  it("só P0001 (outro code não vira o texto)", () => {
    expect(mensagemBackend("42501", "import_alvo_invalido: tecido")).toBeNull();
  });
  it("trava da Integração aparece no relatório com a mensagem traduzida", () => {
    expect(mensagemErro({ code: "42501", message: "integracao_travado: nome" })).toMatch(/Produto travado pela Integração \(integrável ou integrado\): "Nome" não pode mudar/);
  });
  it("gate de preço no complementar do Modelo mostra o motivo real (não o 'sem permissão' genérico)", () => {
    expect(mensagemErro({ code: "42501", message: "Sem permissão para editar o preço de venda" })).toBe("Sem permissão para editar o preço de venda");
    expect(mensagemErro({ code: "42501", message: "Sem permissao para editar o preco de atacado" })).toBe("Sem permissão para editar o preço de atacado.");
    expect(mensagemErro({ code: "42501", message: "qualquer outra coisa" })).toBe("Você não tem permissão para esta ação.");
  });
});
