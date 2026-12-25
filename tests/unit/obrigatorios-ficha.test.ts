/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a, Task 9) — a PRÉVIA do Salvar do Sheet (`obrigatorios-ficha.ts`).
 * A regra é do banco (`_obrig_antes`/`_obrig_depois`); aqui se prova que a prévia fala a MESMA língua e NUNCA é mais apertada que ele (na dúvida, deixa passar).
 */
import { describe, it, expect } from "vitest";
import { emptyDraft, type Draft } from "@/components/planejamento/modelo-shared";
import { montarHeaderDoSalvar } from "@/components/planejamento/planejamento-detail/helpers";
import {
  blocosDoBomMudados, bomComparavel, condicoesDepois, contagensDoRascunho, entradaDoSalvar, equipeMudou, faltamNoRascunho, headerSoMudancas, moGravaNoSalvar, preverSalvar, unidadesDoSalvar, type EntradaPrevisao,
} from "@/components/planejamento/planejamento-detail/ficha/obrigatorios-ficha";

const OPCOES = { podeEditarDev: true, refEditavel: false, podeEditarPlanejamento: true, origemComprada: false, editaVarejo: true, editaAtacado: true };
const RASC0 = { aviamentos: 0, insumos: 0, tecidosComCor: 0, gradeTotal: 0, modelistas: 0, piloteiros: 0, moComValor: 0 };

/** O card como o servidor o devolveu (a base do merge). */
const base = (o: Partial<Draft> = {}): Draft => ({ ...emptyDraft(), nome: "Vestido", ...o });
/** O Salvar: o cabeçalho que o construtor REAL do Sheet monta a partir do rascunho `d`. */
const salvar = (d: Draft, o = OPCOES) => montarHeaderDoSalvar(d, o);

function entrada(p: Partial<EntradaPrevisao> & { b: Draft; d: Draft }): EntradaPrevisao {
  return {
    exigidos: [], condSalva: {}, header: salvar(p.d), base: p.b as unknown as Record<string, unknown>, blocos: {}, rascunho: RASC0, comprado: false,
    ...Object.fromEntries(Object.entries(p).filter(([k]) => k !== "b" && k !== "d")),
  } as EntradaPrevisao;
}

describe("prévia do Salvar — a regra 3 (preencher/corrigir um obrigatório grava mesmo com outro vazio)", () => {
  it("so_ncm_passa: só o NCM mudou e Categoria segue vazia → grava", () => {
    const b = base();
    const e = entrada({ b, d: base({ ncm: "61044300" }), exigidos: ["categoria_definida", "ncm_preenchido"], condSalva: { categoria_definida: false, ncm_preenchido: false } });
    expect(unidadesDoSalvar(e)).toEqual(["col:ncm"]);
    expect(preverSalvar(e)).toEqual([]);
  });

  it("nome_mais_ncm_faltando_categoria_recusa: o NCM sozinho passa, junto do nome (outra mudança) recusa", () => {
    const b = base();
    const e = entrada({ b, d: base({ nome: "Vestido novo", ncm: "61044300" }), exigidos: ["categoria_definida", "ncm_preenchido"], condSalva: { categoria_definida: false, ncm_preenchido: false } });
    expect(unidadesDoSalvar(e).sort()).toEqual(["col:ncm", "col:nome"]);
    expect(preverSalvar(e)).toEqual(["categoria_definida"]);
  });

  it("corrigir_ncm_com_categoria_faltando_passa (R3): NCM já cumprido e corrigido; Categoria vazia não impede", () => {
    const b = base({ ncm: "61044300" });
    const e = entrada({ b, d: base({ ncm: "61044399" }), exigidos: ["categoria_definida", "ncm_preenchido"], condSalva: { categoria_definida: false, ncm_preenchido: true } });
    expect(preverSalvar(e)).toEqual([]);
  });

  it("esvaziar um obrigatório já cumprido recusa (o NCM some e a unidade não cumpre mais nada)", () => {
    const b = base({ ncm: "61044300" });
    const e = entrada({ b, d: base({ ncm: "" }), exigidos: ["ncm_preenchido"], condSalva: { ncm_preenchido: true } });
    expect(preverSalvar(e)).toEqual(["ncm_preenchido"]);
  });

  it("sem_exigidos_passa: nada exigido na posição do card (Reprovado, antes da coluna ou loja sem a regra)", () => {
    const b = base();
    expect(preverSalvar(entrada({ b, d: base({ nome: "X" }), exigidos: [] }))).toEqual([]);
  });

  it("nada mudou: salvar de novo o mesmo rascunho passa mesmo com exigido vazio (o banco só confere o que o Salvar muda)", () => {
    const b = base();
    expect(preverSalvar(entrada({ b, d: base(), exigidos: ["ncm_preenchido"], condSalva: { ncm_preenchido: false } }))).toEqual([]);
  });
});

describe("prévia do Salvar — o que conta como 'mudou' (por diferença normalizada)", () => {
  it("header_reenviado_igual_nao_e_mudanca: '' × null, espaço no fim e lista igual não mudam nada", () => {
    const b = base({ molde: "", subcolecao: "Verão", tecidos_planejados: ["a", "b"], ncm: null });
    const h = { molde: null, subcolecao: "Verão  ", tecidos_planejados: ["a", "b"], ncm: "" , nome: "Vestido", custos_adicionais: [] };
    expect(headerSoMudancas(h, b as unknown as Record<string, unknown>)).toEqual({});
  });

  it("header_legado_so_mudancas: base legada (medida de 3 casas, peso 0, NCM antigo) + só o NCM mudando → só `ncm`", () => {
    const legado = base({ comprimento_cm: 30.123, peso_kg: 0, ncm: "6104.4300", tecidos_planejados: ["tec-antigo"], titulo_pagina: "  Título  ", keywords: "" });
    const d = { ...legado, ncm: "61044399" };
    expect(Object.keys(headerSoMudancas(salvar(d), legado as unknown as Record<string, unknown>))).toEqual(["ncm"]);
    // e sem nenhuma edição o Salvar do card legado não "muda" nada
    expect(headerSoMudancas(salvar(legado), legado as unknown as Record<string, unknown>)).toEqual({});
  });

  it("chave do cabeçalho fora do catálogo do banco (campo do rascunho que não é coluna dos obrigatórios) NÃO é unidade", () => {
    const b = base();
    const e = entrada({ b, d: base(), header: { markup_editado: 2, colaboradores: [{ id: "x" }], status_planejamento: "pronto" } });
    expect(unidadesDoSalvar(e)).toEqual([]);
  });

  it("as colunas 'outra mudança' do catálogo (nome, origem…) contam como mudança", () => {
    const b = base();
    const e = entrada({ b, d: base({ nome: "Outro", origem: "revenda" }) });
    expect(unidadesDoSalvar(e).sort()).toEqual(["col:nome", "col:origem"]);
  });

  it("semana_e_data_juntas_passam: o Lançamento trocado (semana + data) cumpre as duas condições exigidas", () => {
    const b = base();
    const e = entrada({
      b, d: base({ semana: "12", data_lancamento: "2027-03-01" }),
      exigidos: ["lancamento_semana_preenchido", "data_lancamento_preenchida", "ncm_preenchido"],
      condSalva: { lancamento_semana_preenchido: false, data_lancamento_preenchida: false, ncm_preenchido: false },
    });
    expect(condicoesDepois(e)).toMatchObject({ lancamento_semana_preenchido: true, data_lancamento_preenchida: true, ncm_preenchido: false });
    expect(preverSalvar(e)).toEqual([]);
  });

  it("a data trocada sozinha não 'cura' a semana vazia: só vale a conta da coluna", () => {
    const b = base();
    const e = entrada({ b, d: base({ data_lancamento: "2027-03-01" }), exigidos: ["lancamento_semana_preenchido"], condSalva: { lancamento_semana_preenchido: false } });
    // a unidade (data) pertence à condição, mas ela segue vazia depois ⇒ não é "exigida e cumprida" ⇒ recusa, como o banco
    expect(preverSalvar(e)).toEqual(["lancamento_semana_preenchido"]);
  });
});

describe("prévia do Salvar — os blocos do BOM, da equipe e da M.O.", () => {
  it("primeiro_aviamento_passa: o 1º aviamento cumpre 'Aviamento' e passa com outro obrigatório vazio", () => {
    const b = base();
    const e = entrada({
      b, d: base(), blocos: { aviamentos: true }, rascunho: { ...RASC0, aviamentos: 1 },
      exigidos: ["aviamento_definido", "ncm_preenchido"], condSalva: { aviamento_definido: false, ncm_preenchido: false },
    });
    expect(unidadesDoSalvar(e)).toEqual(["tab:modelo_aviamentos"]);
    expect(preverSalvar(e)).toEqual([]);
  });

  it("consumo_mudou_com_aviamento_exigido_passa (R3) × consumo_mudou_sem_aviamento_exigido_recusa", () => {
    const b = base();
    const com = entrada({ b, d: base(), blocos: { aviamentos: true }, rascunho: { ...RASC0, aviamentos: 2 }, exigidos: ["aviamento_definido", "ncm_preenchido"], condSalva: { aviamento_definido: true, ncm_preenchido: false } });
    expect(preverSalvar(com)).toEqual([]);
    const sem = entrada({ b, d: base(), blocos: { aviamentos: true }, rascunho: { ...RASC0, aviamentos: 2 }, exigidos: ["ncm_preenchido"], condSalva: { ncm_preenchido: false } });
    expect(preverSalvar(sem)).toEqual(["ncm_preenchido"]);
  });

  it("apagar o último aviamento com 'Aviamento' exigido recusa", () => {
    const b = base();
    const e = entrada({ b, d: base(), blocos: { aviamentos: true }, rascunho: RASC0, exigidos: ["aviamento_definido"], condSalva: { aviamento_definido: true } });
    expect(preverSalvar(e)).toEqual(["aviamento_definido"]);
  });

  it("tecido_com_fornecedor_preenche_fornecedor_passa: o bloco de tecidos mudou e 'Fornecedor' (que o cliente não calcula) vale como cumprido", () => {
    const b = base();
    const e = entrada({ b, d: base(), blocos: { tecidos: true }, exigidos: ["fornecedor_definido", "ncm_preenchido"], condSalva: { fornecedor_definido: false, ncm_preenchido: false } });
    expect(preverSalvar(e)).toEqual([]);
  });

  it("grade_todas_cores_passa: o bloco da grade mudou e 'Grade (todas as cores)' vale como cumprida", () => {
    const b = base();
    const e = entrada({ b, d: base(), blocos: { grade: true }, rascunho: { ...RASC0, gradeTotal: 10 }, exigidos: ["grade_todas_variantes", "ncm_preenchido"], condSalva: { grade_todas_variantes: false, ncm_preenchido: false } });
    expect(preverSalvar(e)).toEqual([]);
  });

  it("indeterminada_nao_tocada_vale_o_salvo: Fornecedor vazio e só o nome mudou → recusa com Fornecedor", () => {
    const b = base();
    const e = entrada({ b, d: base({ nome: "Outro" }), exigidos: ["fornecedor_definido"], condSalva: { fornecedor_definido: false } });
    expect(preverSalvar(e)).toEqual(["fornecedor_definido"]);
  });

  it("comprado_ignora_preco_no_header: o preço do comprado é derivado no servidor — o cabeçalho não o grava e a prévia não o conta", () => {
    const b = base({ origem: "revenda" });
    const d = base({ origem: "revenda", preco_venda: 99 });
    // só o preço no cabeçalho: nada mudou para o banco ⇒ passa
    const so = entrada({ b, d, header: { preco_venda: 99, preco_atacado: 60 }, comprado: true, exigidos: ["preco_venda_preenchido"], condSalva: { preco_venda_preenchido: false } });
    expect(unidadesDoSalvar(so)).toEqual([]);
    expect(preverSalvar(so)).toEqual([]);
    // preço + outra mudança: o preço do cabeçalho NÃO cumpre (o servidor deriva por outro passo) — o banco, na mesma ordem de passos, recusaria do mesmo jeito
    const junto = entrada({ b, d, header: { preco_venda: 99, nome: "Outro" }, comprado: true, exigidos: ["preco_venda_preenchido"], condSalva: { preco_venda_preenchido: false } });
    expect(unidadesDoSalvar(junto)).toEqual(["col:nome"]);
    expect(preverSalvar(junto)).toEqual(["preco_venda_preenchido"]);
  });

  // Task 9B: o preço do comprado vai no `_preco` de `salvar_card_comprado_com_preco` (gravado ANTES de o núcleo julgar): o canal que vai no `_preco` conta como CUMPRIDO e não vira "mudança de dado".
  it("comprado_preco_no_salvar_passa (9B): Preço exigido vazio + digitar o preço + mudar outra coisa = PASSA quando o preço vai no _preco (antes do 9B era recusado)", () => {
    const b = base({ origem: "revenda" });
    const d = base({ origem: "revenda", preco_venda: 99, nome: "Outro" });
    const comum = { b, d, header: { preco_venda: 99, nome: "Outro" }, comprado: true, exigidos: ["preco_venda_preenchido"], condSalva: { preco_venda_preenchido: false } };
    expect(preverSalvar(entrada(comum))).toEqual(["preco_venda_preenchido"]); // sem o _preco: segue recusando (o caso do teste acima)
    const com = entrada({ ...comum, precoNoSalvar: { venda: true, atacado: false } });
    expect(preverSalvar(com)).toEqual([]);
    expect(condicoesDepois(com).preco_venda_preenchido).toBe(true);
    expect(unidadesDoSalvar(com), "o preço NÃO vira mudança de dado: o núcleo fotografa o 'antes' depois do preço").toEqual(["col:nome"]);
    expect(faltamNoRascunho(com)).toEqual([]);
  });

  it("comprado_preco_no_salvar_canal_a_canal: o varejo no _preco não cumpre o atacado exigido (e vice-versa); os dois exigidos com os dois canais passam", () => {
    const b = base({ origem: "importado" });
    const d = base({ origem: "importado", nome: "Outro" });
    const exigidos = ["preco_venda_preenchido", "preco_atacado_preenchido"];
    const condSalva = { preco_venda_preenchido: false, preco_atacado_preenchido: false };
    const comum = { b, d, header: { nome: "Outro" }, comprado: true, exigidos, condSalva };
    expect(preverSalvar(entrada({ ...comum, precoNoSalvar: { venda: true, atacado: false } }))).toEqual(["preco_atacado_preenchido"]);
    expect(preverSalvar(entrada({ ...comum, precoNoSalvar: { venda: false, atacado: true } }))).toEqual(["preco_venda_preenchido"]);
    expect(preverSalvar(entrada({ ...comum, precoNoSalvar: { venda: true, atacado: true } }))).toEqual([]);
  });

  it("precoNoSalvar só vale no card COMPRADO: no manufaturado é ignorado (o preço do cabeçalho é quem cumpre)", () => {
    const b = base();
    const e = entrada({ b, d: base({ nome: "Outro" }), header: { nome: "Outro" }, comprado: false, exigidos: ["preco_venda_preenchido"], condSalva: { preco_venda_preenchido: false }, precoNoSalvar: { venda: true, atacado: true } });
    expect(preverSalvar(e)).toEqual(["preco_venda_preenchido"]);
  });

  it("entradaDoSalvar repassa os canais do _preco só no comprado", () => {
    const comum = {
      exigidos: [], condSalva: {}, header: {}, base: {}, bom: { gravar: false, snapshot: "{}", snapshotBase: "{}", estado: { blocks: [], aviamentos: [], grades: [], etiquetas: [] } as any },
      colaboradores: { enviados: null, base: [] }, mo: { enviadas: [], grava: false }, gradeComprado: null,
    };
    expect(entradaDoSalvar({ ...comum, comprado: true, precoNoSalvar: { venda: true, atacado: false } }).precoNoSalvar).toEqual({ venda: true, atacado: false });
    expect(entradaDoSalvar({ ...comum, comprado: false, precoNoSalvar: { venda: true, atacado: false } }).precoNoSalvar).toBeUndefined();
    expect(entradaDoSalvar({ ...comum, comprado: true }).precoNoSalvar).toBeUndefined();
  });

  it("no manufaturado o preço do cabeçalho conta (e cumpre 'Preço para venda')", () => {
    const b = base();
    const e = entrada({ b, d: base({ preco_venda: 120 }), exigidos: ["preco_venda_preenchido", "ncm_preenchido"], condSalva: { preco_venda_preenchido: false, ncm_preenchido: false } });
    expect(condicoesDepois(e).preco_venda_preenchido).toBe(true);
    expect(preverSalvar(e)).toEqual([]);
  });

  it("equipe e M.O.: a unidade `tab:*` só vale se o rascunho cumpre (modelista sem pessoa conta; M.O. sem valor não)", () => {
    const b = base();
    const eq = entrada({ b, d: base(), blocos: { colaboradores: true }, rascunho: { ...RASC0, modelistas: 1 }, exigidos: ["modelista_definido"], condSalva: { modelista_definido: false } });
    expect(preverSalvar(eq)).toEqual([]);
    const mo = entrada({ b, d: base(), blocos: { mo: true }, rascunho: { ...RASC0, moComValor: 0 }, exigidos: ["servico_mo_preenchido"], condSalva: { servico_mo_preenchido: true } });
    expect(preverSalvar(mo)).toEqual(["servico_mo_preenchido"]);
  });

  it("faltamNoRascunho: o que o rascunho ainda deixa vazio (o aviso fixo), sem olhar o que mudou", () => {
    const b = base();
    const e = entrada({ b, d: base({ ncm: "61044300" }), exigidos: ["categoria_definida", "ncm_preenchido"], condSalva: { categoria_definida: false, ncm_preenchido: false } });
    expect(faltamNoRascunho(e)).toEqual(["categoria_definida"]);
  });
});

describe("contagens do rascunho — a mesma conta do banco (M-6)", () => {
  const bloco = (o: Record<string, unknown>) => ({ numero: 1, artigo_id: "art", consumo: 1, loss_percent: 0, custo_previsto: 0, variantes: [], multiplicadores: [], oc_links: [], complementas: [], artigoIdsExtra: [], ...o });
  const estado = (o: Record<string, unknown>) => ({ blocks: [], aviamentos: [], etiquetas: [], grades: [], ...o }) as any;

  it("modelista_sem_colaborador_conta: a linha de equipe do tipo modelista conta mesmo sem pessoa", () => {
    const c = contagensDoRascunho({ estado: null, moLinhas: [], colaboradores: [
      { id: "1", tipo: "modelista", colaborador_id: null, data: null, ordem: 0 },
      { id: "2", tipo: "piloteiro", colaborador_id: null, data: null, ordem: 1 },
      { id: "3", tipo: "", colaborador_id: null, data: null, ordem: 2 },
    ] });
    expect(c.modelistas).toBe(1);
    expect(c.piloteiros).toBe(1);
  });

  it("forro_com_cor_nao_e_tecido_com_variante: só linha do tipo tecido, com artigo, e com cor", () => {
    const c = contagensDoRascunho({ moLinhas: [], colaboradores: [], estado: estado({ blocks: [
      bloco({ tipo: "forro", variantes: ["v1"] }),
      bloco({ tipo: "tecido", variantes: [] }),
      bloco({ tipo: "tecido", artigo_id: null, variantes: ["v1"] }),
    ] }) });
    expect(c.tecidosComCor).toBe(0);
    const ok = contagensDoRascunho({ moLinhas: [], colaboradores: [], estado: estado({ blocks: [bloco({ tipo: "tecido", variantes: [null, "v1"] })] }) });
    expect(ok.tecidosComCor).toBe(1);
  });

  it("aviamento_sem_artigo_nao_conta (e o insumo sem insumo escolhido também não)", () => {
    const c = contagensDoRascunho({ moLinhas: [], colaboradores: [], estado: estado({
      aviamentos: [{ aviamento_id: null, consumo: 1, loss_percent: 0, custo_previsto: 0 }, { aviamento_id: "a", consumo: 1, loss_percent: 0, custo_previsto: 0 }],
      etiquetas: [{ etiqueta_id: null, cor_id: null, consumo: 1, loss_percent: 0, custo_previsto: 0 }],
    }) });
    expect(c.aviamentos).toBe(1);
    expect(c.insumos).toBe(0);
  });

  it("grade_total_zero_nao_conta: a soma dos totais da grade, não a presença de linhas", () => {
    const zero = contagensDoRascunho({ moLinhas: [], colaboradores: [], estado: estado({ grades: [{ variante_numero: 1, grades: {}, grade_total: 0 }] }) });
    expect(zero.gradeTotal).toBe(0);
    const com = contagensDoRascunho({ moLinhas: [], colaboradores: [], estado: estado({ grades: [{ variante_numero: 1, grades: { P: 3 }, grade_total: 3 }, { variante_numero: 2, grades: {}, grade_total: 2 }] }) });
    expect(com.gradeTotal).toBe(5);
  });

  it("M.O.: só a linha com valor > 0", () => {
    expect(contagensDoRascunho({ estado: null, colaboradores: [], moLinhas: [{ valor: 0 }, { valor: null }, { valor: 12.5 }] }).moComValor).toBe(1);
  });
});

describe("o que este Salvar regrava E mudou (blocos do BOM e equipe)", () => {
  const snap = (o: Record<string, unknown>) => JSON.stringify({ blocks: [], aviamentos: [], etiquetas: [], grades: [], ...o });

  it("compara cada bloco do snapshot atual com o da referência", () => {
    const a = snap({ aviamentos: [{ aviamento_id: "x", consumo: 2 }] });
    const b = snap({ aviamentos: [{ aviamento_id: "x", consumo: 1 }] });
    expect(blocosDoBomMudados(a, b)).toEqual({ tecidos: false, aviamentos: true, insumos: false, grade: false });
    expect(blocosDoBomMudados(a, a)).toEqual({ tecidos: false, aviamentos: false, insumos: false, grade: false });
  });

  it("sem referência ou texto ilegível: nenhum bloco mudou (a prévia nunca aperta mais que o banco)", () => {
    const nenhum = { tecidos: false, aviamentos: false, insumos: false, grade: false };
    expect(blocosDoBomMudados(snap({}), null)).toEqual(nenhum);
    expect(blocosDoBomMudados(null, snap({}))).toEqual(nenhum);
    expect(blocosDoBomMudados("{", snap({}))).toEqual(nenhum);
  });

  it("equipe: troca de pessoa muda; só o id temporário da linha não", () => {
    const l = (id: string, colab: string | null) => ({ id, tipo: "modelista", colaborador_id: colab, data: null, ordem: 0 });
    expect(equipeMudou([l("a", "p1")], [l("b", "p1")])).toBe(false);
    expect(equipeMudou([l("a", "p2")], [l("a", "p1")])).toBe(true);
    expect(equipeMudou([], null)).toBe(false);
  });
});

// ── I-1 (revisão do item A): a prévia compara SÓ o que o `_obrig_retrato` do banco fotografa ─────────────────────────────────────────
// Tecidos: numero, tipo, artigo, consumo, loss e variantes (ordem, variante, multiplicador, complementa) — NÃO as OCs alocadas (`oc_links`). Aviamentos/insumos: só a linha com o artigo escolhido
// (o payload filtra a linha em branco). Grade: variante, total e as células ≠ 0 (linha toda zerada = linha ausente). Consumo com 4 casas e loss com 2 (as colunas `numeric`).
describe("o BOM que a prévia compara é o que o banco fotografa (I-1)", () => {
  const NENHUM = { tecidos: false, aviamentos: false, insumos: false, grade: false };
  const snap = (o: Record<string, unknown>) => JSON.stringify({ blocks: [], aviamentos: [], etiquetas: [], grades: [], ...o });
  const dez = <T,>(v: T) => Array.from({ length: 10 }, () => v);
  const bloco = (o: Record<string, unknown> = {}) => ({
    tipo: "tecido", numero: 1, artigo_id: "art-1", artigoIdsExtra: [], consumo: 1.2, loss_percent: 5, custo_previsto: 9,
    variantes: ["var-1", ...dez(null).slice(1)], multiplicadores: dez(1), oc_links: dez([]), complementas: dez(null), ...o,
  });
  const oc = (q: number, prioridade = 1) => ({ oc_tecido_item_id: "oc-1", quantidade_m: q, prioridade });

  it("oc_link_mudou_nao_e_mudanca_para_o_banco: alocar, mudar a quantidade ou tirar uma OC não mexe em nenhum bloco", () => {
    const sem = snap({ blocks: [bloco()] });
    const com = snap({ blocks: [bloco({ oc_links: [[oc(10)], ...dez([]).slice(1)] })] });
    const outra = snap({ blocks: [bloco({ oc_links: [[oc(17, 2)], ...dez([]).slice(1)] })] });
    expect(blocosDoBomMudados(com, sem)).toEqual(NENHUM);
    expect(blocosDoBomMudados(outra, com)).toEqual(NENHUM);
    expect(blocosDoBomMudados(sem, outra)).toEqual(NENHUM);
  });

  it("oc_link_mudou na prévia: card com NCM exigido e vazio, só a alocação de OC mudou → nenhuma unidade, passa (o banco aceita)", () => {
    const b = base();
    const e = entradaDoSalvar({
      exigidos: ["ncm_preenchido"], condSalva: { ncm_preenchido: false }, header: salvar(b), base: b as unknown as Record<string, unknown>,
      bom: { gravar: true, snapshot: snap({ blocks: [bloco({ oc_links: [[oc(10)], ...dez([]).slice(1)] })] }), snapshotBase: snap({ blocks: [bloco()] }), estado: { blocks: [], aviamentos: [], etiquetas: [], grades: [] } },
      colaboradores: { enviados: null, base: [] }, mo: { enviadas: [], grava: false }, gradeComprado: null, comprado: false,
    });
    expect(unidadesDoSalvar(e)).toEqual([]);
    expect(preverSalvar(e)).toEqual([]);
  });

  it("linha_em_branco_nao_e_mudanca_para_o_banco: '+ Aviamento'/'+ Insumo' sem escolher o artigo e a linha de grade toda zerada não mudam nada", () => {
    const antes = snap({ aviamentos: [{ aviamento_id: "av-1", consumo: 2, loss_percent: 0 }], etiquetas: [{ etiqueta_id: "et-1", cor_id: null, consumo: 1, loss_percent: 0 }], grades: [{ variante_numero: 1, grades: { P: 3 }, grade_total: 3 }] });
    const depois = snap({
      aviamentos: [{ aviamento_id: "av-1", consumo: 2, loss_percent: 0 }, { aviamento_id: null, variante_aviamento_id: null, consumo: 0, loss_percent: 0 }],
      etiquetas: [{ etiqueta_id: "et-1", cor_id: null, consumo: 1, loss_percent: 0 }, { etiqueta_id: null, cor_id: null, consumo: 0, loss_percent: 0 }],
      grades: [{ variante_numero: 1, grades: { P: 3 }, grade_total: 3 }, { variante_numero: 2, grades: {}, grade_total: 0 }, { variante_numero: 3, grades: { P: 0, M: 0 }, grade_total: 0 }],
    });
    expect(blocosDoBomMudados(depois, antes)).toEqual(NENHUM);
    // tecido sem artigo (bloco vazio) com consumo digitado também não grava
    expect(blocosDoBomMudados(snap({ blocks: [bloco({ artigo_id: null, consumo: 3 })] }), snap({ blocks: [bloco({ artigo_id: null })] }))).toEqual(NENHUM);
  });

  it("linha em branco na prévia: o NCM preenchido + '+ Aviamento' sem artigo passa com Categoria vazia (só a coluna mudou)", () => {
    const b = base();
    const antes = snap({});
    const e = entradaDoSalvar({
      exigidos: ["categoria_definida", "ncm_preenchido"], condSalva: { categoria_definida: false, ncm_preenchido: false }, header: salvar(base({ ncm: "61044300" })), base: b as unknown as Record<string, unknown>,
      bom: { gravar: true, snapshot: snap({ aviamentos: [{ aviamento_id: null, consumo: 0, loss_percent: 0 }] }), snapshotBase: antes, estado: { blocks: [], aviamentos: [{ aviamento_id: null, consumo: 0, loss_percent: 0, custo_previsto: 0 }], etiquetas: [], grades: [] } },
      colaboradores: { enviados: null, base: [] }, mo: { enviadas: [], grava: false }, gradeComprado: null, comprado: false,
    });
    expect(unidadesDoSalvar(e)).toEqual(["col:ncm"]);
    expect(preverSalvar(e)).toEqual([]);
  });

  it("o que o banco fotografa CONTINUA sendo mudança (controle: a prévia não vira 'nada muda')", () => {
    const base0 = snap({ blocks: [bloco()], aviamentos: [{ aviamento_id: "av-1", consumo: 2, loss_percent: 0 }], etiquetas: [{ etiqueta_id: "et-1", cor_id: null, consumo: 1, loss_percent: 0 }], grades: [{ variante_numero: 1, grades: { P: 3 }, grade_total: 3 }] });
    const quando = (patch: Record<string, unknown>) => blocosDoBomMudados(snap({ blocks: [bloco()], aviamentos: [{ aviamento_id: "av-1", consumo: 2, loss_percent: 0 }], etiquetas: [{ etiqueta_id: "et-1", cor_id: null, consumo: 1, loss_percent: 0 }], grades: [{ variante_numero: 1, grades: { P: 3 }, grade_total: 3 }], ...patch }), base0);
    expect(blocosDoBomMudados(base0, base0)).toEqual(NENHUM);
    expect(quando({ blocks: [bloco({ consumo: 1.3 })] })).toEqual({ ...NENHUM, tecidos: true });
    expect(quando({ blocks: [bloco({ artigo_id: "art-2" })] })).toEqual({ ...NENHUM, tecidos: true });
    expect(quando({ blocks: [bloco({ variantes: ["var-9", ...dez(null).slice(1)] })] })).toEqual({ ...NENHUM, tecidos: true });
    expect(quando({ blocks: [bloco({ numero: 2 })] })).toEqual({ ...NENHUM, tecidos: true });
    // o multiplicador e o casamento só valem nos complementares: o Tecido 1 é sempre 1:1 (o payload os zera), então mexer neles lá não muda nada
    expect(quando({ blocks: [bloco({ multiplicadores: [2, ...dez(1).slice(1)], complementas: [["var-7"], ...dez(null).slice(1)] })] })).toEqual(NENHUM);
    expect(quando({ blocks: [] })).toEqual({ ...NENHUM, tecidos: true });
    const t2 = (o: Record<string, unknown> = {}) => bloco({ numero: 2, ...o });
    const dois = (b: ReturnType<typeof bloco>) => blocosDoBomMudados(snap({ blocks: [b] }), snap({ blocks: [t2()] }));
    expect(dois(t2({ multiplicadores: [2, ...dez(1).slice(1)] }))).toEqual({ ...NENHUM, tecidos: true });
    expect(dois(t2({ complementas: [["var-7"], ...dez(null).slice(1)] }))).toEqual({ ...NENHUM, tecidos: true });
    expect(quando({ aviamentos: [{ aviamento_id: "av-1", consumo: 3, loss_percent: 0 }] })).toEqual({ ...NENHUM, aviamentos: true });
    expect(quando({ aviamentos: [{ aviamento_id: "av-1", consumo: 2, loss_percent: 0 }, { aviamento_id: "av-2", consumo: 1, loss_percent: 0 }] })).toEqual({ ...NENHUM, aviamentos: true });
    expect(quando({ etiquetas: [{ etiqueta_id: "et-1", cor_id: "cor-1", consumo: 1, loss_percent: 0 }] })).toEqual({ ...NENHUM, insumos: true });
    expect(quando({ grades: [{ variante_numero: 1, grades: { P: 4 }, grade_total: 4 }] })).toEqual({ ...NENHUM, grade: true });
    expect(quando({ grades: [{ variante_numero: 1, grades: { P: 3 }, grade_total: 5 }] })).toEqual({ ...NENHUM, grade: true });
    expect(quando({ grades: [{ variante_numero: 1, grades: { P: 3 }, grade_total: 3 }, { variante_numero: 2, grades: { M: 1 }, grade_total: 1 }] })).toEqual({ ...NENHUM, grade: true });
  });

  it("casas das colunas: consumo com mais de 4 casas e loss com mais de 2 viram o mesmo valor no banco (não é mudança)", () => {
    expect(blocosDoBomMudados(snap({ blocks: [bloco({ consumo: 1.200001, loss_percent: 5.0004 })] }), snap({ blocks: [bloco()] }))).toEqual(NENHUM);
    expect(blocosDoBomMudados(snap({ aviamentos: [{ aviamento_id: "a", consumo: 2.00001, loss_percent: 0.001 }] }), snap({ aviamentos: [{ aviamento_id: "a", consumo: 2, loss_percent: 0 }] }))).toEqual(NENHUM);
    expect(blocosDoBomMudados(snap({ blocks: [bloco({ consumo: 1.2001 })] }), snap({ blocks: [bloco()] }))).toEqual({ ...NENHUM, tecidos: true });
  });

  it("bomComparavel: os dois snapshots precisam ser legíveis como BOM (texto quebrado ou sem objeto = não dá para dizer)", () => {
    expect(bomComparavel(snap({}), snap({}))).toBe(true);
    expect(bomComparavel(null, snap({}))).toBe(false);
    expect(bomComparavel("{", snap({}))).toBe(false);
    expect(bomComparavel("null", snap({}))).toBe(false);
    expect(bomComparavel("[]", "[]")).toBe(false);
  });
});

// ── M-3: a M.O. do aviso fixo e a do Salvar são a MESMA conta ──────────────────────────────────────────────────────────────────────
describe("moGravaNoSalvar — a conta única da M.O. do Salvar e do aviso fixo (M-3)", () => {
  const l = (valor: number) => ({ valor }) as any;
  const ok = { custoFechado: false, podeEditarMO: true, veCustos: true, enviadas: [l(10)], base: [l(5)] };
  it("grava: quem vê custos e pode editar a M.O., custo aberto, valores diferentes da base", () => {
    expect(moGravaNoSalvar(ok)).toBe(true);
  });
  it("não grava: sem permissão de ver custos, sem permissão de editar a M.O., custo fechado ou valores iguais", () => {
    expect(moGravaNoSalvar({ ...ok, veCustos: false })).toBe(false);
    expect(moGravaNoSalvar({ ...ok, podeEditarMO: false })).toBe(false);
    expect(moGravaNoSalvar({ ...ok, custoFechado: true })).toBe(false);
    expect(moGravaNoSalvar({ ...ok, enviadas: [l(5)] })).toBe(false);
  });
});
