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
  FaltamObrigatoriosError, avisoDoSalvar, condicoesRecalculadas, entradaDoSalvar, exigidosDoCard, faltamAoVivoNoCard, faltasDoSalvarParaAviso, preverSalvar, textoParaSalvar, type ContextoObrig,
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
  const html = (p: { faltam: string[]; titulo?: string; recusa?: boolean }) => renderToStaticMarkup(createElement(AvisoObrigatorios, p));
  it("sem faltas não desenha nada", () => {
    expect(html({ faltam: [] })).toBe("");
  });
  it("lista os rótulos dos campos, com o título padrão", () => {
    const h = html({ faltam: ["ncm_preenchido", "categoria_definida"] });
    expect(h).toContain("Campos obrigatórios nesta etapa: NCM, Categoria.");
  });
  it("M-6: o aviso FIXO é role=status (muda a cada tecla; um alerta repetiria o anúncio) e só a RECUSA do Salvar é role=alert", () => {
    const fixo = html({ faltam: ["ncm_preenchido"] });
    expect(fixo).toContain('role="status"');
    expect(fixo).not.toContain('role="alert"');
    const recusa = html({ faltam: ["ncm_preenchido"], titulo: "Para salvar, preencha", recusa: true });
    expect(recusa).toContain('role="alert"');
    expect(recusa).not.toContain('role="status"');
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
  it("grade_total_zero_nao_conta: a grade cumprida ZERADA (a linha some para o banco) deixa 'grade_preenchida' vazia; com total > 0 passa", () => {
    const grade = (total: number) => ({ ...ESTADO0, grades: [{ variante_numero: 1, grades: { P: total }, grade_total: total }] }) as unknown as EstadoBom;
    const antes = snap({ grades: [{ variante_numero: 1, grades: { P: 2 }, grade_total: 2 }] });
    const bom = (total: number) => ({ gravar: true, snapshot: snap({ grades: [{ variante_numero: 1, grades: { P: total }, grade_total: total }] }), snapshotBase: antes, estado: grade(total) });
    const r0 = e({ exigidos: ["grade_preenchida"], condSalva: { grade_preenchida: true }, bom: bom(0) });
    expect(r0.blocos.grade).toBe(true);
    expect(preverSalvar(r0)).toEqual(["grade_preenchida"]);
    expect(preverSalvar(e({ exigidos: ["grade_preenchida"], condSalva: { grade_preenchida: true }, bom: bom(4) }))).toEqual([]);
    // onde nunca houve grade, a linha toda zerada (total 0, células 0) é a mesma coisa que linha ausente: não é mudança para o banco (I-1)
    const nada = e({
      exigidos: ["grade_preenchida"], condSalva: { grade_preenchida: false }, header: { nome: "x" }, base: { nome: "y" },
      bom: { gravar: true, snapshot: snap({ grades: [{ variante_numero: 1, grades: { P: 0 }, grade_total: 0 }] }), snapshotBase: snap({}), estado: grade(0) },
    });
    expect(nada.blocos.grade).toBe(false);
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
  it("avisoDoSalvar: a recusa sai da tela quando o RASCUNHO assumiu o campo (decidia na recusa ou decide agora) e o deixa preenchido", () => {
    expect(avisoDoSalvar({ recusa: null, fixo: ["ncm_preenchido"] })).toEqual({ faltam: ["ncm_preenchido"], titulo: undefined });
    // o rascunho decidia as duas chaves quando a recusa chegou; hoje só o NCM segue vazio → a Categoria preenchida sai
    expect(avisoDoSalvar({ recusa: ["categoria_definida", "ncm_preenchido"], fixo: ["ncm_preenchido"], decididasNaRecusa: ["categoria_definida", "ncm_preenchido"] })).toEqual({ faltam: ["ncm_preenchido"], titulo: "Para salvar, preencha" });
    expect(avisoDoSalvar({ recusa: ["ncm_preenchido"], fixo: [], decididasNaRecusa: ["ncm_preenchido"] })).toEqual({ faltam: [], titulo: undefined });
    expect(avisoDoSalvar({ recusa: ["ncm_preenchido"], fixo: [], decididasAgora: ["ncm_preenchido"] })).toEqual({ faltam: [], titulo: undefined });
    // sem conta ao vivo (fixo desconhecido): a recusa fica como veio
    expect(avisoDoSalvar({ recusa: ["ncm_preenchido"], fixo: null })).toEqual({ faltam: ["ncm_preenchido"], titulo: "Para salvar, preencha" });
    expect(avisoDoSalvar({ recusa: null, fixo: null })).toEqual({ faltam: [], titulo: undefined });
    // as condições que o cliente NÃO calcula (a conta ao vivo as dá por cumpridas): a recusa do banco nelas nunca some do aviso
    expect(avisoDoSalvar({ recusa: ["fornecedor_definido", "ncm_preenchido"], fixo: [], decididasNaRecusa: ["ncm_preenchido"] })).toEqual({ faltam: ["fornecedor_definido"], titulo: "Para salvar, preencha" });
  });
  it("M-5: a recusa do banco de um campo que o RASCUNHO nunca decidiu (a `cond` salva diz cumprido, o banco diz vazio) NÃO some por causa da `cond` salva", () => {
    expect(avisoDoSalvar({ recusa: ["ncm_preenchido"], fixo: [] })).toEqual({ faltam: ["ncm_preenchido"], titulo: "Para salvar, preencha" });
    expect(avisoDoSalvar({ recusa: ["ncm_preenchido"], fixo: [], decididasNaRecusa: [], decididasAgora: [] })).toEqual({ faltam: ["ncm_preenchido"], titulo: "Para salvar, preencha" });
    // outra mudança do rascunho (uma unidade que não é a do campo) também não a apaga
    expect(avisoDoSalvar({ recusa: ["ncm_preenchido"], fixo: [], decididasNaRecusa: [], decididasAgora: ["categoria_definida"] })).toEqual({ faltam: ["ncm_preenchido"], titulo: "Para salvar, preencha" });
  });
});

// ── I-2 (revisão do item A): esvaziar um obrigatório que já estava cumprido ─────────────────────────────────────
describe("o aviso fixo e a recusa quando a pessoa ESVAZIA um obrigatório cumprido (I-2)", () => {
  const COND_TODA_VERDADEIRA = { ncm_preenchido: true, categoria_definida: true };
  /** A montagem da entrada como a tela faz: o rascunho `d` contra o card salvo `b`. */
  const montarCom = (b: Draft, d: Draft) => (exigidos: string[], condSalva: Record<string, boolean>) => entradaDoSalvar({
    exigidos, condSalva, header: montarHeaderDoSalvar(d, { podeEditarDev: true, refEditavel: false, podeEditarPlanejamento: true, origemComprada: false, editaVarejo: true, editaAtacado: true }),
    base: b as unknown as Record<string, unknown>, bom: { gravar: true, snapshot: snap({}), snapshotBase: snap({}), estado: ESTADO0 }, colaboradores: sem, mo: mo0, gradeComprado: null, comprado: false,
  });

  it("aviso fixo: NCM cumprido no salvo e apagado no rascunho → a conta ao vivo lista o NCM (o atalho 'tudo cumprido no salvo' não vale no Salvar)", () => {
    const b = base({ ncm: "61044300" });
    expect(faltamAoVivoNoCard(ctx({ cond: COND_TODA_VERDADEIRA }), "salvar", montarCom(b, base({ ncm: "" })))).toEqual(["ncm_preenchido"]);
  });

  it("tudo cumprido e nada esvaziado: o aviso fixo fica vazio; sem nada exigido nem monta a entrada", () => {
    const b = base({ ncm: "61044300", categoria_principal_id: "cat-1" });
    expect(faltamAoVivoNoCard(ctx({ cond: COND_TODA_VERDADEIRA }), "salvar", montarCom(b, base({ ncm: "61044300", categoria_principal_id: "cat-1", nome: "Vestido novo" })))).toEqual([]);
    let montou = false;
    const reprovado = ctx({ cond: COND_TODA_VERDADEIRA }, { status_desenvolvimento: "reprovado", status_planejamento: "reprovado" });
    expect(faltamAoVivoNoCard(reprovado, "salvar", () => { montou = true; return null; })).toEqual([]);
    expect(montou).toBe(false);
  });

  /** A conta ao vivo como a tela a monta: o que falta + o que o rascunho já decide (a memória que a recusa guarda). */
  const conta = (b: Draft, d: Draft, cond = COND_TODA_VERDADEIRA) => {
    const m = montarCom(b, d);
    return { fixo: faltamAoVivoNoCard(ctx({ cond }), "salvar", m), decididas: condicoesRecalculadas(m(["ncm_preenchido"], cond) as Parameters<typeof condicoesRecalculadas>[0]) };
  };

  it("recusa_do_banco_aparece_com_cond_salva_toda_verdadeira: o NCM esvaziado (cond salva cumprida) mostra a recusa; digitado de novo OU devolvido ao valor salvo, a recusa sai", () => {
    const b = base({ ncm: "61044300" });
    const vazio = conta(b, base({ ncm: "" }));
    expect(vazio.fixo).toEqual(["ncm_preenchido"]);
    expect(vazio.decididas).toContain("ncm_preenchido");
    expect(avisoDoSalvar({ recusa: ["ncm_preenchido"], fixo: vazio.fixo, decididasNaRecusa: vazio.decididas, decididasAgora: vazio.decididas })).toEqual({ faltam: ["ncm_preenchido"], titulo: "Para salvar, preencha" });
    // digitou outro NCM: o rascunho decide e dá por cumprido
    const outro = conta(b, base({ ncm: "61044399" }));
    expect(avisoDoSalvar({ recusa: ["ncm_preenchido"], fixo: outro.fixo, decididasNaRecusa: vazio.decididas, decididasAgora: outro.decididas })).toEqual({ faltam: [], titulo: undefined });
    // devolveu o NCM salvo (o rascunho volta a ser igual ao card): nada mais é decidido pelo rascunho, mas ele decidia na recusa → a recusa sai (não fica um aviso falso)
    const igual = conta(b, base({ ncm: "61044300" }));
    expect(igual.decididas).not.toContain("ncm_preenchido");
    expect(avisoDoSalvar({ recusa: ["ncm_preenchido"], fixo: igual.fixo, decididasNaRecusa: vazio.decididas, decididasAgora: igual.decididas })).toEqual({ faltam: [], titulo: undefined });
  });

  it("M-5 na tela: rascunho IGUAL ao card, `cond` salva toda verdadeira (cache velho) e o banco recusa o NCM → a recusa fica (o rascunho nunca decidiu o NCM)", () => {
    const b = base({ ncm: "61044300" });
    const intacto = conta(b, base({ ncm: "61044300" }));
    expect(intacto.fixo).toEqual([]);
    expect(avisoDoSalvar({ recusa: ["ncm_preenchido"], fixo: intacto.fixo, decididasNaRecusa: intacto.decididas, decididasAgora: intacto.decididas })).toEqual({ faltam: ["ncm_preenchido"], titulo: "Para salvar, preencha" });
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
    // O ÚNICO `await` entre a prévia e o núcleo é a releitura do card, e só no caminho de RECUSA (revisão final, C): `if (faltam.length > 0) { … await previaDoCardComLeituraFresca(…); if (fresca) throw … }`.
    // Quem não é recusado pela tela não faz ida nenhuma; tudo o que o Salvar usa depois já está congelado antes (d, revCongelado, baseCongelada, bom, moLinhasEnviadas).
    const trecho = FONTE.slice(previa, nucleo);
    expect(trecho.match(/await /g)).toHaveLength(1);
    expect(trecho).toMatch(/if \(faltam\.length > 0\) \{[\s\S]*?const fresca = await previaDoCardComLeituraFresca\([^\n]*\n\s*if \(fresca\) throw new FaltamObrigatoriosError\(fresca\.faltam\);\n\s*\}/);
  });
  it("a base da prévia é congelada no MESMO ponto síncrono de `d` e `revCongelado`", () => {
    const rev = i("const revCongelado = revRef.current;");
    const baseC = i("baseCongelada = baseRef.current");
    expect(rev).toBeGreaterThan(0);
    expect(baseC).toBeGreaterThan(rev);
    expect(FONTE.slice(rev, baseC)).not.toMatch(/await /);
  });
  it("só a prévia confere o card JÁ salvo (no card novo o banco isenta pelo marcador) e só com a config pronta", () => {
    expect(FONTE).toContain("const ctxObrig = obrigRef?.current ?? null;");
    expect(FONTE).toContain("exigidosDoCard(ctxObrig)");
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

// ── âncoras de fonte da revisão do item A (M-2, M-3, M-6) ───────────────────────────────────────────────────────
describe("âncoras de fonte — correção do item A", () => {
  it("M-3: o Salvar e o aviso fixo decidem 'a M.O. grava?' pela MESMA função (`moGravaNoSalvar`), e a conta antiga solta saiu dos dois", () => {
    const detail = ler("src/components/planejamento/PlanejamentoDetail.tsx");
    const hook = ler("src/components/planejamento/planejamento-detail/usePlanejamentoSave.ts");
    expect(detail).toContain("moGravaNoSalvar(");
    expect(hook).toContain("moGravaNoSalvar(");
    expect(detail).not.toMatch(/podeEditarMO && !custoFechado && !moLinhasEqual/);
    expect(hook).not.toMatch(/podeEditarMO && \(podeVerCustos \|\| fichaRef\.current\.podeVerCustos\) && !moLinhasEqual/);
  });

  it("M-2: o aviso fixo e a lista do envio saem de UM useMemo (a entrada da prévia não é refeita a cada render)", () => {
    const f = ler("src/components/planejamento/PlanejamentoDetail.tsx");
    expect(f).toMatch(/useMemo\(\(\) => \{\s*let entradaObrigCache/);
    const ini = f.indexOf("let entradaObrigCache");
    const fim = f.indexOf("\n  }, [", f.indexOf('faltamAoVivoNoCard(obrigRef.current, "envio"', ini));
    expect(ini).toBeGreaterThan(0);
    expect(fim).toBeGreaterThan(ini);
    const deps = f.slice(fim, f.indexOf("]);", fim));
    // o que a conta lê e que muda: rascunho, base, BOM (estado e referência), M.O., grade do comprado, contexto do card/config, permissões
    for (const d of ["draft", "baseDraft", "bomBaseObrig", "ficha.estado", "moLinhas", "moLinhasBase", "gradeRevenda", "gradeRevendaDirty", "kanbanCard.cond", "kanbanCard.condProntas", "obrigCfg.cfg", "veCustos", "custoFechado", "podeEditarMO"]) {
      expect(deps, `dependência ${d}`).toContain(d);
    }
  });

  it("M-6: o aviso da tela marca como alerta SÓ a recusa do Salvar (o título 'Para salvar, preencha')", () => {
    const f = ler("src/components/planejamento/PlanejamentoDetail.tsx");
    expect(f).toMatch(/<AvisoObrigatorios faltam=\{aviso\.faltam\} titulo=\{aviso\.titulo\} recusa=\{aviso\.titulo !== undefined\}( dica=\{aviso\.titulo !== undefined \? dicaCadastro : null\})? \/>/);
    // correção 2 do Deploy E: a dica do cadastro (escolher a Categoria) só acompanha a RECUSA, nunca o aviso fixo
    expect(f).toContain("dica={aviso.titulo !== undefined ? dicaCadastro : null}");
  });

  it("M-5: o aviso da tela guarda o que o rascunho decidia QUANDO a recusa chegou e passa isso, com o que decide agora, ao `avisoDoSalvar`", () => {
    const f = ler("src/components/planejamento/PlanejamentoDetail.tsx");
    expect(f).toMatch(/avisoDoSalvar\(\{ recusa: recusaObrig, fixo: faltamAoVivo, decididasNaRecusa: [^}]*decididasAgora: decididasAoVivo/);
    expect(f).toMatch(/decididasAoVivo: [^\n]*condicoesRecalculadas\(/);
  });
});
