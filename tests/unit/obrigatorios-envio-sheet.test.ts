/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a, Task 9, turno 4, item C) — o "Enviar à Explosão" do Sheet: a lista "Para enviar, falta" ganha os campos obrigatórios do ENVIO.
 * A conta é AO VIVO (pelo rascunho, não pela `cond` salva): o Enviar salva primeiro, e as pendências desabilitam o botão — contar pela `cond` salva travaria quem acabou de preencher o campo.
 *   • `faltamAoVivoNoCard(ctx, "envio", montar)`: só com "Exigir também ao enviar" ligado; null = não decide (o banco decide);
 *   • `pendenciasEnvioExplosao({ obrigFaltando })`: uma pendência por chave, `{ label, obrigKey }`, sem repetir a que a lista já traz;
 *   • `useEnviarExplosao`: a recusa `obrigatorios_faltando_envio` do banco invalida as condições (a lista "Para enviar, falta" aparece) e o toast é o de `mensagemErro`.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { emptyDraft, type Draft } from "@/components/planejamento/modelo-shared";
import { montarHeaderDoSalvar } from "@/components/planejamento/planejamento-detail/helpers";
import {
  entradaDoSalvar, faltamAoVivoNoCard, rotuloDaChave, type ContextoObrig,
} from "@/components/planejamento/planejamento-detail/ficha/obrigatorios-ficha";
import { pendenciasEnvioExplosao } from "@/components/planejamento/planejamento-detail/ficha/envio-explosao";
import { lerKanbanAutoConfig } from "@/lib/kanban-auto";
import { lerObrigConfig } from "@/lib/obrigatorios/regra";
import type { EstadoBom } from "@/components/planejamento/planejamento-detail/ficha/ficha-calc";

const ROOT = path.resolve(__dirname, "../..");
const ler = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const FLUXO = ["a", "b", "c", "d", "e"];
const kanban = () => lerKanbanAutoConfig({
  kanban_automatico: false, status_kanban: FLUXO.map((k) => ({ key: k, label: k })), kanban_requisitos: {}, kanban_requisitos_excecoes: {}, revenda_kanban_colunas: [], revenda_kanban_requisitos: {},
});
const obrig = (colunas: Record<string, string>, exigeEnvio: boolean) => lerObrigConfig({ obrig_colunas: { proprio: colunas, comprado: {} }, obrig_exige_envio: exigeEnvio }, Object.keys(colunas));
const ctx = (o: Partial<ContextoObrig> = {}, exigeEnvio = true): ContextoObrig => ({
  pronto: true, erro: false, cfg: obrig({ ncm_preenchido: "c", categoria_definida: "c" }, exigeEnvio), kanbanCfg: kanban(), cond: { ncm_preenchido: false, categoria_definida: false }, condProntas: true,
  modelo: { origem: "interno", status_desenvolvimento: "c", status_planejamento: null, ordem_criacao_enviada: true, lancado: false },
  ...o,
});

const ESTADO0 = { blocks: [], aviamentos: [], etiquetas: [], grades: [] } as unknown as EstadoBom;
const snap = JSON.stringify({ blocks: [], aviamentos: [], etiquetas: [], grades: [] });
const base = (o: Partial<Draft> = {}): Draft => ({ ...emptyDraft(), nome: "Vestido", ...o });
const OPCOES = { podeEditarDev: true, refEditavel: false, podeEditarPlanejamento: true, origemComprada: false, editaVarejo: true, editaAtacado: true };
/** A montagem da entrada como a tela faz: o rascunho `d` contra o card salvo `b`. */
const montarCom = (b: Draft, d: Draft) => (exigidos: string[], condSalva: Record<string, boolean>) => entradaDoSalvar({
  exigidos, condSalva, header: montarHeaderDoSalvar(d, OPCOES), base: b as unknown as Record<string, unknown>,
  bom: { gravar: true, snapshot: snap, snapshotBase: snap, estado: ESTADO0 },
  colaboradores: { enviados: null, base: [] }, mo: { enviadas: [], grava: false }, gradeComprado: null, comprado: false,
});

describe("faltamAoVivoNoCard — as faltas do ENVIO, contadas pelo rascunho", () => {
  it("NCM e Categoria vazios no rascunho: as duas faltam, na ordem do catálogo", () => {
    expect(faltamAoVivoNoCard(ctx(), "envio", montarCom(base(), base()))).toEqual(["categoria_definida", "ncm_preenchido"]);
  });

  it("o NCM falso no salvo e PREENCHIDO no rascunho sai da lista (a conta pela `cond` salva travaria quem acabou de digitar)", () => {
    const b = base();
    const d = base({ ncm: "61044300" });
    expect(faltamAoVivoNoCard(ctx(), "envio", montarCom(b, d))).toEqual(["categoria_definida"]);
  });

  it("tudo preenchido no rascunho: lista vazia", () => {
    const b = base();
    const d = base({ ncm: "61044300", categoria_principal_id: "cat-1" });
    expect(faltamAoVivoNoCard(ctx(), "envio", montarCom(b, d))).toEqual([]);
  });

  it("REF / SKU e Preço de custo (derivadas) CONTAM no envio pela `cond` do servidor — o banco recusa o envio por elas — e não contam no Salvar", () => {
    const c = ctx({
      // REF / SKU só vale com o quadro e a etapa da REF lidos (`status_kanban` + `ref_exibir_status`): a REF nasce na coluna "a", a exigência é a partir de "c"
      cfg: lerObrigConfig({
        obrig_colunas: { proprio: { ncm_preenchido: "c", ref_sku_definidos: "c", preco_custo_calculado: "c" }, comprado: {} }, obrig_exige_envio: true,
        status_kanban: FLUXO.map((k) => ({ key: k, label: k })), ref_exibir_status: "a",
      }, ["ncm_preenchido", "ref_sku_definidos", "preco_custo_calculado"]),
      cond: { ncm_preenchido: true, ref_sku_definidos: false, preco_custo_calculado: false },
    });
    // NCM cumprido no rascunho; as 2 derivadas falsas no servidor: faltam as 2, na ordem dos exigidos
    const d = base({ ncm: "61044300" });
    expect(faltamAoVivoNoCard(c, "envio", montarCom(base(), d))).toEqual(["ref_sku_definidos", "preco_custo_calculado"]);
    // o Salvar nunca as lista
    expect(faltamAoVivoNoCard(c, "salvar", montarCom(base(), d))).toEqual([]);
    // com o servidor dizendo que cumpriu, saem da lista (e o atalho "tudo cumprido no salvo" devolve [])
    const ok = ctx({ cfg: c.cfg, cond: { ncm_preenchido: true, ref_sku_definidos: true, preco_custo_calculado: true } });
    expect(faltamAoVivoNoCard(ok, "envio", montarCom(base(), d))).toEqual([]);
    // só o custo falta
    const soCusto = ctx({ cfg: c.cfg, cond: { ncm_preenchido: true, ref_sku_definidos: true, preco_custo_calculado: false } });
    expect(faltamAoVivoNoCard(soCusto, "envio", montarCom(base(), d))).toEqual(["preco_custo_calculado"]);
    // mexer numa unidade delas no rascunho NÃO as dá por cumpridas no envio (a conta é a do servidor)
    expect(faltamAoVivoNoCard(c, "envio", montarCom(base(), base({ ncm: "61044300", ref: "R-1" })))).toEqual(["ref_sku_definidos", "preco_custo_calculado"]);
  });

  it("com 'Exigir também ao enviar' DESLIGADO não falta nada (e a montagem nem roda)", () => {
    let montou = false;
    const r = faltamAoVivoNoCard(ctx({}, false), "envio", () => { montou = true; return null; });
    expect(r).toEqual([]);
    expect(montou).toBe(false);
  });

  it("o mesmo contexto no Salvar não depende do liga/desliga do envio", () => {
    expect(faltamAoVivoNoCard(ctx({}, false), "salvar", montarCom(base(), base()))).toEqual(["categoria_definida", "ncm_preenchido"]);
  });

  it("não decide (null) sem config pronta, com erro de leitura, sem as condições ou sem contexto: o banco decide", () => {
    const m = montarCom(base(), base());
    expect(faltamAoVivoNoCard(ctx({ pronto: false }), "envio", m)).toBeNull();
    expect(faltamAoVivoNoCard(ctx({ erro: true }), "envio", m)).toBeNull();
    expect(faltamAoVivoNoCard(ctx({ condProntas: false }), "envio", m)).toBeNull();
    expect(faltamAoVivoNoCard(null, "envio", m)).toBeNull();
  });

  it("base do rascunho ou ficha ainda não carregadas (a montagem devolve null): null — nenhuma pendência no escuro", () => {
    expect(faltamAoVivoNoCard(ctx(), "envio", () => null)).toBeNull();
  });

  it("tudo já cumprido no salvo: [] sem montar nada (atalho)", () => {
    let montou = false;
    const c = ctx({ cond: { ncm_preenchido: true, categoria_definida: true } });
    expect(faltamAoVivoNoCard(c, "envio", () => { montou = true; return null; })).toEqual([]);
    expect(montou).toBe(false);
  });

  it("Reprovado (sem posição): nada exigido", () => {
    const c = ctx({ modelo: { origem: "interno", status_desenvolvimento: "reprovado", status_planejamento: "reprovado", ordem_criacao_enviada: true, lancado: false } });
    expect(faltamAoVivoNoCard(c, "envio", montarCom(base(), base()))).toEqual([]);
  });
});

describe("pendenciasEnvioExplosao — os campos obrigatórios do envio na lista 'Para enviar, falta'", () => {
  const draft = (o: Record<string, unknown> = {}) => ({
    ref: "R1", nome: "Vestido", estilista_id: "e1", categoria_principal_id: "cat-1", data_desenho_tecnico: "2026-01-01", colaboradores: [{ tipo: "piloteiro", data: "2026-01-02" }], ...o,
  }) as unknown as Parameters<typeof pendenciasEnvioExplosao>[0]["draft"];
  const bloco = { tipo: "tecido", artigo_id: "a1", variantes: ["v1"] } as unknown as Parameters<typeof pendenciasEnvioExplosao>[0]["blocks"][number];
  const entrada = (extra: Record<string, unknown> = {}) => ({
    draft: draft(), blocks: [bloco], grades: [{ grade_total: 10 }] as never, rotuloRef: "REF", ...extra,
  }) as Parameters<typeof pendenciasEnvioExplosao>[0];

  it("com NCM em obrigFaltando a lista ganha 'NCM' (label do catálogo + obrigKey); sem a entrada, não", () => {
    expect(pendenciasEnvioExplosao(entrada())).toEqual([]);
    expect(pendenciasEnvioExplosao(entrada({ obrigFaltando: [] }))).toEqual([]);
    expect(pendenciasEnvioExplosao(entrada({ obrigFaltando: ["ncm_preenchido"] }))).toEqual([{ label: "NCM", obrigKey: "ncm_preenchido" }]);
  });

  it("uma pendência por chave, na ordem recebida, e o rótulo vem do catálogo", () => {
    const r = pendenciasEnvioExplosao(entrada({ obrigFaltando: ["ncm_preenchido", "peso_preenchido"] }));
    expect(r.map((p) => p.label)).toEqual(["NCM", "Peso"]);
    expect(r.map((p) => p.obrigKey)).toEqual(["ncm_preenchido", "peso_preenchido"]);
    expect(rotuloDaChave("peso_preenchido")).toBe("Peso");
  });

  it("NÃO repete o que a lista já traz: 'Categoria' fixa do Enviar fica UMA vez, com o link da seção E o obrigKey (a Task 10C usa a chave)", () => {
    const r = pendenciasEnvioExplosao(entrada({ draft: draft({ categoria_principal_id: null }), obrigFaltando: ["categoria_definida", "ncm_preenchido"] }));
    expect(r.filter((p) => p.label === "Categoria")).toEqual([{ label: "Categoria", secao: "info", obrigKey: "categoria_definida" }]);
    expect(r.map((p) => p.label)).toEqual(["Categoria", "NCM"]);
  });

  it("chave que o cliente não conhece aparece com a própria chave (nunca some)", () => {
    expect(pendenciasEnvioExplosao(entrada({ obrigFaltando: ["campo_novo"] }))).toEqual([{ label: "campo_novo", obrigKey: "campo_novo" }]);
  });

  it("Cor base / Cor apelido dizem ONDE preencher pela origem do card (como o corvo): interno = cadastro do tecido; comprado = variantes do produto; as outras chaves não mudam", () => {
    const chaves = ["cor_base_definida", "cor_apelido_definida", "ncm_preenchido"];
    const interno = pendenciasEnvioExplosao(entrada({ draft: draft({ origem: "interno" }), obrigFaltando: chaves }));
    expect(interno.map((p) => p.label)).toEqual(["Cor base (no cadastro do tecido)", "Cor apelido (no cadastro do tecido)", "NCM"]);
    for (const origem of ["revenda", "importado"]) {
      const comprado = pendenciasEnvioExplosao(entrada({ draft: draft({ origem }), obrigFaltando: chaves }));
      expect(comprado.map((p) => p.label), origem).toEqual(["Cor base (nas variantes do produto)", "Cor apelido (nas variantes do produto)", "NCM"]);
      expect(comprado.map((p) => p.obrigKey), origem).toEqual(chaves); // a chave segue a mesma (a Task 10C usa a chave, não o rótulo)
    }
  });
});

describe("âncoras de fonte (C)", () => {
  it("PlanejamentoDetail passa as faltas do ENVIO (conta ao vivo) para a lista 'Para enviar, falta'", () => {
    const f = ler("src/components/planejamento/PlanejamentoDetail.tsx");
    expect(f).toContain('faltamAoVivoNoCard(obrigRef.current, "envio"');
    expect(f).toContain('faltamAoVivoNoCard(obrigRef.current, "salvar"');
    const i = f.indexOf("pendenciasEnvioExplosao({");
    expect(i).toBeGreaterThan(0);
    expect(f.slice(i, i + 1500)).toMatch(/obrigFaltando:/);
  });

  it("useEnviarExplosao: a recusa do banco do envio invalida as condições do card; o toast segue o `mensagemErro`", () => {
    const h = ler("src/components/planejamento/planejamento-detail/useEnviarExplosao.ts");
    expect(h).toContain("faltasDoErro(e)");
    expect(h).toMatch(/tipo === "envio"/);
    for (const k of ["plan-kanban-cond", "plan-ficha-condicoes", "modelo-condicoes-kanban"]) expect(h).toContain(`"${k}"`);
    expect(h).toContain("mensagemErro(e,");
  });
});
