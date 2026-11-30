// Importar — Fase B, Task 3: comparação antes→depois (`compararComAlvo`), valor ATUAL/EFETIVO do item (`atualDoProduto`/`analisarBanco`) e o
// ENVIO só do que difere (`cabecalhoParaEnvio`). O núcleo é o P1 (Ruling R3): título/preço anterior/keywords HERDADOS que o Export traz já
// resolvidos NÃO podem virar texto literal no card quando a pessoa reimporta sem editar.
import { describe, it, expect, vi } from "vitest";
import { agregar } from "@/lib/import/aggregate";
import {
  camposParaEnviar, compararComAlvo, cabecalhoParaEnvio, formatarNumero, semAlteracao, compararShooting, compararShootingDaEntidade, camposShootingParaEnviar,
} from "@/lib/import/comparar";
import { atualDoProduto, type AutomaticoDoCard, type CardAtualRow, type ProdutoAtualRow } from "@/lib/import/atual-produto";
import { produtoDescriptor } from "@/lib/import/entities/produto.descriptor";
import { modeloDescriptor } from "@/lib/import/entities/modelo.descriptor";
import type { EntidadeAgregada, ItemCitado, LookupMaps, RawRow, ShootingCor, ShootingPorCor, ShootingPorOrdem } from "@/lib/import/types";
import { fakeSbTabelas, type ChamadaRpc } from "./import-fake-sb";

vi.mock("@/lib/storage-tenant", () => ({ uploadToBucket: vi.fn(async () => "x/y.jpg") }));

const PADRAO = "moda, estilo";
const maps: LookupMaps = {
  grupos: new Map([["roupas", "grp-roupas"], ["moda", "grp-moda"]]),
  categorias: new Map([["camisa", "cat-camisa"]]),
  sub1: new Map(), sub2: new Map(), colecoes: new Map([["verao", "col-verao"]]), linhas: new Map(),
  categorias_tecido: new Map(), materiais_aviamento: new Map(),
  cores: new Map([["azul", "cor-azul"]]), apelidos: new Map(),
  fornecedores: new Map([["silva", ["emp-silva"]]]), representantes: new Map(),
  tamanhos: new Map(),
  keywords_padrao: new Map([["valor", PADRAO]]),
};

const row = (over: Partial<Record<string, string>> = {}): RawRow =>
  ({ __linha: 2, tipo: "revenda", nome: "Vestido Suelen", grupo: "Roupas", categoria: "Camisa", cor_base: "Azul", ...over }) as RawRow;
const ent = (over: Partial<Record<string, string>> = {}): EntidadeAgregada => agregar(produtoDescriptor, [row(over)], maps).entidades[0];

// ── o item JÁ cadastrado (produto + card), montado pelo MESMO builder que o analisarBanco usa ──
const PROD: ProdutoAtualRow = {
  id: "pa1", nome: "Vestido Suelen", modelo_id: "m1", tenant_id: "t1", empresa_id: "emp-silva", empresas: { nome_fantasia: "Silva" },
  ref_fornecedor: null, grupo_id: "grp-roupas", categoria_id: "cat-camisa", subcategoria1_id: null, subcategoria2_id: null,
  colecao_id: null, subcolecao: null, composicao: null, linha_id: null, categoria_tecido_id: null, material_aviamento_id: null, tamanho_tipo: "letra",
};
const NOMES: Record<string, string> = { "grp-roupas": "Roupas", "grp-moda": "Moda", "cat-camisa": "Camisa", "col-verao": "Verão" };
const rotulo = (_c: string, id: string) => NOMES[id] ?? null;
const CARD: CardAtualRow = { id: "m1", tenant_id: "t1", nome: "Vestido Suelen", titulo_pagina: null, preco_anterior: null, keywords: null, preco_venda: 150 };

function alvo(card: Partial<CardAtualRow> = {}, auto?: AutomaticoDoCard, kwPadrao: string | null = PADRAO, prod: Partial<ProdutoAtualRow> = {}): ItemCitado {
  return {
    id: "pa1", rotulo: "Vestido Suelen", nome: "Vestido Suelen", porQuais: ["ref"],
    atual: atualDoProduto({ ...PROD, ...prod }, { ...CARD, ...card }, auto, kwPadrao, rotulo),
  };
}
// automático v1 (sem versão anterior) da loja "Ave Rara": título = Nome em Iniciais Maiúsculas + " | " + loja; preço anterior = o próprio preço de venda
const V1: AutomaticoDoCard = { info: null, loja: "Ave Rara" };
const TITULO_V1 = "Vestido Suelen | Ave Rara";
// automático v2: herda título e preço da versão anterior
const V2: AutomaticoDoCard = { info: { anterior_versao: 1, anterior_preco: 99.9, titulo_herdado: "Vestido Suelen Antigo | Ave Rara", titulo_origem_versao: 1 }, loja: "Ave Rara" };

const campos = (d: ReturnType<typeof compararComAlvo>) => d.filter((x) => x.alteravel).map((x) => x.campo);

describe("compararComAlvo — só o que muda", () => {
  it("lista só os campos que MUDAM, com de/para legíveis (preço 2 casas; id pelo rótulo)", () => {
    const e = ent({ preco_varejo: "199,90", ncm: "6109.10.00", grupo: "Moda" });
    const d = compararComAlvo(e, alvo({ ncm: "6109.10.00" }), produtoDescriptor);
    expect(campos(d)).toEqual(["grupo_id", "preco_varejo"]);
    expect(d.find((x) => x.campo === "preco_varejo")).toEqual({ campo: "preco_varejo", rotulo: "Preço de venda", de: "150,00", para: "199,90", alteravel: true });
    expect(d.find((x) => x.campo === "grupo_id")).toMatchObject({ de: "Roupas", para: "Moda" });
    expect(campos(d)).not.toContain("ncm"); // igual → fora
  });

  it("nome NUNCA muda: nome diferente na planilha não vira diff", () => {
    const e = ent({ nome: "Outro Nome Qualquer" });
    expect(compararComAlvo(e, alvo(), produtoDescriptor).map((x) => x.campo)).not.toContain("nome");
  });

  it("célula vazia na planilha não muda nada (vazio não apaga)", () => {
    const e = ent({}); // sem ncm/preço/título/etc.
    expect(semAlteracao(compararComAlvo(e, alvo({ ncm: "6109", descricao_produto: "D", preco_venda: 10 }), produtoDescriptor))).toBe(true);
  });

  it("número: tolerância pela casa do campo (199,90 = 199,904; peso 3 casas distingue 0,350 de 0,353)", () => {
    expect(campos(compararComAlvo(ent({ preco_varejo: "199,90" }), alvo({ preco_venda: 199.904 }), produtoDescriptor))).toEqual([]);
    expect(campos(compararComAlvo(ent({ modelo_peso_kg: "0,353" }), alvo({ peso_kg: 0.35 }), produtoDescriptor))).toEqual(["modelo_peso_kg"]);
    expect(campos(compararComAlvo(ent({ modelo_peso_kg: "0,35" }), alvo({ peso_kg: 0.35 }), produtoDescriptor))).toEqual([]);
    // dimensão sem casas fixas: exato
    expect(campos(compararComAlvo(ent({ altura_cm: "30" }), alvo({ altura_cm: 30 }), produtoDescriptor))).toEqual([]);
    expect(campos(compararComAlvo(ent({ altura_cm: "31" }), alvo({ altura_cm: 30 }), produtoDescriptor))).toEqual(["altura_cm"]);
  });

  it("texto: comparado aparado (espaço nas pontas não é mudança)", () => {
    expect(campos(compararComAlvo(ent({ descricao_produto: "  Vestido longo  " }), alvo({ descricao_produto: "Vestido longo" }), produtoDescriptor))).toEqual([]);
    expect(campos(compararComAlvo(ent({ descricao_produto: "Vestido curto" }), alvo({ descricao_produto: "Vestido longo" }), produtoDescriptor))).toEqual(["descricao_produto"]);
  });

  it("campos do Export que o Importar não grava entram como NÃO alteráveis (menos o SKU da cor, que varia por cor)", () => {
    const r = row({ preco_varejo: "150,00" });
    r._exportSoLeitura = { "Custo real (peça)": "12,50", "Etapa (kanban)": "Aprovado", "SKU da cor": "VES-AZ", "Serviço": "  " };
    const e = agregar(produtoDescriptor, [r], maps).entidades[0];
    const d = compararComAlvo(e, alvo(), produtoDescriptor);
    const nao = d.filter((x) => !x.alteravel);
    expect(nao.map((x) => x.rotulo)).toEqual(["Custo real (peça)", "Etapa (kanban)"]);
    expect(nao[0]).toEqual({ campo: "Custo real (peça)", rotulo: "Custo real (peça)", de: null, para: "12,50", alteravel: false });
    expect(semAlteracao(d)).toBe(true); // só não-alteráveis = nenhuma alteração
    expect(camposParaEnviar(d)).toEqual([]);
  });

  it("sem `atual` no alvo (ou entidade sem `comparar`) só lista os não-alteráveis", () => {
    const e = ent({ preco_varejo: "199,90" });
    expect(compararComAlvo(e, { id: "x", rotulo: "x", nome: "x", porQuais: [] }, produtoDescriptor)).toEqual([]);
    expect(compararComAlvo(e, alvo(), {})).toEqual([]);
    expect(compararComAlvo(e, undefined, produtoDescriptor)).toEqual([]);
  });

  it("formatarNumero", () => {
    expect(formatarNumero(150, 2)).toBe("150,00");
    expect(formatarNumero(0.35)).toBe("0,35");
    expect(formatarNumero(30)).toBe("30");
  });
});

// ───────────────────────── P1 (Ruling R3): valor herdado/automático NÃO vira literal ─────────────────────────
describe("P1 — título / preço anterior / keywords HERDADOS (a planilha do Export traz o valor já resolvido)", () => {
  it("TÍTULO: planilha == efetivo (v1: nome em iniciais + loja) → fora do diff e NÃO vai ao _cabecalho", () => {
    const e = ent({ titulo_pagina: TITULO_V1 });
    const a = alvo({ titulo_pagina: null }, V1);
    expect(a.atual!.titulo_pagina.valor).toBe(TITULO_V1); // o `de` é o EFETIVO, não o NULL gravado
    const d = compararComAlvo(e, a, produtoDescriptor);
    expect(campos(d)).not.toContain("titulo_pagina");
    expect(camposParaEnviar(d)).not.toContain("titulo_pagina");
    expect(cabecalhoParaEnvio(e, a, produtoDescriptor)).not.toHaveProperty("titulo_pagina");
  });

  it("TÍTULO v2+: igual ao herdado da versão anterior → não vai; diferente → vai (e o diff mostra o herdado como `de`)", () => {
    const a = alvo({ titulo_pagina: null }, V2);
    expect(a.atual!.titulo_pagina.valor).toBe("Vestido Suelen Antigo | Ave Rara");
    const igual = ent({ titulo_pagina: "Vestido Suelen Antigo | Ave Rara" });
    expect(cabecalhoParaEnvio(igual, a, produtoDescriptor)).not.toHaveProperty("titulo_pagina");
    const outro = ent({ titulo_pagina: "Título novo digitado" });
    expect(compararComAlvo(outro, a, produtoDescriptor).find((x) => x.campo === "titulo_pagina")).toMatchObject({ de: "Vestido Suelen Antigo | Ave Rara", para: "Título novo digitado", alteravel: true });
    expect(cabecalhoParaEnvio(outro, a, produtoDescriptor).titulo_pagina).toBe("Título novo digitado");
  });

  it("TÍTULO próprio (literal no card): o efetivo é o próprio — igual não vai, diferente vai", () => {
    const a = alvo({ titulo_pagina: "  Meu título  " }, V1);
    expect(cabecalhoParaEnvio(ent({ titulo_pagina: "Meu título" }), a, produtoDescriptor)).not.toHaveProperty("titulo_pagina");
    expect(cabecalhoParaEnvio(ent({ titulo_pagina: TITULO_V1 }), a, produtoDescriptor).titulo_pagina).toBe(TITULO_V1);
  });

  it("PREÇO ANTERIOR: planilha == automático da versão anterior (v2+) ou o próprio preço de venda (v1) → não vai; diferente → vai", () => {
    // v2: automático = preço da anterior (99,90)
    const a2 = alvo({ preco_anterior: null }, V2);
    expect(a2.atual!.preco_anterior.valor).toBe(99.9);
    expect(cabecalhoParaEnvio(ent({ preco_anterior: "99,90" }), a2, produtoDescriptor)).not.toHaveProperty("preco_anterior");
    expect(cabecalhoParaEnvio(ent({ preco_anterior: "120,00" }), a2, produtoDescriptor).preco_anterior).toBe(120);
    // v1: automático = o próprio preço de venda (150)
    const a1 = alvo({ preco_anterior: null, preco_venda: 150 }, V1);
    expect(a1.atual!.preco_anterior.valor).toBe(150);
    expect(cabecalhoParaEnvio(ent({ preco_anterior: "150,00" }), a1, produtoDescriptor)).not.toHaveProperty("preco_anterior");
    // preço anterior literal no card: o efetivo é o literal
    const al = alvo({ preco_anterior: 80 }, V2);
    expect(cabecalhoParaEnvio(ent({ preco_anterior: "80" }), al, produtoDescriptor)).not.toHaveProperty("preco_anterior");
    expect(cabecalhoParaEnvio(ent({ preco_anterior: "99,90" }), al, produtoDescriptor).preco_anterior).toBe(99.9);
  });

  it("PREÇO ANTERIOR 'aguardando' (sem preço) e planilha 0,00 = nenhuma mudança; planilha 0 sobre um valor real é mudança", () => {
    const aguardando = alvo({ preco_anterior: null, preco_venda: null }, V1);
    expect(aguardando.atual!.preco_anterior.valor).toBeNull();
    expect(cabecalhoParaEnvio(ent({ preco_anterior: "0,00" }), aguardando, produtoDescriptor)).not.toHaveProperty("preco_anterior");
    expect(cabecalhoParaEnvio(ent({ preco_anterior: "0" }), alvo({ preco_anterior: 50 }, V1), produtoDescriptor).preco_anterior).toBe(0);
  });

  it("KEYWORDS: planilha == efetivo (próprio OU padrão da loja) → não vai; diferente → vai", () => {
    // sem keywords próprias: efetivo = padrão da loja
    const aPadrao = alvo({ keywords: null }, V1);
    expect(aPadrao.atual!.keywords.valor).toBe(PADRAO);
    expect(cabecalhoParaEnvio(ent({ keywords: PADRAO }), aPadrao, produtoDescriptor)).not.toHaveProperty("keywords");
    expect(cabecalhoParaEnvio(ent({ keywords: "verão, floral" }), aPadrao, produtoDescriptor).keywords).toBe("verão, floral");
    // keywords próprias: o efetivo é o próprio
    const aProprio = alvo({ keywords: "camisa, social" }, V1);
    expect(aProprio.atual!.keywords.valor).toBe("camisa, social");
    expect(cabecalhoParaEnvio(ent({ keywords: " camisa, social " }), aProprio, produtoDescriptor)).not.toHaveProperty("keywords");
    expect(cabecalhoParaEnvio(ent({ keywords: "outra" }), aProprio, produtoDescriptor).keywords).toBe("outra");
    // planilha == padrão sobre um card com keywords próprias: não é valor próprio (herda) → nem diff nem envio (comportamento de antes)
    expect(campos(compararComAlvo(ent({ keywords: PADRAO }), aProprio, produtoDescriptor))).not.toContain("keywords");
    expect(cabecalhoParaEnvio(ent({ keywords: PADRAO }), aProprio, produtoDescriptor)).not.toHaveProperty("keywords");
  });

  it("reimportar o Export SEM editar: nenhuma chave de herança vai e o diff é vazio (card 100% herdado)", () => {
    // planilha traz TODOS os valores resolvidos, exatamente como o Export emite
    const e = ent({ titulo_pagina: TITULO_V1, preco_anterior: "150,00", keywords: PADRAO, preco_varejo: "150,00", ncm: "6109" });
    const a = alvo({ ncm: "6109", titulo_pagina: null, preco_anterior: null, keywords: null, preco_venda: 150 }, V1);
    const d = compararComAlvo(e, a, produtoDescriptor);
    expect(semAlteracao(d)).toBe(true);
    const cab = cabecalhoParaEnvio(e, a, produtoDescriptor);
    for (const k of ["titulo_pagina", "preco_anterior", "keywords", "preco_varejo", "ncm"]) expect(cab).not.toHaveProperty(k);
    // o que a RPC exige continua indo
    expect(cab).toMatchObject({ nome: "Vestido Suelen", grupo_id: "grp-roupas", categoria_id: "cat-camisa" });
  });

  it("automático INDISPONÍVEL (RPC/loja falharam): título e preço anterior NUNCA vão e saem como não-alteráveis", () => {
    const a = alvo({ titulo_pagina: null, preco_anterior: null }, undefined);
    expect(a.atual!.titulo_pagina.indisponivel).toBe(true);
    expect(a.atual!.preco_anterior.indisponivel).toBe(true);
    const e = ent({ titulo_pagina: "Qualquer título", preco_anterior: "10", ncm: "6109" });
    const d = compararComAlvo(e, a, produtoDescriptor);
    expect(d.filter((x) => !x.alteravel).map((x) => x.campo)).toEqual(["preco_anterior", "titulo_pagina"]);
    const cab = cabecalhoParaEnvio(e, a, produtoDescriptor);
    expect(cab).not.toHaveProperty("titulo_pagina");
    expect(cab).not.toHaveProperty("preco_anterior");
    expect(cab.ncm).toBe("6109"); // o que não é herança segue
    // v1 sem o nome da loja = título automático desconhecido (o calculado leva "| Loja")
    expect(alvo({}, { info: null, loja: undefined }).atual!.titulo_pagina.indisponivel).toBe(true);
    // ... mas com versão anterior o herdado não depende da loja
    expect(alvo({}, { info: V2.info, loja: undefined }).atual!.titulo_pagina.valor).toBe("Vestido Suelen Antigo | Ave Rara");
    // título/preço PRÓPRIOS não dependem do automático
    expect(alvo({ titulo_pagina: "T" }, undefined).atual!.titulo_pagina).toEqual({ valor: "T" });
  });
});

describe("cabecalhoParaEnvio — o que vai à RPC", () => {
  it("item NOVO (sem alvo): tudo o que veio preenchido, como antes (inclusive o título/preço anterior da planilha)", () => {
    const e = ent({ titulo_pagina: TITULO_V1, preco_anterior: "150", ncm: "6109", keywords: "x" });
    const cab = cabecalhoParaEnvio(e, undefined, produtoDescriptor);
    expect(cab).toMatchObject({ titulo_pagina: TITULO_V1, preco_anterior: 150, ncm: "6109", keywords: "x" });
  });

  it("alvo SEM atual: o que é herança (título, preço anterior, keywords) não vai; o resto segue", () => {
    const semAtual: ItemCitado = { id: "pa1", rotulo: "x", nome: "x", porQuais: [] };
    const cab = cabecalhoParaEnvio(ent({ titulo_pagina: "T", preco_anterior: "5", keywords: "k", ncm: "6109", preco_varejo: "9" }), semAtual, produtoDescriptor);
    expect(cab).not.toHaveProperty("titulo_pagina");
    expect(cab).not.toHaveProperty("preco_anterior");
    expect(cab).not.toHaveProperty("keywords");
    expect(cab).toMatchObject({ ncm: "6109", preco_varejo: 9 });
  });

  it("campos do catálogo só vão quando diferem; taxonomia segue indo (a RPC exige grupo/categoria)", () => {
    const e = ent({ ncm: "6109", preco_varejo: "150,00", altura_cm: "40", descricao_produto: "Nova" });
    const a = alvo({ ncm: "6109", preco_venda: 150, altura_cm: 30, descricao_produto: "Antiga" });
    const cab = cabecalhoParaEnvio(e, a, produtoDescriptor);
    expect(cab).not.toHaveProperty("ncm");
    expect(cab).not.toHaveProperty("preco_varejo");
    expect(cab).toMatchObject({ altura_cm: 40, descricao_produto: "Nova", grupo_id: "grp-roupas", categoria_id: "cat-camisa" });
  });

  it("preço de venda 0 na planilha não vai (o servidor ignora 0); preço de venda igual ao do card não vai", () => {
    expect(cabecalhoParaEnvio(ent({ preco_varejo: "0" }), alvo(), produtoDescriptor)).not.toHaveProperty("preco_varejo");
    expect(cabecalhoParaEnvio(ent({ preco_varejo: "150" }), alvo({ preco_venda: 150 }), produtoDescriptor)).not.toHaveProperty("preco_varejo");
    expect(cabecalhoParaEnvio(ent({ preco_varejo: "151" }), alvo({ preco_venda: 150 }), produtoDescriptor).preco_varejo).toBe(151);
  });
});

// ───────────────────────── analisarBanco: o EFETIVO sai do banco em lote ─────────────────────────
describe("produtoDescriptor.analisarBanco — carrega o valor ATUAL/EFETIVO (sem N+1)", () => {
  const PA = [{
    id: "pa1", tenant_id: "t1", nome: "Vestido Suelen", ref: "PRVE00000012", ref_fornecedor: null, modelo_id: "m1",
    empresa_id: "emp-silva", empresas: { nome_fantasia: "Silva" }, grupo_id: "grp-roupas", categoria_id: "cat-camisa",
    subcategoria1_id: null, subcategoria2_id: null, colecao_id: null, subcolecao: null, composicao: null, linha_id: null,
    categoria_tecido_id: null, material_aviamento_id: null, tamanho_tipo: "letra",
    produto_acabado_variantes: [{ cor_id: "cor-azul", cor_apelido_id: null }],
  }];
  const tabelas = (cardOver: Record<string, unknown> = {}) => ({
    produtos_acabados: PA, produtos_importados: [], modelo_skus: [],
    modelos: [{ id: "m1", tenant_id: "t1", nome: "Vestido Suelen", titulo_pagina: null, preco_anterior: null, keywords: null, preco_venda: 150, ncm: null, ...cardOver }],
    tenants: [{ id: "t1", nome: "Ave Rara" }],
    grupos_produto: [{ id: "grp-roupas", nome: "Roupas" }],
    categorias_produto: [{ id: "cat-camisa", nome: "Camisa" }],
  });
  const respostaV1 = (fn: string) => (fn === "modelos_versao_anterior" ? { data: [{ modelo_id: "m1", anterior_id: null, anterior_versao: null, anterior_preco: null, titulo_herdado: null, titulo_origem_versao: null }] } : {});

  async function analisar(linhas: RawRow[], tab: Record<string, unknown[]>, extra: Parameters<typeof fakeSbTabelas>[1] = {}) {
    const ag = agregar(produtoDescriptor, linhas, maps);
    await produtoDescriptor.analisarBanco!(fakeSbTabelas(tab, extra), ag.entidades);
    return ag.entidades;
  }
  async function enviar(e: EntidadeAgregada, tab: Record<string, unknown[]>, extra: Parameters<typeof fakeSbTabelas>[1] = {}) {
    const chamadas: ChamadaRpc[] = [];
    await produtoDescriptor.rpc(fakeSbTabelas(tab, { ...extra, chamadas }), e);
    return chamadas[0].args._cabecalho as Record<string, unknown>;
  }

  it("v1 (sem versão anterior): efetivo do título = nome em iniciais + loja; reimportar sem editar NÃO manda título/preço anterior/keywords", async () => {
    const consultas: Record<string, number> = {};
    const chamadas: ChamadaRpc[] = [];
    const linhas = [row({ ref: "PRVE00000012", titulo_pagina: "Vestido Suelen | Ave Rara", preco_anterior: "150,00", keywords: PADRAO, preco_varejo: "150,00" })];
    const [e] = await analisar(linhas, tabelas(), { consultas, chamadas, respostaRpc: respostaV1 });
    const citado = e.itensCitados![0];
    expect(e.decisao).toEqual({ tipo: "complementar", alvoId: "pa1" });
    expect(citado.atual!.titulo_pagina.valor).toBe("Vestido Suelen | Ave Rara");
    expect(citado.atual!.preco_anterior.valor).toBe(150);
    expect(citado.atual!.keywords.valor).toBe(PADRAO);
    expect(citado.atual!.grupo_id).toEqual({ valor: "grp-roupas", texto: "Roupas" });
    expect(citado.atual!.empresa_id).toEqual({ valor: "emp-silva", texto: "Silva" });
    // lote: 1 leitura por tabela, 1 chamada da RPC (não 1 por produto)
    expect(consultas.modelos).toBe(1);
    expect(consultas.tenants).toBe(1);
    expect(chamadas.filter((c) => c.fn === "modelos_versao_anterior")).toHaveLength(1);
    expect(semAlteracao(compararComAlvo(e, citado, produtoDescriptor))).toBe(true);
    const cab = await enviar(e, tabelas(), { respostaRpc: respostaV1 });
    for (const k of ["titulo_pagina", "preco_anterior", "keywords", "preco_varejo"]) expect(cab).not.toHaveProperty(k);
  });

  it("v2+: o efetivo do título/preço anterior é o HERDADO da versão anterior (RPC modelos_versao_anterior)", async () => {
    const resp = (fn: string) =>
      fn === "modelos_versao_anterior"
        ? { data: [{ modelo_id: "m1", anterior_id: "m0", anterior_versao: 1, anterior_preco: "99.90", titulo_herdado: "Vestido Suelen v1 | Ave Rara", titulo_origem_versao: 1 }] }
        : {};
    const [e] = await analisar([row({ ref: "PRVE00000012", titulo_pagina: "Vestido Suelen v1 | Ave Rara", preco_anterior: "99,90" })], tabelas(), { respostaRpc: resp });
    const a = e.itensCitados![0].atual!;
    expect(a.titulo_pagina.valor).toBe("Vestido Suelen v1 | Ave Rara");
    expect(a.preco_anterior.valor).toBe(99.9);
    const cab = await enviar(e, tabelas(), { respostaRpc: resp });
    expect(cab).not.toHaveProperty("titulo_pagina");
    expect(cab).not.toHaveProperty("preco_anterior");
  });

  it("título/preço anterior DIFERENTES do efetivo vão (e só eles)", async () => {
    const [e] = await analisar([row({ ref: "PRVE00000012", titulo_pagina: "Título novo", preco_anterior: "200", ncm: "6109" })], tabelas(), { respostaRpc: respostaV1 });
    const d = compararComAlvo(e, e.itensCitados![0], produtoDescriptor);
    expect(camposParaEnviar(d).sort()).toEqual(["ncm", "preco_anterior", "titulo_pagina"]);
    const cab = await enviar(e, tabelas(), { respostaRpc: respostaV1 });
    expect(cab).toMatchObject({ titulo_pagina: "Título novo", preco_anterior: 200, ncm: "6109" });
  });

  it("keywords próprias do card x padrão da loja: efetivo = próprio ?? padrão", async () => {
    const [comProprio] = await analisar([row({ ref: "PRVE00000012" })], tabelas({ keywords: "camisa, social" }), { respostaRpc: respostaV1 });
    expect(comProprio.itensCitados![0].atual!.keywords.valor).toBe("camisa, social");
    const [semProprio] = await analisar([row({ ref: "PRVE00000012" })], tabelas({ keywords: "  " }), { respostaRpc: respostaV1 });
    expect(semProprio.itensCitados![0].atual!.keywords.valor).toBe(PADRAO);
  });

  it("falha da RPC de versão anterior NÃO derruba a análise: título/preço anterior ficam indisponíveis e não vão", async () => {
    const resp = (fn: string) => (fn === "modelos_versao_anterior" ? { error: { code: "XX000", message: "boom" } } : {});
    const [e] = await analisar([row({ ref: "PRVE00000012", titulo_pagina: "Vestido Suelen | Ave Rara", preco_anterior: "150", ncm: "6109" })], tabelas(), { respostaRpc: resp });
    expect(e.itensCitados![0].atual!.titulo_pagina.indisponivel).toBe(true);
    expect(e.itensCitados![0].atual!.preco_anterior.indisponivel).toBe(true);
    const cab = await enviar(e, tabelas(), { respostaRpc: resp });
    expect(cab).not.toHaveProperty("titulo_pagina");
    expect(cab).not.toHaveProperty("preco_anterior");
    expect(cab.ncm).toBe("6109");
  });

  it("banco velho (RPC inexistente, PGRST202): ninguém tem versão anterior — vale a regra de antes (v1)", async () => {
    const resp = (fn: string) => (fn === "modelos_versao_anterior" ? { error: { code: "PGRST202", message: "not found" } } : {});
    const [e] = await analisar([row({ ref: "PRVE00000012", titulo_pagina: "Vestido Suelen | Ave Rara" })], tabelas(), { respostaRpc: resp });
    expect(e.itensCitados![0].atual!.titulo_pagina.valor).toBe("Vestido Suelen | Ave Rara");
  });

  it("produto SEM card: nada a herdar do card; o automático é o de uma v1 nova", async () => {
    const tab = { ...tabelas(), produtos_acabados: [{ ...PA[0], modelo_id: null }] };
    const [e] = await analisar([row({ ref: "PRVE00000012" })], tab, { respostaRpc: respostaV1 });
    const a = e.itensCitados![0].atual!;
    expect(a.titulo_pagina.valor).toBe("Vestido Suelen | Ave Rara");
    expect(a.ncm.valor).toBeNull();
  });

  it("sem item citado (produto novo) não faz leitura extra", async () => {
    const consultas: Record<string, number> = {};
    const chamadas: ChamadaRpc[] = [];
    const [e] = await analisar([row({ nome: "Totalmente Novo", ref: "NOVA1" })], tabelas(), { consultas, chamadas });
    expect(e.itensCitados).toEqual([]);
    expect(consultas.modelos).toBeUndefined();
    expect(chamadas).toHaveLength(0);
  });
});

describe("modeloDescriptor — Keywords efetivas e preços só quando diferem", () => {
  const maps2: LookupMaps = { ...maps, categorias: new Map([["camisa", "cat-camisa"]]), meses: new Map(), anos: new Map() };
  const MOD = [{ id: "mod1", nome: "Camisa Alfaiataria", ref: "CAMI00000001", ref_auto: null, origem: "interno", preco_venda: 200, preco_atacado: null, keywords: null }];

  async function rodar(over: Partial<Record<string, string>>, mods = MOD) {
    const ag = agregar(modeloDescriptor, [{ __linha: 2, nome: "Camisa Alfaiataria", categoria: "Camisa", ref: "CAMI00000001", ...over } as RawRow], maps2);
    await modeloDescriptor.analisarBanco!(fakeSbTabelas({ modelos: mods, modelo_skus: [] }), ag.entidades);
    const chamadas: ChamadaRpc[] = [];
    await modeloDescriptor.rpc(fakeSbTabelas({}, { chamadas }), ag.entidades[0]);
    return { e: ag.entidades[0], cab: chamadas[0].args._cabecalho as Record<string, unknown> };
  }

  it("keywords == padrão da loja (card sem próprias) e preço igual → não vão; diferentes → vão", async () => {
    const igual = await rodar({ keywords: PADRAO, preco_venda: "200,00" });
    expect(igual.e.itensCitados![0].atual!.keywords.valor).toBe(PADRAO);
    expect(semAlteracao(compararComAlvo(igual.e, igual.e.itensCitados![0], modeloDescriptor))).toBe(true);
    expect(igual.cab).not.toHaveProperty("keywords");
    expect(igual.cab).not.toHaveProperty("preco_venda");
    const dif = await rodar({ keywords: "outras", preco_venda: "250,00", preco_atacado: "120" });
    expect(dif.cab).toMatchObject({ keywords: "outras", preco_venda: 250, preco_atacado: 120 });
  });

  it("keywords próprias do card: igual não vai", async () => {
    const r = await rodar({ keywords: "camisa, social" }, [{ ...MOD[0], keywords: "camisa, social" }]);
    expect(r.cab).not.toHaveProperty("keywords");
  });
});

// ───────────────────────── Fase C: shooting por COR (cor → variante → ordem pelo CADASTRO) ─────────────────────────
describe("compararShooting — por cor, só o que muda (PURO)", () => {
  const azul: ShootingCor = { rotulo: "Azul", foto: true, data: "2026-12-05" };
  const mapa = { "azul::": 1, "branco::": 2 };
  const atual: ShootingPorOrdem = { 1: { foto: false, data: null }, 2: { foto: true, data: "2026-11-01" } };

  it("cor→ordem: lista foto e data que mudam, com de/para legíveis", () => {
    const d = compararShooting({ "azul::": azul }, mapa, atual);
    expect(d.map((x) => [x.rotulo, x.de, x.para, x.alteravel, x.ordem])).toEqual([
      ["Shooting (Azul)", "Não", "Sim", true, 1],
      ["Data de shooting (Azul)", null, "05/12/2026", true, 1],
    ]);
  });
  it("igual ao atual → fora do diff (reimportar sem editar não manda nada)", () => {
    const d = compararShooting({ "branco::": { rotulo: "Branco", foto: true, data: "2026-11-01" } }, mapa, atual);
    expect(d).toEqual([]);
    expect(camposShootingParaEnviar(d)).toEqual({});
  });
  it("ordem ausente do atual = foto Não, sem data (é como o banco guarda)", () => {
    const d = compararShooting({ "azul::": { rotulo: "Azul", foto: false, data: null } }, mapa, {});
    expect(d).toEqual([]);
  });
  it("só muda a data: só a data entra; só muda a foto: só a foto", () => {
    const so = compararShooting({ "branco::": { rotulo: "Branco", foto: true, data: "2026-12-24" } }, mapa, atual);
    expect(so.map((x) => x.tipo)).toEqual(["data"]);
    expect(so[0]).toMatchObject({ de: "01/11/2026", para: "24/12/2026" });
    const f = compararShooting({ "branco::": { rotulo: "Branco", foto: false, data: "2026-11-01" } }, mapa, atual);
    expect(f.map((x) => [x.tipo, x.de, x.para])).toEqual([["foto", "Sim", "Não"]]);
  });
  it("data apagada na planilha (null) limpa a data do banco (R4)", () => {
    const d = compararShooting({ "branco::": { rotulo: "Branco", foto: true, data: null } }, mapa, atual);
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ tipo: "data", de: "01/11/2026", para: null, novo: null, alteravel: true });
    expect(camposShootingParaEnviar(d)).toEqual({ 2: { data: null } });
  });
  it("R3: sem a coluna 'Shooting' (cor SEM `foto`) a foto NÃO é comparada nem enviada, mesmo diferindo do banco", () => {
    const d = compararShooting({ "branco::": { rotulo: "Branco", data: "2026-12-24" } }, mapa, atual); // banco: foto true
    expect(d.map((x) => x.tipo)).toEqual(["data"]);
    expect(camposShootingParaEnviar(d)).toEqual({ 2: { data: "2026-12-24" } });
    expect(camposShootingParaEnviar(d)[2]).not.toHaveProperty("foto");
  });
  it("R3: sem a coluna 'Data de shooting' (cor SEM `data`) a data NÃO é comparada nem limpa", () => {
    const d = compararShooting({ "branco::": { rotulo: "Branco", foto: false } }, mapa, atual); // banco: data 01/11
    expect(d.map((x) => x.tipo)).toEqual(["foto"]);
    expect(camposShootingParaEnviar(d)).toEqual({ 2: { foto: false } });
  });
  it("sem CQ (atual === null): só o que a planilha PREENCHEU, como NÃO alterável (motivo), e nada é enviado", () => {
    const d = compararShooting({ "azul::": azul, "branco::": { rotulo: "Branco", foto: false, data: null } }, mapa, null);
    expect(d.map((x) => [x.rotulo, x.alteravel, x.motivo])).toEqual([
      ["Shooting (Azul)", false, "sem Controle de Qualidade"],
      ["Data de shooting (Azul)", false, "sem Controle de Qualidade"],
    ]);
    expect(camposShootingParaEnviar(d)).toEqual({});
  });
  it("cor da planilha sem ordem no cadastro → não alterável ('cor não encontrada'); nunca enviada", () => {
    const d = compararShooting({ "rosa::": { rotulo: "Rosa", foto: true, data: null } }, mapa, atual);
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ rotulo: "Shooting (Rosa)", alteravel: false, ordem: null, motivo: "cor não encontrada no produto" });
    expect(camposShootingParaEnviar(d)).toEqual({});
  });
  it("shooting atual não lido (undefined, leitura falhou) → não alterável 'indisponível'; nunca envia às cegas", () => {
    const d = compararShooting({ "azul::": azul }, mapa, undefined);
    expect(d.every((x) => !x.alteravel && x.motivo === "não foi possível ler o shooting atual")).toBe(true);
    expect(camposShootingParaEnviar(d)).toEqual({});
  });
  it("camposShootingParaEnviar: só as cores que MUDAM, por ordem, só os campos que mudam", () => {
    const d = compararShooting(
      { "azul::": azul, "branco::": { rotulo: "Branco", foto: true, data: "2026-11-01" } }, // branco igual ao banco
      mapa, atual,
    );
    expect(camposShootingParaEnviar(d)).toEqual({ 1: { foto: true, data: "2026-12-05" } });
  });
});

describe("produtoDescriptor.analisarBanco — cor→ordem pelo cadastro + shooting atual em LOTE (Fase C)", () => {
  const mapsCores: LookupMaps = { ...maps, cores: new Map([["azul", "cor-azul"], ["branco", "cor-branco"], ["rosa", "cor-rosa"]]) };
  const PA = [{
    id: "pa1", tenant_id: "t1", nome: "Vestido Suelen", ref: "PRVE00000012", ref_fornecedor: null, modelo_id: "m1",
    empresa_id: "emp-silva", empresas: { nome_fantasia: "Silva" }, grupo_id: "grp-roupas", categoria_id: "cat-camisa",
    subcategoria1_id: null, subcategoria2_id: null, colecao_id: null, subcolecao: null, composicao: null, linha_id: null,
    categoria_tecido_id: null, material_aviamento_id: null, tamanho_tipo: "letra",
    // a ordem do cadastro NÃO precisa ser sequencial/igual à ordem da planilha
    produto_acabado_variantes: [{ cor_id: "cor-azul", cor_apelido_id: null, ordem: 3 }, { cor_id: "cor-branco", cor_apelido_id: null, ordem: 5 }],
  }];
  const base = (cad: unknown[]) => ({
    produtos_acabados: PA, produtos_importados: [], modelo_skus: [], cad,
    modelos: [{ id: "m1", tenant_id: "t1", nome: "Vestido Suelen", titulo_pagina: null, preco_anterior: null, keywords: null, preco_venda: 150, ncm: null }],
    tenants: [{ id: "t1", nome: "Ave Rara" }],
    grupos_produto: [{ id: "grp-roupas", nome: "Roupas" }], categorias_produto: [{ id: "cat-camisa", nome: "Camisa" }],
  });
  const CQ_SV = { 3: { foto: true, data: "2026-11-20" } }; // só a cor da ordem 3 (azul) tem shooting no banco
  const cadComCq = [{ id: "cad1", modelo_id: "m1", created_at: "2026-10-01T00:00:00Z", controle_qualidade: [{ id: "cq1", created_at: "2026-10-02T00:00:00Z", shooting_variantes: CQ_SV }] }];
  const resp = (fn: string) => (fn === "modelos_versao_anterior" ? { data: [] } : {});

  const linhaCor = (cor: string, sh: ShootingPorCor): RawRow => ({ ...row({ ref: "PRVE00000012", cor_base: cor }), _shootingImport: sh }) as RawRow;
  const SH = {
    "azul::": { rotulo: "Azul", foto: true, data: "2026-11-20" }, // igual ao banco
    "branco::": { rotulo: "Branco", foto: true, data: "2026-12-05" }, // muda (banco: sem nada na ordem 5)
  };
  async function analisar(tab: Record<string, unknown[]>, sh: ShootingPorCor = SH, extra: Parameters<typeof fakeSbTabelas>[1] = {}) {
    const ag = agregar(produtoDescriptor, [linhaCor("Azul", sh), linhaCor("Branco", sh)], mapsCores);
    await produtoDescriptor.analisarBanco!(fakeSbTabelas(tab, { respostaRpc: resp, ...extra }), ag.entidades);
    return ag.entidades[0];
  }

  it("cada item citado leva o mapa (cor+apelido)→ordem do CADASTRO e o shooting atual por ordem", async () => {
    const e = await analisar(base(cadComCq));
    const c = e.itensCitados![0];
    expect(e.decisao).toEqual({ tipo: "complementar", alvoId: "pa1" });
    expect(c.ordemPorSig).toEqual({ "cor-azul::::": 3, "cor-branco::::": 5 });
    expect(c.shootingAtual).toEqual({ 3: { foto: true, data: "2026-11-20" } });
  });
  it("diff da entidade: resolve cor→ordem pelo cadastro (azul=3, branco=5); só o que muda; payload por ORDEM", async () => {
    const e = await analisar(base(cadComCq));
    const d = compararShootingDaEntidade(e, e.itensCitados![0]);
    expect(d.map((x) => [x.rotulo, x.ordem, x.de, x.para])).toEqual([
      ["Shooting (Branco)", 5, "Não", "Sim"],
      ["Data de shooting (Branco)", 5, null, "05/12/2026"],
    ]);
    expect(camposShootingParaEnviar(d)).toEqual({ 5: { foto: true, data: "2026-12-05" } });
  });
  it("sem CQ no card → shootingAtual null → o shooting da planilha vira 'não alterável (sem CQ)'", async () => {
    const e = await analisar(base([{ id: "cad1", modelo_id: "m1", created_at: "2026-10-01T00:00:00Z", controle_qualidade: [] }]));
    expect(e.itensCitados![0].shootingAtual).toBeNull();
    const d = compararShootingDaEntidade(e, e.itensCitados![0]);
    expect(d.length).toBeGreaterThan(0);
    expect(d.every((x) => !x.alteravel && x.motivo === "sem Controle de Qualidade")).toBe(true);
    expect(camposShootingParaEnviar(d)).toEqual({});
  });
  it("produto SEM card (modelo_id null) → sem CQ", async () => {
    const e = await analisar({ ...base(cadComCq), produtos_acabados: [{ ...PA[0], modelo_id: null }] });
    expect(e.itensCitados![0].shootingAtual).toBeNull();
  });
  it("lê o CQ MAIS RECENTE do CAD mais recente (mesmo critério do Export e do shooting_definir)", async () => {
    const cads = [
      { id: "cad-velho", modelo_id: "m1", created_at: "2026-01-01T00:00:00Z", controle_qualidade: [{ id: "cqA", created_at: "2026-01-02T00:00:00Z", shooting_variantes: { 5: { foto: true } } }] },
      { id: "cad-novo", modelo_id: "m1", created_at: "2026-10-01T00:00:00Z", controle_qualidade: [
        { id: "cqB", created_at: "2026-10-02T00:00:00Z", shooting_variantes: { 3: { foto: true } } },
        { id: "cqC", created_at: "2026-10-09T00:00:00Z", shooting_variantes: { 3: { foto: false, data: "2026-12-01" } } },
      ] },
    ];
    const e = await analisar(base(cads));
    expect(e.itensCitados![0].shootingAtual).toEqual({ 3: { foto: false, data: "2026-12-01" } });
  });
  it("SEM N+1: 1 leitura de `cad` (embed do CQ) p/ todos os cards citados; nenhuma se a planilha não traz shooting", async () => {
    const consultas: Record<string, number> = {};
    await analisar(base(cadComCq), SH, { consultas });
    expect(consultas.cad).toBe(1);
    expect(consultas.controle_qualidade).toBeUndefined();
    const sem: Record<string, number> = {};
    const ag = agregar(produtoDescriptor, [row({ ref: "PRVE00000012", cor_base: "Azul" })], mapsCores);
    await produtoDescriptor.analisarBanco!(fakeSbTabelas(base(cadComCq), { respostaRpc: resp, consultas: sem }), ag.entidades);
    expect(sem.cad).toBeUndefined();
    expect(ag.entidades[0].itensCitados![0].shootingAtual).toBeUndefined();
  });
  it("falha ao ler o CQ NÃO derruba a análise: shootingAtual fica undefined e o shooting vira 'indisponível' (nunca enviado)", async () => {
    const tab = base(cadComCq);
    const sb = fakeSbTabelas(tab, { respostaRpc: resp }) as unknown as { from: (t: string) => unknown };
    const from = sb.from.bind(sb);
    sb.from = (t: string) => {
      if (t !== "cad") return from(t);
      const q = { select: () => q, in: () => q, then: (res: (v: unknown) => unknown) => Promise.resolve({ data: null, error: { message: "boom" } }).then(res) };
      return q;
    };
    const ag = agregar(produtoDescriptor, [linhaCor("Azul", SH), linhaCor("Branco", SH)], mapsCores);
    await produtoDescriptor.analisarBanco!(sb as never, ag.entidades);
    const c = ag.entidades[0].itensCitados![0];
    expect(c.shootingAtual).toBeUndefined();
    const d = compararShootingDaEntidade(ag.entidades[0], c);
    expect(d.length).toBeGreaterThan(0);
    expect(d.every((x) => !x.alteravel)).toBe(true);
  });
  it("cor da planilha que o produto do cadastro NÃO tem → 'cor não encontrada' (as outras cores seguem)", async () => {
    const sh: ShootingPorCor = { ...SH, "rosa::": { rotulo: "Rosa", foto: true, data: null } };
    const ag = agregar(produtoDescriptor, [linhaCor("Azul", sh), linhaCor("Branco", sh), linhaCor("Rosa", sh)], mapsCores);
    await produtoDescriptor.analisarBanco!(fakeSbTabelas(base(cadComCq), { respostaRpc: resp }), ag.entidades);
    const d = compararShootingDaEntidade(ag.entidades[0], ag.entidades[0].itensCitados![0]);
    expect(d.find((x) => x.chaveCor === "rosa::")).toMatchObject({ alteravel: false, ordem: null, motivo: "cor não encontrada no produto" });
    expect(camposShootingParaEnviar(d)).toEqual({ 5: { foto: true, data: "2026-12-05" } });
  });
  it("cor + APELIDO: a chave casa o par (cor base, apelido) com a variante do cadastro", async () => {
    const mapsAp: LookupMaps = { ...mapsCores, apelidos: new Map([["cor-azul::azul bebe", "ap-bebe"]]) };
    const pa = [{ ...PA[0], produto_acabado_variantes: [{ cor_id: "cor-azul", cor_apelido_id: null, ordem: 3 }, { cor_id: "cor-azul", cor_apelido_id: "ap-bebe", ordem: 4 }] }];
    const sh: ShootingPorCor = { "azul::azul bebe": { rotulo: "Azul (Azul Bebe)", foto: true } };
    const ag = agregar(produtoDescriptor, [
      { ...row({ ref: "PRVE00000012", cor_base: "Azul" }), _shootingImport: sh } as RawRow,
      { ...row({ ref: "PRVE00000012", cor_base: "Azul", cor_apelido: "Azul Bebe" }), _shootingImport: sh } as RawRow,
    ], mapsAp);
    await produtoDescriptor.analisarBanco!(fakeSbTabelas({ ...base(cadComCq), produtos_acabados: pa }, { respostaRpc: resp }), ag.entidades);
    const d = compararShootingDaEntidade(ag.entidades[0], ag.entidades[0].itensCitados![0]);
    expect(camposShootingParaEnviar(d)).toEqual({ 4: { foto: true } }); // ordem 4 = (azul, bebê); a ordem 3 (azul puro) não é tocada
  });
  it("item NOVO (sem alvo) → [] (sem CQ; o engine decide o aviso); planilha sem shooting → []", async () => {
    const e = await analisar(base(cadComCq));
    expect(compararShootingDaEntidade(e, undefined)).toEqual([]);
    const semSh = agregar(produtoDescriptor, [row({ ref: "PRVE00000012" })], mapsCores).entidades[0];
    expect(compararShootingDaEntidade(semSh, e.itensCitados![0])).toEqual([]);
  });
  it("o shooting NÃO vai ao `_cabecalho` da RPC do produto", async () => {
    const e = await analisar(base(cadComCq));
    const chamadas: ChamadaRpc[] = [];
    await produtoDescriptor.rpc(fakeSbTabelas({}, { chamadas }), e);
    const cab = JSON.stringify(chamadas[0].args._cabecalho);
    expect(cab).not.toMatch(/shooting|foto":/i);
  });
});
