/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a, Task 9, turno 2, item A) — a LIGAÇÃO da prévia no Salvar do Sheet:
 * o aviso (`AvisoObrigatorios`), o contexto (`exigidosDoCard`), a montagem da entrada da prévia (`entradaDoSalvar`), o erro da prévia e a leitura do erro do banco.
 * A conta em si (`preverSalvar`) é provada em obrigatorios-ficha.test.ts; aqui, que a tela fala com ela do jeito certo.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { emptyDraft, type Draft } from "@/components/planejamento/modelo-shared";
import { CAMPOS_DEV_DRAFT, CAMPOS_SO_PLANEJAMENTO_DRAFT, aplicarPrecoAnterior, aplicarRegrasCamposDev, aplicarRegrasCamposPlanejamento, aplicarRegrasPrecoNoPayload, camposNovosParaPayload, limparCustoSim, montarHeaderDoSalvar, textoOuNull } from "@/components/planejamento/planejamento-detail/helpers";
import {
  FaltamObrigatoriosError, avisoDoSalvar, entradaDoSalvar, exigidosDoCard, faltasDoSalvarParaAviso, preverSalvar, textoParaSalvar, type ContextoObrig,
} from "@/components/planejamento/planejamento-detail/ficha/obrigatorios-ficha";
import { AvisoObrigatorios } from "@/components/shared/AvisoObrigatorios";
import { lerKanbanAutoConfig } from "@/lib/kanban-auto";
import { lerObrigConfig } from "@/lib/obrigatorios/regra";
import type { EstadoBom } from "@/components/planejamento/planejamento-detail/ficha/ficha-calc";

const ROOT = path.resolve(__dirname, "../..");
const ler = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// ── montagem ────────────────────────────────────────────────────────────────────────────────────────────────────
const FLUXO = ["a", "b", "c", "d", "e"];
const kanban = (extra: Record<string, unknown> = {}) => lerKanbanAutoConfig({
  kanban_automatico: false, status_kanban: FLUXO.map((k) => ({ key: k, label: k })), kanban_requisitos: {}, kanban_requisitos_excecoes: {}, revenda_kanban_colunas: [], revenda_kanban_requisitos: {}, ...extra,
});
const obrig = (colunas: Record<string, string>) => lerObrigConfig({ obrig_colunas: { proprio: colunas, comprado: {} } }, Object.keys(colunas));
const ctx = (o: Partial<ContextoObrig> = {}, modelo: Partial<ContextoObrig["modelo"]> = {}): ContextoObrig => ({
  pronto: true, erro: false, cfg: obrig({ ncm_preenchido: "c", categoria_definida: "c" }), kanbanCfg: kanban(), cond: { ncm_preenchido: false, categoria_definida: false }, condProntas: true,
  modelo: { origem: "interno", status_desenvolvimento: "c", status_planejamento: null, ordem_criacao_enviada: true, lancado: false, ...modelo },
  ...o,
});

const ESTADO0 = { blocks: [], aviamentos: [], etiquetas: [], grades: [] } as unknown as EstadoBom;
const snap = (o: Record<string, unknown>) => JSON.stringify({ blocks: [], aviamentos: [], etiquetas: [], grades: [], ...o });
const base = (o: Partial<Draft> = {}): Draft => ({ ...emptyDraft(), nome: "Vestido", ...o });
const sem = { enviados: null, base: [] };
const mo0 = { enviadas: [], grava: false };

// ── AvisoObrigatorios ───────────────────────────────────────────────────────────────────────────────────────────
describe("AvisoObrigatorios — o aviso fixo e o da recusa", () => {
  const html = (p: { faltam: string[]; titulo?: string }) => renderToStaticMarkup(createElement(AvisoObrigatorios, p));
  it("sem faltas não desenha nada", () => {
    expect(html({ faltam: [] })).toBe("");
  });
  it("lista os rótulos dos campos, no role=alert, com o título padrão", () => {
    const h = html({ faltam: ["ncm_preenchido", "categoria_definida"] });
    expect(h).toContain('role="alert"');
    expect(h).toContain("Campos obrigatórios nesta etapa: NCM, Categoria.");
  });
  it("aceita outro título (o da recusa) e não repete campo", () => {
    expect(html({ faltam: ["ncm_preenchido", "ncm_preenchido"], titulo: "Para salvar, preencha" })).toContain("Para salvar, preencha: NCM.");
  });
  it("chave desconhecida aparece com a própria chave (o aviso nunca esconde um campo)", () => {
    expect(html({ faltam: ["campo_novo_do_banco"] })).toContain("campo_novo_do_banco");
  });
});

// ── exigidosDoCard ──────────────────────────────────────────────────────────────────────────────────────────────
describe("exigidosDoCard — o que o card exige na posição de antes (nada é decidido no escuro)", () => {
  it("config carregando, com erro, condições não prontas ou sem contexto: null (o banco decide)", () => {
    expect(exigidosDoCard(undefined)).toBeNull();
    expect(exigidosDoCard(null)).toBeNull();
    expect(exigidosDoCard(ctx({ pronto: false }))).toBeNull();
    expect(exigidosDoCard(ctx({ erro: true }))).toBeNull();
    expect(exigidosDoCard(ctx({ condProntas: false }))).toBeNull();
  });
  it("card na coluna que exige: os campos, na ordem do catálogo", () => {
    expect(exigidosDoCard(ctx())).toEqual(["categoria_definida", "ncm_preenchido"]);
  });
  it("card antes da coluna: nada exigido", () => {
    expect(exigidosDoCard(ctx({}, { status_desenvolvimento: "b" }))).toEqual([]);
  });
  it("Reprovado (no Desenvolvimento ou no Planejamento): nada exigido; sem Ordem de Criação o Salvar não exige", () => {
    expect(exigidosDoCard(ctx({}, { status_desenvolvimento: "reprovado" }))).toEqual([]);
    expect(exigidosDoCard(ctx({}, { status_planejamento: "reprovado" }))).toEqual([]);
    expect(exigidosDoCard(ctx({}, { ordem_criacao_enviada: false }))).toEqual([]);
  });
  it("o envio usa a posição do ENVIO: o card sem Ordem é julgado pela coluna gravada", () => {
    expect(exigidosDoCard(ctx({}, { ordem_criacao_enviada: false }), "envio")).toEqual(["categoria_definida", "ncm_preenchido"]);
    expect(exigidosDoCard(ctx({}, { status_planejamento: "reprovado" }), "envio")).toEqual([]);
  });
  it("loja que não permite o campo: nada exigido", () => {
    expect(exigidosDoCard(ctx({ cfg: lerObrigConfig({ obrig_colunas: { proprio: { ncm_preenchido: "c" }, comprado: {} } }, []) }))).toEqual([]);
  });
});

// ── entradaDoSalvar ─────────────────────────────────────────────────────────────────────────────────────────────
describe("entradaDoSalvar — só conta como mudança o que ESTE Salvar regrava E mudou", () => {
  const e = (o: Partial<Parameters<typeof entradaDoSalvar>[0]> = {}) => entradaDoSalvar({
    exigidos: ["aviamento_definido"], condSalva: { aviamento_definido: false }, header: {}, base: {},
    bom: { gravar: false, snapshot: snap({}), snapshotBase: snap({}), estado: ESTADO0 }, colaboradores: sem, mo: mo0, gradeComprado: null, comprado: false, ...o,
  });
  const comAviamento = { ...ESTADO0, aviamentos: [{ aviamento_id: "av1" }] } as unknown as EstadoBom;

  it("o BOM que NÃO grava neste Salvar não mexe em nenhum bloco, mesmo com a tela diferente da referência", () => {
    const r = e({ bom: { gravar: false, snapshot: snap({ aviamentos: [{ aviamento_id: "av1" }] }), snapshotBase: snap({}), estado: comAviamento } });
    expect(r.blocos).toEqual({ tecidos: false, aviamentos: false, insumos: false, grade: false, colaboradores: false, mo: false });
  });
  it("primeiro_aviamento_passa: o BOM grava e o bloco dos aviamentos mudou", () => {
    const r = e({ bom: { gravar: true, snapshot: snap({ aviamentos: [{ aviamento_id: "av1" }] }), snapshotBase: snap({}), estado: comAviamento } });
    expect(r.blocos.aviamentos).toBe(true);
    expect(r.rascunho.aviamentos).toBe(1);
    expect(preverSalvar(r)).toEqual([]);
  });
  it("grade_total_zero_nao_conta: o bloco da grade mudou mas a soma é 0 → 'grade_preenchida' segue vazia; com total > 0 passa", () => {
    const grade = (total: number) => ({ ...ESTADO0, grades: [{ variante_numero: 1, grades: { P: total }, grade_total: total }] }) as unknown as EstadoBom;
    const bom = (total: number) => ({ gravar: true, snapshot: snap({ grades: [{ variante_numero: 1, grade_total: total }] }), snapshotBase: snap({}), estado: grade(total) });
    const r0 = e({ exigidos: ["grade_preenchida"], condSalva: { grade_preenchida: false }, bom: bom(0), header: { nome: "x" }, base: { nome: "y" } });
    expect(r0.blocos.grade).toBe(true);
    expect(preverSalvar(r0)).toEqual(["grade_preenchida"]);
    expect(preverSalvar(e({ exigidos: ["grade_preenchida"], condSalva: { grade_preenchida: false }, bom: bom(4), header: { nome: "x" }, base: { nome: "y" } }))).toEqual([]);
  });
  it("sem referência do BOM (ou ilegível) com o BOM gravando: a prévia NÃO decide (incerto) — o 1º aviamento + outra mudança passa, como o banco aceitaria", () => {
    for (const snapshotBase of [null, "não é json"]) {
      const r = e({
        exigidos: ["aviamento_definido"], condSalva: { aviamento_definido: false }, header: { nome: "Outro" }, base: { nome: "Vestido" },
        bom: { gravar: true, snapshot: snap({ aviamentos: [{ aviamento_id: "av1" }] }), snapshotBase, estado: comAviamento },
      });
      expect(r.incerto).toBe(true);
      expect(preverSalvar(r)).toEqual([]);
    }
    // com referência legível e igual (prefill, proporção): sabe-se que nenhum bloco mudou — a prévia decide normalmente
    const igual = e({ exigidos: ["aviamento_definido"], condSalva: { aviamento_definido: false }, header: { nome: "Outro" }, base: { nome: "Vestido" }, bom: { gravar: true, snapshot: snap({}), snapshotBase: snap({}), estado: ESTADO0 } });
    expect(igual.incerto).toBe(false);
    expect(preverSalvar(igual)).toEqual(["aviamento_definido"]);
    // BOM que não grava: nada a duvidar
    expect(e({ bom: { gravar: false, snapshot: snap({}), snapshotBase: null, estado: ESTADO0 } }).incerto).toBe(false);
  });
  it("equipe: sem permissão (null) nunca muda; com permissão muda quando a lista difere da base", () => {
    const lista = [{ id: "l1", tipo: "modelista", colaborador_id: null, data: null, ordem: 0 }] as any;
    expect(e({ colaboradores: { enviados: null, base: [] } }).blocos.colaboradores).toBe(false);
    expect(e({ colaboradores: { enviados: lista, base: [] } }).blocos.colaboradores).toBe(true);
    expect(e({ colaboradores: { enviados: lista, base: lista } }).blocos.colaboradores).toBe(false);
    // modelista sem colaborador escolhido já conta (o banco conta pelo TIPO)
    expect(e({ colaboradores: { enviados: lista, base: [] } }).rascunho.modelistas).toBe(1);
  });
  it("M.O.: só vira bloco quando o Salvar a grava; conta a linha com valor > 0", () => {
    expect(e({ mo: { enviadas: [{ valor: 10 }, { valor: null }], grava: false } }).blocos.mo).toBe(false);
    const r = e({ mo: { enviadas: [{ valor: 10 }, { valor: null }], grava: true } });
    expect(r.blocos.mo).toBe(true);
    expect(r.rascunho.moComValor).toBe(1);
  });
  it("comprado: a grade vem do rascunho da grade do comprado; o BOM manufaturado não conta", () => {
    const r = e({ comprado: true, gradeComprado: { grava: true, total: 12 }, bom: { gravar: true, snapshot: snap({ aviamentos: [{ aviamento_id: "av1" }] }), snapshotBase: snap({}), estado: comAviamento } });
    expect(r.comprado).toBe(true);
    expect(r.blocos).toEqual({ tecidos: false, aviamentos: false, insumos: false, grade: true, colaboradores: false, mo: false });
    expect(r.rascunho.gradeTotal).toBe(12);
    expect(e({ comprado: true, gradeComprado: { grava: false, total: 12 } }).blocos.grade).toBe(false);
  });
  it("o cabeçalho e a base viram a diferença normalizada (nome_mais_ncm recusa; so_ncm passa)", () => {
    const b = base();
    const exigidos = ["categoria_definida", "ncm_preenchido"];
    const condSalva = { categoria_definida: false, ncm_preenchido: false };
    const so = e({ exigidos, condSalva, base: b as any, header: montarHeaderDoSalvar(base({ ncm: "61044300" }), { podeEditarDev: true, refEditavel: false, podeEditarPlanejamento: true, origemComprada: false, editaVarejo: true, editaAtacado: true }) });
    expect(preverSalvar(so)).toEqual([]);
    const dois = e({ exigidos, condSalva, base: b as any, header: montarHeaderDoSalvar(base({ nome: "Outro", ncm: "61044300" }), { podeEditarDev: true, refEditavel: false, podeEditarPlanejamento: true, origemComprada: false, editaVarejo: true, editaAtacado: true }) });
    expect(preverSalvar(dois)).toEqual(["categoria_definida"]);
  });
});

// ── o erro da prévia e a leitura do erro do banco ───────────────────────────────────────────────────────────────
describe("FaltamObrigatoriosError / faltasDoSalvarParaAviso / avisoDoSalvar", () => {
  it("o erro da prévia carrega as chaves e fala 'Para salvar, preencha: …'", () => {
    const e = new FaltamObrigatoriosError(["categoria_definida", "ncm_preenchido"]);
    expect(e).toBeInstanceOf(Error);
    expect(e.faltam).toEqual(["categoria_definida", "ncm_preenchido"]);
    expect(e.message).toBe("Para salvar, preencha: Categoria, NCM.");
    expect(textoParaSalvar(["ncm_preenchido"])).toBe("Para salvar, preencha: NCM.");
  });
  it("erro da prévia → as chaves dele", () => {
    expect(faltasDoSalvarParaAviso(new FaltamObrigatoriosError(["ncm_preenchido"]), "m1")).toEqual(["ncm_preenchido"]);
  });
  it("erro do banco (P0001 obrigatorios_faltando) → as chaves DO card; card que não está na lista → as de todos; ordem do banco, sem repetir", () => {
    const db = (msg: string) => Object.assign(new Error(msg), { code: "P0001" });
    expect(faltasDoSalvarParaAviso(db("obrigatorios_faltando: m1=categoria_definida,ncm_preenchido;m2=ncm_preenchido"), "m1")).toEqual(["categoria_definida", "ncm_preenchido"]);
    expect(faltasDoSalvarParaAviso(db("obrigatorios_faltando: m2=ncm_preenchido;m3=categoria_definida,ncm_preenchido"), "m1")).toEqual(["ncm_preenchido", "categoria_definida"]);
  });
  it("outros erros (conflito, texto solto, envio/mover, sem código) não viram aviso do Salvar", () => {
    expect(faltasDoSalvarParaAviso(Object.assign(new Error("conflito_versao: card"), { code: "P0409" }), "m1")).toBeNull();
    expect(faltasDoSalvarParaAviso(new Error("obrigatorios_faltando: m1=ncm_preenchido"), "m1")).toBeNull();
    expect(faltasDoSalvarParaAviso(Object.assign(new Error("obrigatorios_faltando_envio: m1=ncm_preenchido"), { code: "P0001" }), "m1")).toBeNull();
    expect(faltasDoSalvarParaAviso(null, "m1")).toBeNull();
  });
  it("avisoDoSalvar: a recusa só continua na tela enquanto o rascunho ainda deixa o campo vazio", () => {
    expect(avisoDoSalvar({ recusa: null, fixo: ["ncm_preenchido"] })).toEqual({ faltam: ["ncm_preenchido"], titulo: undefined });
    expect(avisoDoSalvar({ recusa: ["categoria_definida", "ncm_preenchido"], fixo: ["ncm_preenchido"] })).toEqual({ faltam: ["ncm_preenchido"], titulo: "Para salvar, preencha" });
    expect(avisoDoSalvar({ recusa: ["ncm_preenchido"], fixo: [] })).toEqual({ faltam: [], titulo: undefined });
    // sem conta ao vivo (fixo desconhecido): a recusa fica como veio
    expect(avisoDoSalvar({ recusa: ["ncm_preenchido"], fixo: null })).toEqual({ faltam: ["ncm_preenchido"], titulo: "Para salvar, preencha" });
    expect(avisoDoSalvar({ recusa: null, fixo: null })).toEqual({ faltam: [], titulo: undefined });
    // as condições que o cliente NÃO calcula (a conta ao vivo as dá por cumpridas): a recusa do banco nelas nunca some do aviso
    expect(avisoDoSalvar({ recusa: ["fornecedor_definido", "ncm_preenchido"], fixo: [] })).toEqual({ faltam: ["fornecedor_definido"], titulo: "Para salvar, preencha" });
  });
});

// ── o cabeçalho do Salvar é o MESMO de antes ────────────────────────────────────────────────────────────────────
describe("montarHeaderDoSalvar ≡ a cadeia que o mutationFn tinha (golden)", () => {
  /** A cadeia ORIGINAL do `mutationFn` (usePlanejamentoSave.ts antes do turno 2), copiada sem mudar nada. */
  function cadeiaAntiga(d: Draft, o: { podeEditarDev: boolean; refEditavel: boolean; podeEditarPlanejamento: boolean; origemComprada: boolean; editaVarejo: boolean; editaAtacado: boolean }) {
    const payload: any = aplicarRegrasCamposDev({
      ...d, croqui_url: d.croqui_url || null, desenho_tecnico_url: d.desenho_tecnico_url || null, data_lancamento: d.data_lancamento || null,
      data_lancamento_real: d.data_lancamento_real || null, observacoes_mao_obra: d.observacoes_mao_obra || null,
      custo_simulado: limparCustoSim(d.custo_simulado), descricao_produto: textoOuNull(d.descricao_produto),
    }, d, { podeEditarDev: o.podeEditarDev, refEditavel: o.refEditavel });
    Object.assign(payload, camposNovosParaPayload(d));
    const temCamposDev = CAMPOS_DEV_DRAFT.some((k) => k in payload);
    aplicarRegrasPrecoNoPayload(payload, d, { origemComprada: o.origemComprada, editaVarejo: o.editaVarejo, editaAtacado: o.editaAtacado });
    aplicarPrecoAnterior(payload, d, o.editaVarejo);
    if (!o.podeEditarPlanejamento) {
      const semPlanejamento = aplicarRegrasCamposPlanejamento(payload, { podeEditarPlanejamento: o.podeEditarPlanejamento });
      for (const k of Object.keys(payload)) if (!(k in semPlanejamento)) delete payload[k];
    }
    return { payload, temCamposDev };
  }
  const D = base({ nome: " Vestido ", ncm: "6104.4300", ref: " R1 ", croqui_url: "", descricao_produto: "  ", preco_venda: 10, preco_atacado: 8, preco_anterior: 12, molde: " M ", observacoes_gerais: "x", data_lancamento: "2026-12-01", peso_kg: 0.3 } as Partial<Draft>);
  const combos = [true, false].flatMap((podeEditarDev) => [true, false].flatMap((podeEditarPlanejamento) => [true, false].flatMap((origemComprada) => [true, false].map((editaVarejo) => ({
    podeEditarDev, refEditavel: podeEditarDev, podeEditarPlanejamento, origemComprada, editaVarejo, editaAtacado: !editaVarejo,
  })))));
  it.each(combos.map((c, i) => [i, c] as const))("combinação %i: o cabeçalho montado e o 'este Salvar leva algo do Dev' são os de antes", (_i, o) => {
    const velho = cadeiaAntiga(D, o);
    expect(montarHeaderDoSalvar(D, o)).toEqual(velho.payload);
    // o `mutationFn` lê "leva algo do Dev" do payload FINAL: o resultado só é o mesmo se nenhum passo depois do meio da cadeia tira chave do Dev
    expect(CAMPOS_DEV_DRAFT.some((k) => k in montarHeaderDoSalvar(D, o))).toBe(velho.temCamposDev);
  });
  it("as listas do Dev e do só-Planejamento não se cruzam (a leitura do 'leva algo do Dev' no fim da cadeia é equivalente à do meio)", () => {
    const dev = new Set<string>(CAMPOS_DEV_DRAFT);
    expect(CAMPOS_SO_PLANEJAMENTO_DRAFT.filter((k) => dev.has(k))).toEqual([]);
    expect(["preco_venda", "preco_atacado", "preco_anterior"].filter((k) => dev.has(k))).toEqual([]);
  });
});

// ── a fiação no Salvar (fonte) ──────────────────────────────────────────────────────────────────────────────────
describe("usePlanejamentoSave — a prévia entra depois das omissões e antes do núcleo (âncoras)", () => {
  const FONTE = ler("src/components/planejamento/planejamento-detail/usePlanejamentoSave.ts");
  const i = (s: string, de = 0) => FONTE.indexOf(s, de);
  it("o cabeçalho vem de montarHeaderDoSalvar (a cadeia solta saiu do mutationFn)", () => {
    expect(FONTE).toContain("montarHeaderDoSalvar(");
    expect(FONTE).not.toContain("aplicarRegrasCamposDev(");
    expect(FONTE).not.toContain("aplicarRegrasPrecoNoPayload(");
  });
  it("ordem: omissões de trava → conferência da prévia → núcleo; nada de servidor entre a prévia e o núcleo", () => {
    const omite = i("omitirColunasTravadas(payload, travaFechamento)");
    const previa = i("preverSalvar(", omite);
    const nucleo = i("await salvarCardPlanejamento({", omite);
    expect(omite).toBeGreaterThan(0);
    expect(previa).toBeGreaterThan(omite);
    expect(nucleo).toBeGreaterThan(previa);
    expect(FONTE.slice(previa, nucleo)).not.toMatch(/await /);
  });
  it("a base da prévia é congelada no MESMO ponto síncrono de `d` e `revCongelado`", () => {
    const rev = i("const revCongelado = revRef.current;");
    const baseC = i("baseCongelada = baseRef.current");
    expect(rev).toBeGreaterThan(0);
    expect(baseC).toBeGreaterThan(rev);
    expect(FONTE.slice(rev, baseC)).not.toMatch(/await /);
  });
  it("só a prévia confere o card JÁ salvo (no card novo o banco isenta pelo marcador) e só com a config pronta", () => {
    expect(FONTE).toContain("exigidosDoCard(obrigRef?.current)");
  });
  it("a recusa do banco só vira aviso quando veio do NÚCLEO (etapaFalha) — passo de fora do núcleo não diz 'Para salvar…'", () => {
    expect(FONTE).toContain('e instanceof FaltamObrigatoriosError || e?.etapaFalha === "nucleo" ? faltasDoSalvarParaAviso(e, modeloId) : null');
  });
  it("o onError trata a recusa da prévia e a do banco ANTES de qualquer outro caminho, sem merge/retry nem toast genérico", () => {
    const onError = i("onError: async (e: any) => {");
    const trata = i("faltasDoSalvarParaAviso(e", onError);
    expect(trata).toBeGreaterThan(onError);
    expect(trata).toBeLessThan(i("invalidarEstadoSeTravado(qc, e)", onError) + 2000);
    expect(trata).toBeLessThan(i("if (e?.code === \"P0409\" && !retryRef.current)", onError));
  });
});
