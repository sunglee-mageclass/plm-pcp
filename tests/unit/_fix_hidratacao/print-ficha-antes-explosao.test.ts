// @vitest-environment happy-dom
// Ficha Técnica ANTES de "Enviar à Explosão" (Parte 2). Quando a leitura `ft-cad` volta com SUCESSO e `null` (o modelo ainda não tem linha em `cad`),
// `useFichaData` monta a ficha do CADASTRO do produto (BOM salvo): Tecido 1 rotula a grade, tecidos/forros/entretelas com consumo do BOM e as
// colunas de corte em "—", aviamentos/insumos do BOM com a conta que o servidor grava (montarCadPayload: round4), composição/lavagem do BOM.
//   - "Qtd a Enviar" das linhas que vêm do BOM sai em BRANCO (decisão do dono 11/12: quem decide o que sai é a Explosão; 18/dez, T16: vazio ≠ 0); a planejada segue calculada;
//   - COM linha em `cad`: saída e leituras EXATAMENTE como antes (interno com listas vazias no CAD continua vazio; nenhuma leitura nova);
//   - P-57: as leituras novas entram no `isReady`/erro; falha na `ft-cad` NUNCA vira "sem CAD"; nada imprime sozinho depois de recuperar;
//   - montagem preguiçosa: `PrintFicha` montado com token=1 e dados pendentes imprime UMA vez quando chegam, e não reimprime quando o CAD nasce.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), message: vi.fn() }));
vi.mock("@/integrations/supabase/client", async () => {
  const { FAKE } = await import("./fake-supabase");
  return { supabase: FAKE.supabase };
});
vi.mock("@/hooks/useAuth", () => {
  const AUTH = {
    user: { id: "u1", email: "qa@teste" }, session: null, isAdmin: true, isSuperAdmin: false, isTenantAdmin: true, permissions: [],
    canView: () => true, canEdit: () => true, loading: false, signOut: async () => {},
  };
  return { useAuth: () => AUTH };
});
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));
vi.mock("sonner", () => ({ toast: Object.assign((..._a: unknown[]) => {}, toastMock), Toaster: () => null }));

import { act, createElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FAKE } from "./fake-supabase";
import { montar, esperar, aguardar, clicar, botaoPorTexto } from "./dom-helpers";
import { PrintFicha } from "@/components/producao/PrintFicha";
import { FichaTecnica } from "@/components/producao/FichaTecnica";
import { useFichaData, type FichaData } from "@/components/producao/cad/useFichaData";
import { fmtNum } from "@/lib/format";
import { useFichaTecnicaDoSheet } from "@/components/planejamento/planejamento-detail/useFichaTecnicaDoSheet";
import { TEXTO_FICHA_USA_O_SALVO } from "@/lib/ficha-antes-explosao";

let desmontar: (() => Promise<void>) | null = null;
const imprimir = vi.fn();
const novoQc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const texto = () => document.body.textContent ?? "";
const erroComRetry = () => toastMock.error.mock.calls.find((c) => c[1]?.action?.label === "Tentar de novo");
// "Leu o BOM" = leu os ITENS do BOM. A leitura da PERDA (`ft-bom-loss`, loss-geral T4: SEMPRE ligada, a ficha do CAD também usa) é à parte (`leuPerda`).
const leuPerda = (tabela: string) => FAKE.chamadas.some((c) => c.tabela === tabela && c.op === "select" && (c.colunas ?? "").includes("loss_percent"));
const leu = (tabela: string) => FAKE.chamadas.some((c) => c.tabela === tabela && c.op === "select" && !(c.colunas ?? "").includes("loss_percent"));
const linhasTr = () => Array.from(document.querySelectorAll("tr"));
const celulas = (tr: Element) => Array.from(tr.querySelectorAll("td")).map((td) => (td.textContent ?? "").trim());
const linhaCom = (t: string) => linhasTr().find((tr) => (tr.textContent ?? "").includes(t));

// grade: 3 variantes, total geral 70; 40|M = 20 + 10 + 10 = 40
const GRADES = [
  { modelo_id: "m1", variante_numero: 1, grades: { "38|P": 10, "40|M": 20, "42|G": 5 }, grade_total: 35 },
  { modelo_id: "m1", variante_numero: 2, grades: { "38|P": 5, "40|M": 10, "42|G": 5 }, grade_total: 20 },
  { modelo_id: "m1", variante_numero: 3, grades: { "38|P": 0, "40|M": 10, "42|G": 5 }, grade_total: 15 },
];
const VT = (ordem: number, cor: string | null, apelido: string | null) => ({
  nome_variante: null, codigo_variante: `C${ordem}`, cor: cor ? { nome: cor } : null, apelido: apelido ? { nome: apelido } : null,
});

function semear(origem: "interno" | "revenda" | "importado" = "interno", enviadoCad?: boolean | null) {
  FAKE.linhas.users = [{ id: "u1", tenant_id: "t1" }];
  // `enviado_cad` ausente = estado do card desconhecido (os testes de antes não o informam)
  FAKE.linhas.modelos = [{ id: "m1", nome: "CAMISETA", ref: "TPSM0051", tenant_id: "t1", origem, ...(enviadoCad === undefined ? {} : { enviado_cad: enviadoCad }) }];
  FAKE.linhas.modelo_grades = GRADES.map((g) => ({ ...g }));
  FAKE.linhas.etiquetas = [{ id: "e1", tenant_id: "t1", formato_tamanho: "nenhum", tamanho_vinculado: null, variantes_etiqueta: [] }];
}
/** Leituras que NÃO dependem de haver CAD (categoria do artigo e OCs vinculadas ao modelo): iguais com ou sem linha em `cad`. */
function semearComuns() {
  FAKE.linhas.modelo_tecido_oc_links = [
    { modelo_id: "m1", tipo: "tecido", numero: 1, ordem: 1, variante_tecido_id: "v1", prioridade: 1, oc_item: { ocs_tecido: { numero_pedido: "OC-77" } } },
  ];
  FAKE.linhas.artigo_categorias_tecido = [{ artigo_id: "a1", categoria_tecido_id: "c1", subcategoria_tecido_id: null }];
  FAKE.linhas.categorias_tecido = [{ id: "c1", nome: "MALHA" }];
}
/** BOM salvo do interno (o embed vem pronto: o FAKE não resolve relações): Tecido 1 (3 variantes), Forro 1 casado, Entretela 1. */
function semearBomInterno() {
  FAKE.linhas.modelo_tecidos = [
    {
      id: "mt1", modelo_id: "m1", artigo_id: "a1", numero: 1, tipo: "tecido", consumo: 1.5, loss_percent: 5, custo_previsto: 0,
      artigos: { nome: "VISCOSE LISA", composicao: "100% VISCOSE", etiqueta_lavagem_urls: ["https://x/lav1.png"], largura_estimada: 1.5, categoria_tecido_id: null },
      modelo_tecido_variantes: [
        { id: "mv1", modelo_tecido_id: "mt1", variante_tecido_id: "v1", ordem: 1, multiplicador: 1, complementa_variante_ids: null, variantes_tecido: VT(1, "OFF WHITE", "OFF WHITE") },
        { id: "mv2", modelo_tecido_id: "mt1", variante_tecido_id: "v2", ordem: 2, multiplicador: 1, complementa_variante_ids: null, variantes_tecido: VT(2, "PRETO", null) },
        { id: "mv3", modelo_tecido_id: "mt1", variante_tecido_id: "v3", ordem: 3, multiplicador: 1, complementa_variante_ids: null, variantes_tecido: VT(3, "AZUL", "MARINHO") },
      ],
    },
    {
      id: "mt2", modelo_id: "m1", artigo_id: "a2", numero: 1, tipo: "forro", consumo: 0.8, loss_percent: 0, custo_previsto: 0,
      artigos: { nome: "FORRO POLI", composicao: "100% POLIESTER", etiqueta_lavagem_urls: [], largura_estimada: 1.4, categoria_tecido_id: null },
      modelo_tecido_variantes: [
        { id: "mv4", modelo_tecido_id: "mt2", variante_tecido_id: "v9", ordem: 1, multiplicador: 1, complementa_variante_ids: ["v1"], variantes_tecido: VT(1, "BRANCO", null) },
      ],
    },
    {
      id: "mt3", modelo_id: "m1", artigo_id: "a3", numero: 1, tipo: "entretela", consumo: 0.2, loss_percent: 0, custo_previsto: 0,
      artigos: { nome: "ENTRETELA TERMO", composicao: "", etiqueta_lavagem_urls: [], largura_estimada: 1, categoria_tecido_id: null },
      modelo_tecido_variantes: [
        { id: "mv5", modelo_tecido_id: "mt3", variante_tecido_id: "v8", ordem: 1, multiplicador: 1, complementa_variante_ids: null, variantes_tecido: VT(1, "CRU", null) },
      ],
    },
  ];
  semearComuns();
  FAKE.linhas.modelo_etiquetas = [{ id: "me1", modelo_id: "m1", etiqueta_id: "e1", cor_id: null, consumo: 2, numero: 1, etiquetas: { nome: "KIT ESSENTIALS", tamanho: null }, cor: null }];
  FAKE.linhas.modelo_aviamentos = [{ id: "ma1", modelo_id: "m1", aviamento_id: "av1", numero: 1, consumo: 0.1, aviamentos: { codigo_nome: "LASTEX", preco: 2 }, variante: { cor: { nome: "BRANCO" }, apelido: null } }];
}
/** CAD que já existe (depois da Explosão): tecidos zerados como o servidor cria, listas próprias. */
function semearCad() {
  FAKE.linhas.cad = [{ id: "c1", modelo_id: "m1" }];
  FAKE.linhas.cad_tecidos = [{
    id: "ct1", cad_id: "c1", artigo_id: "a1", numero: 1, tipo: "tecido", consumo_cad: 0, loss_percent_cad: 0, custo_cad: 0, tamanho_folha: 0,
    artigos: { nome: "VISCOSE CAD", composicao: "100% CAD", etiqueta_lavagem_urls: [], largura_estimada: 1.5, categoria_tecido_id: null },
    cad_tecido_variantes: [{ id: "cv1", variante_tecido_id: "v1", ordem: 1, multiplicador: 1, quantidade_folhas: 0, metragem_planejada: 0, metragem_enviada: 0, complementa_variante_ids: null, variantes_tecido: VT(1, "OFF WHITE", "OFF WHITE") }],
  }];
  FAKE.linhas.cad_etiquetas = [{ id: "ce1", cad_id: "c1", etiqueta_id: "e1", cor_id: null, consumo: 3, quantidade_planejada: 9, quantidade_enviar: 9, enviar_por_tamanho: {}, etiquetas: { nome: "ETIQUETA CAD", tamanho: null }, cor: null }];
  FAKE.linhas.cad_aviamentos = [{ id: "ca1", cad_id: "c1", numero: 1, aviamento_id: "av9", consumo: 1, quantidade_enviar: 70, quantidade_separar: 70, aviamentos: { codigo_nome: "BOTAO CAD", preco: 1 }, variante: null }];
}

beforeEach(() => {
  FAKE.reset();
  imprimir.mockClear();
  (window as any).print = imprimir;
  Object.values(toastMock).forEach((f) => f.mockClear());
});
afterEach(async () => { await desmontar?.(); desmontar = null; document.body.innerHTML = ""; });

const provider = (qc: QueryClient, el: any) => createElement(QueryClientProvider, { client: qc }, el);
const ficha = (qc: QueryClient) => provider(qc, createElement(FichaTecnica, { modeloId: "m1" }));
const imprimirEl = (qc: QueryClient, token: number) => provider(qc, createElement(PrintFicha, { modeloId: "m1", kind: "tecnica", token }));
let ultimo: FichaData | null = null;
const Probe = ({ id }: { id: string }) => { ultimo = useFichaData(id); return null; };
const probeEl = (qc: QueryClient) => provider(qc, createElement(Probe, { id: "m1" }));

describe("FichaTecnica — interno SEM linha em cad: a ficha sai do BOM salvo", () => {
  it("grade rotulada pelo Tecido 1 do BOM ('ordem - cor - apelido'), nunca 'Variante N'", async () => {
    semear(); semearBomInterno();
    const m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => texto().includes("1 - OFF WHITE - OFF WHITE"), "rótulo do Tecido 1", 4000);
    expect(texto()).toContain("2 - PRETO");
    expect(texto()).toContain("3 - AZUL - MARINHO");
    expect(texto()).not.toContain("Variante 1");
    expect(texto()).not.toContain("Variante 2");
  });

  it("Tecido: material, categoria, OC vinculada e Cons. = consumo do BOM; as 4 colunas de corte saem '—' (não '0,00')", async () => {
    semear(); semearBomInterno();
    const m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("VISCOSE LISA"), "linha do Tecido 1", 4000);
    await aguardar(() => texto().includes("MALHA"), "categoria do tecido", 4000);
    const tecido = linhasTr().filter((tr) => (tr.textContent ?? "").includes("VISCOSE LISA"));
    expect(tecido).toHaveLength(3); // 1 por variante do Tecido 1
    const [v1, v2] = tecido.map(celulas);
    expect(v1).toEqual(["1 - OFF WHITE - OFF WHITE", "VISCOSE LISAMALHA", "OC OC-77", fmtNum(1.5), "—", "—", "—", "—"]);
    expect(v2.slice(0, 4)).toEqual(["2 - PRETO", "VISCOSE LISAMALHA", "", fmtNum(1.5)]);
    expect(v2.slice(4)).toEqual(["—", "—", "—", "—"]);
  });

  it("Forro e Entretela aparecem, com Cons. do BOM e '—' no corte; o forro mostra com quem foi casado", async () => {
    semear(); semearBomInterno();
    const m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("FORRO POLI") && !!linhaCom("ENTRETELA TERMO"), "forro e entretela", 4000);
    const forro = celulas(linhaCom("FORRO POLI")!);
    expect(forro[0]).toContain("1 - BRANCO");
    expect(forro[0]).toContain("casada com OFF WHITE");
    expect(forro.slice(3)).toEqual([fmtNum(0.8), "—", "—", "—", "—"]);
    const ent = celulas(linhaCom("ENTRETELA TERMO")!);
    expect(ent.slice(3)).toEqual([fmtNum(0.2), "—", "—", "—", "—"]);
    expect(texto()).toContain("Forro");
    expect(texto()).toContain("Entretela");
  });

  it("aviamento do BOM: planejada = consumo × grade total geral (a conta do servidor); 'Quantidade a Enviar' em BRANCO (decisão da Explosão)", async () => {
    semear(); semearBomInterno();
    const m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("LASTEX"), "aviamento do BOM", 4000);
    expect(celulas(linhaCom("LASTEX")!)).toEqual(["LASTEX", fmtNum(0.1), fmtNum(7), ""]);
  });

  it("insumo do BOM: seção Insumos com a planejada = consumo × grade total (sem vínculo) e 'Qtd a Enviar' em BRANCO", async () => {
    semear(); semearBomInterno();
    const m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("KIT ESSENTIALS"), "insumo do BOM", 4000);
    expect(texto()).toContain("Insumos");
    expect(celulas(linhaCom("KIT ESSENTIALS")!)).toEqual(["KIT ESSENTIALS", "—", "Geral", fmtNum(140), ""]);
  });

  it("insumo vinculado a 1 tamanho: UMA linha com a planejada = consumo × peças do tamanho (40|M = 40 → 80) e 'Qtd a Enviar' em BRANCO", async () => {
    semear(); semearBomInterno();
    FAKE.linhas.etiquetas = [{ id: "e1", tenant_id: "t1", formato_tamanho: "nenhum", tamanho_vinculado: "40|M", variantes_etiqueta: [] }];
    const m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("KIT ESSENTIALS"), "insumo vinculado", 4000);
    const ins = linhasTr().filter((tr) => (tr.textContent ?? "").includes("KIT ESSENTIALS"));
    expect(ins).toHaveLength(1);
    expect(celulas(ins[0])).toEqual(["KIT ESSENTIALS", "—", "M · 40", fmtNum(80), ""]);
  });

  it("insumo COM tamanho (explode pela grade): cada linha de tamanho traz a planejada e 'Qtd a Enviar' em BRANCO — não cai de volta na planejada", async () => {
    semear(); semearBomInterno();
    // formato "ambos" + variante com tamanho => NÃO é "sem tamanho": a ficha explode pela grade (38|P=15, 40|M=40, 42|G=15)
    FAKE.linhas.etiquetas = [{ id: "e1", tenant_id: "t1", formato_tamanho: "ambos", tamanho_vinculado: null, variantes_etiqueta: [{ tamanho: "40|M" }] }];
    const m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("KIT ESSENTIALS"), "insumo explodido", 4000);
    const trs = linhasTr();
    const i0 = trs.findIndex((tr) => (tr.textContent ?? "").includes("KIT ESSENTIALS"));
    const linhas = trs.slice(i0, i0 + 3).map(celulas);
    expect(linhas.map((c) => c[2])).toEqual(["P · 38", "M · 40", "G · 42"]);
    expect(linhas.map((c) => c[3])).toEqual([fmtNum(30), fmtNum(80), fmtNum(30)]); // consumo 2 × peças do tamanho
    expect(linhas.map((c) => c[4])).toEqual(["", "", ""]);
  });

  // Revisão da Parte 2, achado D: TODO tamanho que a ficha explode (`gradeTams`: célula com Number(v) > 0) sai sem número em "a enviar", mesmo quando a
  // célula é gravada como texto que não é número canônico ("1e1", " 5 ") — a coluna nunca volta à planejada (T16: sem chave gravada = em branco).
  it("insumo explodido com célula da grade em texto não canônico ('1e1', ' 5 '): o tamanho sai com 'Qtd a Enviar' em BRANCO, não com a planejada", async () => {
    semear(); semearBomInterno();
    FAKE.linhas.modelo_grades = [
      { modelo_id: "m1", variante_numero: 1, grades: { "38|P": "1e1", "40|M": 20, "42|G": " 5 " }, grade_total: 35 },
      // o tamanho só deixa de entrar no `gradeMapa` quando NENHUMA variante o traz em número canônico
      { modelo_id: "m1", variante_numero: 2, grades: { "38|P": " 5 ", "40|M": 10, "42|G": "5e0" }, grade_total: 20 },
    ];
    FAKE.linhas.etiquetas = [{ id: "e1", tenant_id: "t1", formato_tamanho: "ambos", tamanho_vinculado: null, variantes_etiqueta: [{ tamanho: "40|M" }] }];
    const m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("KIT ESSENTIALS"), "insumo explodido", 4000);
    const trs = linhasTr();
    const i0 = trs.findIndex((tr) => (tr.textContent ?? "").includes("KIT ESSENTIALS"));
    const linhas = trs.slice(i0, i0 + 3).map(celulas);
    expect(linhas.map((c) => c[2])).toEqual(["P · 38", "M · 40", "G · 42"]);
    expect(linhas.map((c) => c[3])).toEqual([fmtNum(30), fmtNum(60), fmtNum(20)]); // consumo 2 × (10+5, 20+10, 5+5)
    expect(linhas.map((c) => c[4])).toEqual(["", "", ""]);
  });

  it("composição das Observações vem dos tecidos do BOM (na ordem tecido > forro > entretela)", async () => {
    semear(); semearBomInterno();
    const m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => texto().includes("Tecido 1: 100% VISCOSE"), "composição", 4000);
    expect(texto()).toContain("Forro: 100% POLIESTER");
  });

  it("dados do hook: lavagem do artigo no tecido do BOM, cutting zerado, quantidades do interno com 4 casas, 'a enviar' vazio (null)", async () => {
    semear(); semearBomInterno();
    // 0,0149 × 70 = 1,043 (round4). Com a regra de 2 casas do comprado sairia 1,04.
    FAKE.linhas.modelo_etiquetas = [{ id: "me1", modelo_id: "m1", etiqueta_id: "e1", cor_id: null, consumo: 0.0149, numero: 1, etiquetas: { nome: "KIT", tamanho: null }, cor: null }];
    FAKE.linhas.modelo_aviamentos = [{ id: "ma1", modelo_id: "m1", aviamento_id: "av1", numero: 1, consumo: 0.0123, aviamentos: { codigo_nome: "LASTEX", preco: 2 }, variante: null }];
    const m = await montar(probeEl(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => !!ultimo?.isReady, "ficha pronta", 4000);
    expect(ultimo!.cadRow).toBeNull();
    expect(ultimo!.tecidos[0].etiqueta_lavagem_urls).toEqual(["https://x/lav1.png"]);
    expect(ultimo!.tecidos.every((t) => t.tamanho_folha === 0 && t.variantes.every((v) => v.quantidade_folhas === 0 && v.metragem_planejada === 0 && v.metragem_enviada === 0))).toBe(true);
    expect(ultimo!.etiquetas[0].quantidade_planejada).toBe(1.043);
    expect(ultimo!.etiquetas[0].quantidade_enviar).toBeNull(); // a enviar = decisão da Explosão (ninguém conferiu)
    expect(ultimo!.etiquetas[0].enviarPorTamanho).toEqual({});
    expect(ultimo!.aviamentos[0].quantidade_enviar).toBe(0.861); // planejada: 0,0123 × 70 (4 casas)
    expect(ultimo!.aviamentos[0].quantidade_separar).toBeNull(); // a enviar = decisão da Explosão (ninguém conferiu)
    expect(ultimo!.semCad).toBe(true);
  });

  it("sem linha em cad o cabeçalho e os campos do CAD saem vazios/'—' sem quebrar (nada de undefined/NaN no documento)", async () => {
    semear(); semearBomInterno();
    const m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("LASTEX"), "ficha pronta", 4000);
    expect(texto()).toContain("FICHA TÉCNICA");
    expect(texto()).toContain("TPSM0051");
    expect(texto()).not.toMatch(/undefined|NaN|null/);
    expect(texto()).toContain("Data Prevista"); // rodapé de assinatura (a data é preenchida à mão)
  });
});

describe("FichaTecnica — interno SEM cad e BOM INCOMPLETO: não quebra; 'Variante N' só onde não há dado", () => {
  it("sem nenhum tecido no BOM: grade em 'Variante N', sem tabelas de tecido, aviamentos/insumos do BOM saem", async () => {
    semear(); semearBomInterno();
    FAKE.linhas.modelo_tecidos = [];
    const m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("LASTEX"), "ficha pronta", 4000);
    expect(texto()).toContain("Variante 1");
    expect(texto()).toContain("Variante 2");
    expect(texto()).toContain("Variante 3");
    expect(texto()).toContain("KIT ESSENTIALS");
  });

  it("variante do Tecido 1 sem cor nem apelido: rótulo = só a ordem (como no CAD); a variante que o BOM não tem fica 'Variante N'", async () => {
    semear(); semearBomInterno();
    (FAKE.linhas.modelo_tecidos[0] as any).modelo_tecido_variantes = [
      { id: "mv1", modelo_tecido_id: "mt1", variante_tecido_id: "v1", ordem: 1, multiplicador: 1, complementa_variante_ids: null, variantes_tecido: VT(1, null, null) },
      { id: "mv2", modelo_tecido_id: "mt1", variante_tecido_id: "v2", ordem: 2, multiplicador: 1, complementa_variante_ids: null, variantes_tecido: VT(2, "PRETO", null) },
    ];
    const m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("LASTEX"), "ficha pronta", 4000);
    // linhas da tabela de GRADE (as do material têm o nome do tecido)
    const grade = linhasTr().filter((tr) => celulas(tr).length === 8 && !(tr.textContent ?? "").includes("VISCOSE") && /Variante 3|^2 - PRETO/.test(celulas(tr)[0] ?? ""));
    expect(grade.map((tr) => celulas(tr)[0])).toEqual(["2 - PRETO", "Variante 3"]);
    expect(celulas(linhasTr().find((tr) => celulas(tr)[0] === "1")!)[0]).toBe("1"); // sem cor/apelido: só a ordem
  });

  it("sem grade no modelo: não quebra (quantidades 0), tecido sem variantes não vira linha", async () => {
    semear(); semearBomInterno();
    FAKE.linhas.modelo_grades = [];
    (FAKE.linhas.modelo_tecidos[0] as any).modelo_tecido_variantes = [];
    (FAKE.linhas.modelo_tecidos[0] as any).artigo_id = null;
    (FAKE.linhas.modelo_tecidos[0] as any).artigos = null;
    const m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("LASTEX"), "ficha pronta", 4000);
    expect(celulas(linhaCom("LASTEX")!)).toEqual(["LASTEX", fmtNum(0.1), fmtNum(0), ""]);
    expect(texto()).not.toMatch(/undefined|NaN/);
  });
});

describe("FichaTecnica — interno COM linha em cad: EXATAMENTE como antes", () => {
  it("lê o CAD, ignora o BOM e NENHUMA leitura nova (tecidos/insumos/aviamentos do BOM, produtos espelho)", async () => {
    semear(); semearBomInterno(); semearCad();
    const m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("ETIQUETA CAD") && !!linhaCom("BOTAO CAD") && !!linhaCom("VISCOSE CAD"), "linhas do CAD", 4000);
    await esperar(300);
    for (const t of ["modelo_tecidos", "modelo_tecido_variantes", "modelo_etiquetas", "modelo_aviamentos", "produtos_acabados", "produtos_importados"]) expect(leu(t), t).toBe(false);
    // a PERDA do BOM é lida sempre (loss-geral T4), à parte dos itens do BOM; sem linha no BOM para o par, a planejada do CAD sai como gravada (fator 1)
    for (const t of ["modelo_etiquetas", "modelo_aviamentos"]) expect(leuPerda(t), t).toBe(true);
    expect(texto()).not.toContain("VISCOSE LISA");
    expect(texto()).not.toContain("KIT ESSENTIALS");
    // listas do CAD: o valor GRAVADO (planejada 210 = consumo 3 × total 70; "a enviar" do insumo 9 e do aviamento 70) — a regra do BRANCO é SÓ do BOM
    expect(celulas(linhaCom("ETIQUETA CAD")!)).toEqual(["ETIQUETA CAD", "—", "Geral", fmtNum(210), fmtNum(9)]);
    expect(celulas(linhaCom("BOTAO CAD")!)).toEqual(["BOTAO CAD", fmtNum(1), fmtNum(70), fmtNum(70)]);
    // tecidos do CAD (zerados como o servidor cria) seguem saindo '0,00' — o '—' é SÓ de quem não tem CAD
    expect(celulas(linhaCom("VISCOSE CAD")!).slice(3)).toEqual([fmtNum(0), fmtNum(0), fmtNum(0), fmtNum(0), fmtNum(0)]);
  });

  it("a saída é IDÊNTICA, byte a byte, com o BOM salvo ou sem ele (o BOM não influencia quem já tem CAD)", async () => {
    semear(); semearComuns(); semearCad();
    let m = await montar(ficha(novoQc()));
    await aguardar(() => !!linhaCom("BOTAO CAD"), "ficha sem BOM", 4000);
    await esperar(200);
    const semBom = document.body.innerHTML;
    await m.desmontar();

    FAKE.reset();
    semear(); semearBomInterno(); semearCad();
    m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("BOTAO CAD"), "ficha com BOM", 4000);
    await esperar(200);
    const comBom = document.body.innerHTML;
    // mostra o PRIMEIRO trecho que difere (em vez de despejar as duas páginas inteiras)
    const i = [...semBom].findIndex((c, k) => c !== comBom[k]);
    expect(i < 0 && semBom.length === comBom.length ? "igual" : `difere em ${i}: «${semBom.slice(Math.max(0, i - 80), i + 120)}» × «${comBom.slice(Math.max(0, i - 80), i + 120)}»`).toBe("igual");
    // e a página é a do CAD (não a do BOM): nada do BOM nela
    expect(semBom).toContain("VISCOSE CAD");
  });

  it("interno COM cad e listas do CAD vazias: continua vazio (o BOM NÃO é fallback do interno)", async () => {
    semear(); semearBomInterno(); semearCad();
    FAKE.linhas.cad_etiquetas = []; FAKE.linhas.cad_aviamentos = [];
    const m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("VISCOSE CAD"), "CAD", 4000);
    await esperar(300);
    expect(texto()).not.toContain("KIT ESSENTIALS");
    expect(texto()).not.toContain("LASTEX");
    expect(leu("modelo_etiquetas")).toBe(false);
    expect(leu("modelo_aviamentos")).toBe(false);
  });

  it("depois da Explosão (o CAD nasce e as leituras ft-* são invalidadas): a ficha passa a ler o CAD", async () => {
    semear(); semearBomInterno();
    const qc = novoQc();
    const m = await montar(ficha(qc));
    desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("VISCOSE LISA"), "ficha do BOM", 4000);
    semearCad();
    await act(async () => { await qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("ft-") }); });
    await aguardar(() => !!linhaCom("VISCOSE CAD") && !!linhaCom("BOTAO CAD"), "ficha do CAD", 4000);
    expect(texto()).not.toContain("VISCOSE LISA");
    expect(texto()).not.toContain("KIT ESSENTIALS");
    expect(celulas(linhaCom("VISCOSE CAD")!).slice(4)).toEqual([fmtNum(0), fmtNum(0), fmtNum(0), fmtNum(0)]);
  });
});

describe("FichaTecnica — comprado SEM cad (como já estava + a leitura de tecidos do BOM, que costuma vir vazia)", () => {
  it("grade pelos produto espelho, insumos/aviamentos do BOM com 2 casas (regra do recebimento)", async () => {
    semear("revenda"); semearBomInterno();
    FAKE.linhas.modelo_tecidos = [];
    FAKE.linhas.modelo_etiquetas = [{ id: "me1", modelo_id: "m1", etiqueta_id: "e1", cor_id: null, consumo: 0.0149, numero: 1, etiquetas: { nome: "KIT", tamanho: null }, cor: null }];
    FAKE.linhas.produtos_acabados = [{ id: "pa1", modelo_id: "m1", variantes: [{ ordem: 1, cor: { nome: "OFF WHITE" }, apelido: { nome: "OFF WHITE" } }] }];
    const m = await montar(probeEl(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => !!ultimo?.isReady, "ficha pronta", 4000);
    expect(ultimo!.labelByNumero[1]).toBe("1 - OFF WHITE - OFF WHITE");
    expect(ultimo!.etiquetas[0].quantidade_planejada).toBe(1.04); // 2 casas (comprado) — NÃO 1,043
    expect(ultimo!.etiquetas[0].quantidade_enviar).toBeNull();
    expect(leu("modelo_tecidos")).toBe(true);
  });
});

describe("P-57 — leituras novas (interno sem cad) e a falha da ft-cad", () => {
  // Cada leitura SEGURADA: nada imprime (passado o piso de 400 ms) e, ao soltar, imprime exatamente 1×.
  for (const tabela of ["modelo_tecidos", "modelo_etiquetas", "modelo_aviamentos"]) {
    it(`[${tabela}] segurada => não imprime; solta => imprime 1×`, async () => {
      semear(); semearBomInterno();
      const soltar = FAKE.segurar(tabela);
      const m = await montar(imprimirEl(novoQc(), 1));
      desmontar = m.desmontar;
      await esperar(1200);
      expect(imprimir).not.toHaveBeenCalled();
      soltar();
      await aguardar(() => imprimir.mock.calls.length >= 1, "impressão depois de soltar a leitura", 6000);
      await esperar(600);
      expect(imprimir).toHaveBeenCalledTimes(1);
    });
  }

  // retry:1 nas leituras novas = 2 tentativas. `modelo_etiquetas`/`modelo_aviamentos` são lidas por 2 queries (os itens do BOM e a PERDA, loss-geral T4),
  // cada uma com 2 tentativas = 4 leituras da tabela; `modelo_tecidos` só pelos itens.
  for (const tabela of ["modelo_tecidos", "modelo_etiquetas", "modelo_aviamentos"]) {
    it(`falha em [${tabela}]: aviso 'Tentar de novo' + sem imprimir; recupera sem imprimir sozinho; novo clique imprime`, async () => {
      semear(); semearBomInterno();
      FAKE.falhar(tabela, tabela === "modelo_tecidos" ? 2 : 4);
      const qc = novoQc();
      const m = await montar(imprimirEl(qc, 1));
      desmontar = m.desmontar;
      await aguardar(() => !!erroComRetry(), "toast de erro com Tentar de novo", 8000);
      expect(imprimir).not.toHaveBeenCalled();
      await act(async () => { erroComRetry()![1].action.onClick(); });
      await esperar(1200);
      expect(imprimir).not.toHaveBeenCalled();
      await act(async () => { m.root.render(imprimirEl(qc, 2)); });
      await aguardar(() => imprimir.mock.calls.length === 1, "impressão no novo clique", 6000);
    });
  }

  it("falha na ft-cad NUNCA vira 'sem CAD': o BOM nem é lido, avisa, e ao recuperar (CAD null) imprime SÓ no novo clique", async () => {
    semear(); semearBomInterno();
    FAKE.falhar("cad", 1);
    const qc = novoQc();
    const m = await montar(imprimirEl(qc, 1));
    desmontar = m.desmontar;
    await aguardar(() => !!erroComRetry(), "toast de erro", 6000);
    expect(leu("modelo_tecidos")).toBe(false);
    expect(leu("modelo_etiquetas")).toBe(false);
    expect(leu("modelo_aviamentos")).toBe(false);
    expect(imprimir).not.toHaveBeenCalled();
    await act(async () => { erroComRetry()![1].action.onClick(); });
    await aguardar(() => leu("modelo_tecidos"), "agora SIM lê o BOM (CAD voltou null)", 4000);
    await esperar(1200);
    expect(imprimir).not.toHaveBeenCalled();
    await act(async () => { m.root.render(imprimirEl(qc, 2)); });
    await aguardar(() => imprimir.mock.calls.length === 1, "impressão no novo clique", 6000);
  });

  it("a ft-cad ainda carregando (segurada) não imprime nem lê o BOM; solta => lê o BOM e imprime 1×", async () => {
    semear(); semearBomInterno();
    const soltar = FAKE.segurar("cad");
    const m = await montar(imprimirEl(novoQc(), 1));
    desmontar = m.desmontar;
    await esperar(1200);
    expect(imprimir).not.toHaveBeenCalled();
    expect(leu("modelo_tecidos")).toBe(false);
    soltar();
    await aguardar(() => imprimir.mock.calls.length >= 1, "impressão", 6000);
    await esperar(600);
    expect(imprimir).toHaveBeenCalledTimes(1);
  });
});

describe("PrintFicha — montagem preguiçosa (1º clique) e o CAD que nasce com a ficha aberta", () => {
  it("montado já com token=1 e dados pendentes: não imprime enquanto espera; ao chegar, imprime UMA vez (o pedido não se perde na montagem)", async () => {
    semear(); semearBomInterno();
    const soltar = FAKE.segurar("modelo_tecidos");
    const m = await montar(imprimirEl(novoQc(), 1));
    desmontar = m.desmontar;
    await esperar(1000);
    expect(imprimir).not.toHaveBeenCalled();
    soltar();
    await aguardar(() => imprimir.mock.calls.length === 1, "impressão do 1º clique", 6000);
    await esperar(800);
    expect(imprimir).toHaveBeenCalledTimes(1);
  });

  it("o CAD nasce (Enviar à Explosão com o Sheet aberto): as leituras trocam, o token não => NÃO reimprime", async () => {
    semear(); semearBomInterno();
    const qc = novoQc();
    const m = await montar(imprimirEl(qc, 1));
    desmontar = m.desmontar;
    await aguardar(() => imprimir.mock.calls.length === 1, "1ª impressão", 6000);
    semearCad();
    await act(async () => { await qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("ft-") }); });
    await aguardar(() => leu("cad_tecidos"), "passou a ler o CAD", 4000);
    await esperar(1500);
    expect(imprimir).toHaveBeenCalledTimes(1);
  });

  it("montado sem clique (token=0): nada imprime; o 1º clique (token=1) imprime 1×; o 2º clique imprime de novo", async () => {
    semear(); semearBomInterno();
    const qc = novoQc();
    const m = await montar(imprimirEl(qc, 0));
    desmontar = m.desmontar;
    await esperar(1000);
    expect(imprimir).not.toHaveBeenCalled();
    await act(async () => { m.root.render(imprimirEl(qc, 1)); });
    await aguardar(() => imprimir.mock.calls.length === 1, "1º clique", 6000);
    await esperar(600);
    expect(imprimir).toHaveBeenCalledTimes(1);
    await act(async () => { m.root.render(imprimirEl(qc, 2)); });
    await aguardar(() => imprimir.mock.calls.length === 2, "2º clique", 6000);
  });
});

// Card interno COM linha em `cad` criada pelo Salvar do Sheet (Ordem de Criação enviada), ainda NÃO enviado à Explosão: a ficha lê o CAD, mas a enviar sai em BRANCO.
describe("interno COM CAD e enviado_cad = false: 'Qtd a Enviar' em BRANCO; planejada e colunas de corte seguem as do CAD", () => {
  // CAD "do Sheet": consumo, folha, folhas e metragens digitados na seção CAD; insumo e aviamento com a enviar gravado (= planejada)
  function semearCadDoSheet(enviadoCad: boolean | null | undefined, origem: "interno" | "revenda" = "interno") {
    semear(origem, enviadoCad); semearComuns(); semearCad();
    (FAKE.linhas.cad_tecidos[0] as any).consumo_cad = 1.2;
    (FAKE.linhas.cad_tecidos[0] as any).tamanho_folha = 2.5;
    Object.assign((FAKE.linhas.cad_tecidos[0] as any).cad_tecido_variantes[0], { quantidade_folhas: 4, metragem_planejada: 12.5, metragem_enviada: 3 });
  }
  const lido = () => Array.from(new Set(FAKE.chamadas.filter((c) => c.op === "select").map((c) => c.tabela))).sort();

  it("insumo e aviamento: a enviar em BRANCO (nem o 9/70 gravado, nem 0); planejada = a do CAD (insumo: consumo × grade; aviamento: quantidade_enviar gravada)", async () => {
    semearCadDoSheet(false);
    const m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("ETIQUETA CAD") && !!linhaCom("BOTAO CAD"), "listas do CAD", 4000);
    expect(celulas(linhaCom("ETIQUETA CAD")!)).toEqual(["ETIQUETA CAD", "—", "Geral", fmtNum(210), ""]);
    expect(celulas(linhaCom("BOTAO CAD")!)).toEqual(["BOTAO CAD", fmtNum(1), fmtNum(70), ""]);
  });

  it("colunas de corte do Tecido = as do CAD (não '—'), o resto do regime COM CAD igual", async () => {
    semearCadDoSheet(false);
    const m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("VISCOSE CAD"), "tecido do CAD", 4000);
    expect(celulas(linhaCom("VISCOSE CAD")!).slice(3)).toEqual([fmtNum(1.2), fmtNum(12.5), fmtNum(4), fmtNum(2.5), fmtNum(3)]);
    expect(texto()).toContain("Tecido 1: 100% CAD");
  });

  it("insumo que explode pela grade: cada tamanho sai com a enviar em BRANCO (o enviar_por_tamanho gravado no CAD não aparece)", async () => {
    semearCadDoSheet(false);
    FAKE.linhas.etiquetas = [{ id: "e1", tenant_id: "t1", formato_tamanho: "ambos", tamanho_vinculado: null, variantes_etiqueta: [{ tamanho: "40|M" }] }];
    (FAKE.linhas.cad_etiquetas[0] as any).enviar_por_tamanho = { "38|P": 6, "40|M": 7, "42|G": 8 };
    const m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("ETIQUETA CAD"), "insumo explodido", 4000);
    const trs = linhasTr();
    const i0 = trs.findIndex((tr) => (tr.textContent ?? "").includes("ETIQUETA CAD"));
    const linhas = trs.slice(i0, i0 + 3).map(celulas);
    expect(linhas.map((c) => c[3])).toEqual([fmtNum(45), fmtNum(120), fmtNum(45)]); // consumo 3 × peças do tamanho
    expect(linhas.map((c) => c[4])).toEqual(["", "", ""]);
  });

  it("insumo vinculado a 1 tamanho: UMA linha com a enviar em BRANCO", async () => {
    semearCadDoSheet(false);
    FAKE.linhas.etiquetas = [{ id: "e1", tenant_id: "t1", formato_tamanho: "nenhum", tamanho_vinculado: "40|M", variantes_etiqueta: [] }];
    const m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("ETIQUETA CAD"), "insumo vinculado", 4000);
    expect(celulas(linhaCom("ETIQUETA CAD")!)).toEqual(["ETIQUETA CAD", "—", "M · 40", fmtNum(120), ""]);
  });

  it("enviado_cad = null (legado, default false) conta como não enviado", async () => {
    semearCadDoSheet(null);
    const m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("ETIQUETA CAD"), "listas do CAD", 4000);
    expect(celulas(linhaCom("ETIQUETA CAD")!)[4]).toBe("");
    expect(celulas(linhaCom("BOTAO CAD")!)[3]).toBe("");
  });

  it("dados do hook: planejada do CAD preservada (insumo 9, aviamento 70), a enviar VAZIO (null), enviar_por_tamanho sem chave", async () => {
    semearCadDoSheet(false);
    const m = await montar(probeEl(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => !!ultimo?.isReady, "ficha pronta", 4000);
    expect(ultimo!.semCad).toBe(false);
    expect(ultimo!.etiquetas[0]).toMatchObject({ quantidade_planejada: 9, quantidade_enviar: null, enviarPorTamanho: {} });
    expect(ultimo!.aviamentos[0]).toMatchObject({ quantidade_enviar: 70, quantidade_separar: null });
  });

  it("enviado_cad = true: NADA muda — o gravado (insumo 9, aviamento 70/70) e a saída é idêntica à de antes (estado do card desconhecido)", async () => {
    semearCadDoSheet(true);
    let m = await montar(ficha(novoQc()));
    await aguardar(() => !!linhaCom("ETIQUETA CAD") && !!linhaCom("BOTAO CAD"), "listas do CAD", 4000);
    await esperar(200);
    expect(celulas(linhaCom("ETIQUETA CAD")!)).toEqual(["ETIQUETA CAD", "—", "Geral", fmtNum(210), fmtNum(9)]);
    expect(celulas(linhaCom("BOTAO CAD")!)).toEqual(["BOTAO CAD", fmtNum(1), fmtNum(70), fmtNum(70)]);
    const enviado = document.body.innerHTML;
    const lidoEnviado = lido();
    await m.desmontar();

    FAKE.reset();
    semearCadDoSheet(undefined); // como era antes: o select não trazia enviado_cad
    m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("ETIQUETA CAD") && !!linhaCom("BOTAO CAD"), "listas do CAD", 4000);
    await esperar(200);
    expect(document.body.innerHTML).toBe(enviado);
    expect(lido()).toEqual(lidoEnviado); // nenhuma consulta nova por causa do enviado_cad
  });

  it("nenhuma consulta nova com enviado_cad = false (o campo vem do ft-modelo, já lido): mesmas tabelas do card enviado, sem BOM", async () => {
    semearCadDoSheet(true);
    let m = await montar(ficha(novoQc()));
    await aguardar(() => !!linhaCom("BOTAO CAD"), "ficha enviada", 4000);
    await esperar(200);
    const lidoEnviado = lido();
    await m.desmontar();
    FAKE.reset();
    semearCadDoSheet(false);
    m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("BOTAO CAD"), "ficha não enviada", 4000);
    await esperar(200);
    expect(lido()).toEqual(lidoEnviado);
    for (const t of ["modelo_tecidos", "modelo_etiquetas", "modelo_aviamentos"]) expect(leu(t), t).toBe(false);
  });

  // Revisão da Parte 2, achado A: "Devolver ao Desenvolvimento" desfaz só `enviado_cad`; o CAD fica, com `enviado_corte = true` e o "a enviar" que já baixou o estoque.
  it("card DEVOLVIDO ao Desenvolvimento depois de cortado (enviado_cad = false, cad.enviado_corte = true): o 'a enviar' do CAD NÃO é esvaziado — igual a PCP › Serviços", async () => {
    semearCadDoSheet(false);
    (FAKE.linhas.cad[0] as any).enviado_corte = true;
    const m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("ETIQUETA CAD") && !!linhaCom("BOTAO CAD"), "listas do CAD", 4000);
    expect(celulas(linhaCom("ETIQUETA CAD")!)).toEqual(["ETIQUETA CAD", "—", "Geral", fmtNum(210), fmtNum(9)]);
    expect(celulas(linhaCom("BOTAO CAD")!)).toEqual(["BOTAO CAD", fmtNum(1), fmtNum(70), fmtNum(70)]);
  });

  it("o mesmo card devolvido: a saída é IDÊNTICA à do card enviado (enviado_cad = true) com o mesmo CAD", async () => {
    semearCadDoSheet(false);
    (FAKE.linhas.cad[0] as any).enviado_corte = true;
    let m = await montar(ficha(novoQc()));
    await aguardar(() => !!linhaCom("BOTAO CAD"), "devolvido", 4000);
    await esperar(200);
    const devolvido = document.body.innerHTML;
    await m.desmontar();
    FAKE.reset();
    semearCadDoSheet(true);
    (FAKE.linhas.cad[0] as any).enviado_corte = true;
    m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("BOTAO CAD"), "enviado", 4000);
    await esperar(200);
    expect(document.body.innerHTML).toBe(devolvido);
  });

  it("comprado (revenda) com CAD e enviado_cad = false: lista do CAD intacta — PCP › Serviços lista revenda sem enviado_cad e não pode mudar", async () => {
    semearCadDoSheet(false, "revenda");
    FAKE.linhas.produtos_acabados = [{ id: "pa1", modelo_id: "m1", variantes: [{ ordem: 1, cor: { nome: "OFF WHITE" }, apelido: null }] }];
    const m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("ETIQUETA CAD") && !!linhaCom("BOTAO CAD"), "listas do CAD", 4000);
    expect(celulas(linhaCom("ETIQUETA CAD")!)[4]).toBe(fmtNum(9));
    expect(celulas(linhaCom("BOTAO CAD")!)[3]).toBe(fmtNum(70));
  });
});

// O menu ⋯ do Sheet, com o hook REAL e o PrintFicha REAL (o PlanejamentoDetail só liga isto ao `dirty`/`enviado_cad` dele — ver ficha-antes-explosao-fonte.test.ts).
const MenuSheet = ({ enviadoCad, dirty, isEdit = true, pendente }: { enviadoCad: boolean; dirty: boolean; isEdit?: boolean; pendente?: () => boolean }) => {
  const f = useFichaTecnicaDoSheet({ isEdit, modeloId: isEdit ? "m1" : null, enviadoCad, dirty, pendenteDeGravar: pendente });
  return createElement("div", null,
    f.aoClicar ? createElement("button", { onClick: f.aoClicar }, "Ficha Técnica") : null,
    f.montar ? createElement(PrintFicha, { modeloId: "m1", kind: "tecnica", token: f.token }) : null);
};
const sheetEl = (qc: QueryClient, p: { enviadoCad: boolean; dirty: boolean; isEdit?: boolean; pendente?: () => boolean }) => provider(qc, createElement(MenuSheet, p));
const clicaFicha = () => clicar(botaoPorTexto("Ficha Técnica")!);
const leituraDaFicha = () => ["modelos", "cad", "modelo_grades", "modelo_tecidos", "modelo_etiquetas", "modelo_aviamentos", "cad_tecidos"].some(leu);

describe("Sheet — item 'Ficha Técnica' do menu ⋯ antes da Explosão (hook real + PrintFicha real)", () => {
  it("card SALVO e ainda não enviado: o item existe; abrir o Sheet NÃO dispara nenhuma leitura da ficha (nem monta o documento)", async () => {
    semear(); semearBomInterno();
    const m = await montar(sheetEl(novoQc(), { enviadoCad: false, dirty: false }));
    desmontar = m.desmontar;
    await esperar(600);
    expect(botaoPorTexto("Ficha Técnica")).not.toBeNull();
    expect(leituraDaFicha()).toBe(false);
    expect(document.querySelector(".print-area")).toBeNull();
    expect(imprimir).not.toHaveBeenCalled();
  });

  it("card novo (sem id): continua SEM o item", async () => {
    semear();
    const m = await montar(sheetEl(novoQc(), { enviadoCad: false, dirty: false, isEdit: false }));
    desmontar = m.desmontar;
    expect(botaoPorTexto("Ficha Técnica")).toBeNull();
  });

  it("com alteração NÃO salva: o clique avisa, NÃO imprime, NÃO lê nada e NÃO monta a ficha", async () => {
    semear(); semearBomInterno();
    const m = await montar(sheetEl(novoQc(), { enviadoCad: false, dirty: true }));
    desmontar = m.desmontar;
    await clicaFicha();
    await esperar(1000);
    expect(toastMock.info).toHaveBeenCalledTimes(1);
    expect(toastMock.info).toHaveBeenCalledWith(TEXTO_FICHA_USA_O_SALVO);
    expect(imprimir).not.toHaveBeenCalled();
    expect(leituraDaFicha()).toBe(false);
    expect(document.querySelector(".print-area")).toBeNull();
  });

  // Revisão da Parte 2, achado C: o pré-preenchimento do "Tecido Planejado" (BOM vazio no servidor) marca `prefillPendenteRef` SEM tocar a ficha — o selo
  // "não salvo" fica apagado, mas o próximo Salvar GRAVA esses tecidos. `ficha.save.bomPrefillPendente()` cobre (lido NO CLIQUE, não no render; M1: não `bomPendenteDeGravar`, ver `ficha-gate-prefill.test.ts`).
  it("BOM com gravação pendente (pré-preenchimento do Tecido Planejado) conta como não salvo, mesmo com o `dirty` apagado: avisa e não imprime", async () => {
    semear(); semearBomInterno();
    let pendente = true;
    const m = await montar(sheetEl(novoQc(), { enviadoCad: false, dirty: false, pendente: () => pendente }));
    desmontar = m.desmontar;
    await clicaFicha();
    await esperar(800);
    expect(toastMock.info).toHaveBeenCalledWith(TEXTO_FICHA_USA_O_SALVO);
    expect(imprimir).not.toHaveBeenCalled();
    expect(leituraDaFicha()).toBe(false);
    pendente = false; // o Salvar gravou: o MESMO handler (sem novo render) já enxerga
    await clicaFicha();
    await aguardar(() => imprimir.mock.calls.length === 1, "imprime depois de salvar", 6000);
  });

  it("card já enviado: a gravação pendente não bloqueia (depois da Explosão nada muda)", async () => {
    semear(); semearBomInterno(); semearCad();
    const m = await montar(sheetEl(novoQc(), { enviadoCad: true, dirty: false, pendente: () => true }));
    desmontar = m.desmontar;
    await clicaFicha();
    await aguardar(() => imprimir.mock.calls.length === 1, "impressão", 6000);
    expect(toastMock.info).not.toHaveBeenCalled();
  });

  it("salvou logo depois (dirty some): o clique imprime — o 1º clique lazy imprime UMA vez (nem 0, nem 2) e o 2º imprime de novo", async () => {
    semear(); semearBomInterno();
    const qc = novoQc();
    const m = await montar(sheetEl(qc, { enviadoCad: false, dirty: true }));
    desmontar = m.desmontar;
    await clicaFicha(); // bloqueado
    expect(imprimir).not.toHaveBeenCalled();
    await act(async () => { m.root.render(sheetEl(qc, { enviadoCad: false, dirty: false })); }); // Salvar concluído
    await clicaFicha();
    await aguardar(() => imprimir.mock.calls.length === 1, "1º clique imprime", 6000);
    await esperar(900);
    expect(imprimir).toHaveBeenCalledTimes(1);
    expect(leu("modelo_tecidos")).toBe(true); // a ficha leu o BOM salvo
    await clicaFicha();
    await aguardar(() => imprimir.mock.calls.length === 2, "2º clique imprime de novo", 6000);
    await esperar(600);
    expect(imprimir).toHaveBeenCalledTimes(2);
  });

  it("card JÁ enviado: nada muda — a ficha já está montada (lê o CAD) e o clique imprime mesmo com alteração não salva, sem aviso", async () => {
    semear(); semearBomInterno(); semearCad();
    const m = await montar(sheetEl(novoQc(), { enviadoCad: true, dirty: true }));
    desmontar = m.desmontar;
    await aguardar(() => leu("cad_tecidos"), "ficha montada lendo o CAD", 4000);
    expect(imprimir).not.toHaveBeenCalled();
    await clicaFicha();
    await aguardar(() => imprimir.mock.calls.length === 1, "impressão", 6000);
    expect(toastMock.info).not.toHaveBeenCalled();
    expect(leu("modelo_tecidos")).toBe(false);
  });

  it("Enviar à Explosão com o Sheet aberto: enviado_cad vira true e o CAD nasce — a ficha troca de fonte e NÃO reimprime", async () => {
    semear(); semearBomInterno();
    const qc = novoQc();
    const m = await montar(sheetEl(qc, { enviadoCad: false, dirty: false }));
    desmontar = m.desmontar;
    await clicaFicha();
    await aguardar(() => imprimir.mock.calls.length === 1, "1ª impressão", 6000);
    semearCad();
    await act(async () => { m.root.render(sheetEl(qc, { enviadoCad: true, dirty: false })); });
    await act(async () => { await qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("ft-") }); });
    await aguardar(() => leu("cad_tecidos"), "passou a ler o CAD", 4000);
    await esperar(1500);
    expect(imprimir).toHaveBeenCalledTimes(1);
  });
});
