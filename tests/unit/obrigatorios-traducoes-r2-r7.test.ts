/**
 * Campos obrigatórios em 2 níveis (Deploy E, Task 10, PARTE III) — as TRADUÇÕES das recusas R2 (Lista tipo Excel e grade do comprado) e R7 (Importar "complementar" e Integração).
 * Só texto: nenhuma prévia no cliente (o banco decide). Os nomes dos testes são os do brief:
 *   `textoErroSalvar traduz a recusa`, `grade_revenda_lista_texto_trava_dura`, `importar_linha_recusada_vira_erro_da_linha`, `integracao_recusa_lista_os_produtos`, e o 40P01 da Integração.
 * Os textos do banco são os de `_obrig_recusar` (994000/995000): `P0001` + `obrigatorios_faltando: <id>=<chave>,<chave>;<id>=<chave>;+N`.
 */
import { describe, it, expect, vi } from "vitest";
import {
  TEXTO_INTEGRACAO_AO_MESMO_TEMPO,
  TEXTO_OBRIG_IMPORTAR_DE_UMA_VEZ,
  TEXTO_OBRIG_LISTA_DE_UMA_VEZ,
  mensagemErro,
  textoErroSalvarIntegracao,
  textoRecusaObrigatoriosNaLista,
  textoRecusaObrigatoriosNoImportar,
} from "@/lib/erro-mensagem";
import { ehConflitoRev, salvarProduto, textoErroSalvar, type ClienteModelos } from "@/lib/produto-grade/salvar";
import { salvarGradeRevenda } from "@/lib/produto-grade/grade-revenda";
import { importar } from "@/lib/import/engine";
import { tecidoDescriptor } from "@/lib/import/entities/tecido.descriptor";
import type { EntidadeAgregada } from "@/lib/import/types";
import { salvarIntegracao, type DepsSalvar } from "@/components/integracao/salvar-integracao";
import { lerLista } from "@/lib/integracao/produtos";
import { editar, novoRascunho } from "@/lib/integracao/rascunho";

const A = "aaaaaaaa-0000-4000-8000-000000000001";
const B = "bbbbbbbb-0000-4000-8000-000000000002";
const C = "cccccccc-0000-4000-8000-000000000003";
const p0001 = (message: string) => Object.assign(new Error(message), { code: "P0001" });
const faltaNcmCategoria = (id: string) => p0001(`obrigatorios_faltando: ${id}=ncm_preenchido,categoria_definida`);

const GERAL = "Para salvar nesta etapa, preencha: NCM, Categoria.";
const LISTA = "Nesta lista é preciso preencher todos de uma vez; para preencher aos poucos, abra o card.";
const IMPORTAR = "Na importação é preciso trazer todos de uma vez; para preencher aos poucos, abra o card.";
const INTEGRACAO_JUNTOS = "Outra pessoa estava salvando estes produtos ao mesmo tempo. Tente de novo.";

describe("os textos novos (constantes)", () => {
  it("são os do brief, ao pé da letra", () => {
    expect(TEXTO_OBRIG_LISTA_DE_UMA_VEZ).toBe(LISTA);
    expect(TEXTO_OBRIG_IMPORTAR_DE_UMA_VEZ).toBe(IMPORTAR);
    expect(TEXTO_INTEGRACAO_AO_MESMO_TEMPO).toBe(INTEGRACAO_JUNTOS);
  });
});

describe("Lista tipo Excel (R2) — a trava é dura", () => {
  it("textoErroSalvar traduz a recusa: o texto geral + 'preencher todos de uma vez'", () => {
    expect(textoErroSalvar(faltaNcmCategoria(A))).toBe(`${GERAL} ${LISTA}`);
  });

  it("textoErroSalvar: as demais recusas ficam como estão (sem o aviso da lista)", () => {
    expect(textoErroSalvar({ code: "42501", message: "integracao_travado: nome" })).toMatch(/travado pela Integração/);
    // envio e mover nunca saem da Lista: sem sufixo
    expect(textoErroSalvar(p0001(`obrigatorios_faltando_envio: ${A}=ncm_preenchido`))).toBe("Para enviar, preencha: NCM.");
    expect(textoErroSalvar(p0001(`obrigatorios_faltando_mover: ${A}=ncm_preenchido`))).toBe("Para sair desta etapa, preencha: NCM.");
    // sem P0001 = não é recusa estruturada
    expect(textoRecusaObrigatoriosNaLista(new Error(`obrigatorios_faltando: ${A}=ncm_preenchido`))).toBeNull();
  });

  it("recusa sem campo listado (corpo vazio) também leva o aviso", () => {
    expect(textoErroSalvar(p0001("obrigatorios_faltando: "))).toBe(`Há campos obrigatórios vazios. Nada foi alterado. ${LISTA}`);
  });

  it("linha gravada direto (UPDATE em modelos): a recusa do gatilho vira o texto completo e NÃO é conflito", async () => {
    const erro = faltaNcmCategoria("M1");
    const client: ClienteModelos = {
      from: () => ({ update: () => ({ eq: () => ({ eq: () => ({ select: async () => ({ data: null, error: erro }) }) }) }) }),
    };
    const e = await salvarProduto({
      client,
      modelo: { id: "M1", origem: "interno", enviado_cad: false, categoria_principal_id: null },
      revBase: 3,
      mudancas: { nome: "Novo" },
      canEdit: () => true,
      estado: null,
      integracaoPronta: true,
      acessorio: false,
    }).catch((x) => x);
    expect(e).toBe(erro); // sobe como está (o chamador traduz)
    expect(ehConflitoRev(e)).toBe(false);
    expect(textoErroSalvar(e)).toBe(`${GERAL} ${LISTA}`);
  });

  it("grade_revenda_lista_texto_trava_dura: o erro de salvarGradeRevenda com obrigatorios_faltando dá o texto completo", async () => {
    const erro = faltaNcmCategoria("M1");
    const rpc = vi.fn(async () => ({ error: erro }));
    const e = await salvarGradeRevenda({
      modeloId: "M1",
      revBase: 5,
      conferida: { 1: { PP: 6 } },
      mudancas: { "1::P": 4 },
      lerServidor: vi.fn(async () => [{ variante_numero: 1, grades: { PP: 6 }, grade_total: 6 }]),
      rpc,
    }).catch((x) => x);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc.mock.calls[0]).toEqual(["salvar_grade_revenda", expect.objectContaining({ _modelo_id: "M1", _rev_base: 5 })]);
    expect(e).toBe(erro);
    expect(ehConflitoRev(e)).toBe(false);
    expect(textoErroSalvar(e)).toBe(`${GERAL} ${LISTA}`);
  });
});

describe("Importar dados (R7) — só a tradução", () => {
  it("textoRecusaObrigatoriosNoImportar: o texto geral + 'trazer todos de uma vez'; só a recusa de gravar", () => {
    expect(textoRecusaObrigatoriosNoImportar(faltaNcmCategoria(A))).toBe(`${GERAL} ${IMPORTAR}`);
    expect(textoRecusaObrigatoriosNoImportar(p0001(`obrigatorios_faltando_envio: ${A}=ncm_preenchido`))).toBeNull();
    expect(textoRecusaObrigatoriosNoImportar({ code: "23505", message: "duplicate key" })).toBeNull();
    expect(textoRecusaObrigatoriosNoImportar(p0001("import_alvo_invalido: modelo"))).toBeNull();
  });

  it("importar_linha_recusada_vira_erro_da_linha: a RPC da linha 2 de 3 recusa; 2 gravadas, 1 erro com o texto completo e a 3ª linha FOI enviada", async () => {
    const enviadas: string[] = [];
    const desc = {
      ...tecidoDescriptor,
      temFoto: false,
      rpc: async (_sb: unknown, ent: EntidadeAgregada) => {
        enviadas.push(String(ent.cabecalho.nome));
        if (ent.cabecalho.nome === "B") throw faltaNcmCategoria(A);
        return "complementado" as const;
      },
    };
    const ents = ["A", "B", "C"].map((n) => ({
      chave: n, cabecalho: { nome: n }, variantes: [{ cor_id: "x" }], problemas: [], raw: { __linha: 2 }, fotoNome: null, categoriaIds: [],
    })) as unknown as EntidadeAgregada[];
    const rep = await importar({} as never, desc as never, ents, new Map());
    expect(enviadas).toEqual(["A", "B", "C"]);
    expect(rep.complementados).toBe(2);
    expect(rep.erros).toBe(1);
    expect(rep.pulados).toBe(0); // a recusada é ERRO, nunca "pulado"
    const erro = rep.itens.find((i) => i.status === "erro")!;
    expect(erro.chave).toBe("B");
    expect(erro.motivo).toBe(`${GERAL} ${IMPORTAR}`);
    expect(rep.itens.filter((i) => i.status === "complementado").map((i) => i.chave)).toEqual(["A", "C"]);
  });

  it("a recusa nunca vira 'pulado' por acaso: o texto traduzido não passa pelo teste de duplicata", async () => {
    // O rótulo de um campo poderia conter 'duplicat'/'já exist' — a recusa de obrigatório é tratada ANTES do teste de duplicata.
    const desc = { ...tecidoDescriptor, temFoto: false, rpc: async () => { throw p0001(`obrigatorios_faltando: ${A}=ncm_preenchido`); } };
    const ents = [{ chave: "X", cabecalho: { nome: "X" }, variantes: [{ cor_id: "x" }], problemas: [], raw: { __linha: 2 }, fotoNome: null, categoriaIds: [] }] as unknown as EntidadeAgregada[];
    const rep = await importar({} as never, desc as never, ents, new Map());
    expect([rep.erros, rep.pulados]).toEqual([1, 0]);
  });

  it("recusa que não é de obrigatório segue como sempre (duplicata do banco = pulado; outro erro = erro)", async () => {
    const desc = {
      ...tecidoDescriptor,
      temFoto: false,
      rpc: async (_sb: unknown, ent: EntidadeAgregada) => {
        if (ent.cabecalho.nome === "D") throw { code: "23505", message: "duplicate key value" };
        throw p0001("Informe o nome do modelo.");
      },
    };
    const ents = ["D", "E"].map((n) => ({
      chave: n, cabecalho: { nome: n }, variantes: [{ cor_id: "x" }], problemas: [], raw: { __linha: 2 }, fotoNome: null, categoriaIds: [],
    })) as unknown as EntidadeAgregada[];
    const rep = await importar({} as never, desc as never, ents, new Map());
    expect([rep.pulados, rep.erros]).toEqual([1, 1]);
    expect(rep.itens.find((i) => i.chave === "E")?.motivo).toBe("Informe o nome do modelo.");
  });
});

describe("Integração (R7) — só a tradução", () => {
  const linhas = [
    { modeloId: A, nome: "Camisa Lino", ref: "CL01" },
    { modeloId: B, nome: "Vestido Maré", ref: "" },
    { modeloId: C, nome: "Saia", ref: null },
  ];

  it("integracao_recusa_lista_os_produtos: recusa com 2 ids → a mensagem lista os 2 pelo nome (e a REF, quando há)", () => {
    const e = p0001(`obrigatorios_faltando: ${A}=ncm_preenchido,categoria_definida;${B}=ncm_preenchido`);
    expect(textoErroSalvarIntegracao(e, linhas)).toBe(
      "2 produtos estão com campos obrigatórios vazios. Nada foi alterado. Camisa Lino (CL01): NCM, Categoria; Vestido Maré: NCM.",
    );
  });

  it("1 produto: concordância no singular; a lista continua nomeando o produto (o lote pode ter vários)", () => {
    expect(textoErroSalvarIntegracao(p0001(`obrigatorios_faltando: ${C}=ncm_preenchido`), linhas)).toBe(
      "1 produto está com campos obrigatórios vazios. Nada foi alterado. Saia: NCM.",
    );
  });

  it("id que não está nas linhas da tela nunca vira o id cru: 'Outro produto'", () => {
    const e = p0001(`obrigatorios_faltando: ${A}=ncm_preenchido;zzz-sumiu=categoria_definida`);
    expect(textoErroSalvarIntegracao(e, linhas)).toBe(
      "2 produtos estão com campos obrigatórios vazios. Nada foi alterado. Camisa Lino (CL01): NCM; Outro produto: Categoria.",
    );
    // `__proto__` como id (vem de texto do servidor) não quebra nem vaza
    const t = textoErroSalvarIntegracao(p0001("obrigatorios_faltando: __proto__=ncm_preenchido"), linhas);
    expect(t).toBe("1 produto está com campos obrigatórios vazios. Nada foi alterado. Outro produto: NCM.");
  });

  it("os cards que o banco não listou (+N) entram na conta e no 'E mais N'", () => {
    const e = p0001(`obrigatorios_faltando: ${A}=ncm_preenchido;+3`);
    expect(textoErroSalvarIntegracao(e, linhas)).toBe(
      "4 produtos estão com campos obrigatórios vazios. Nada foi alterado. Camisa Lino (CL01): NCM. E mais 3 produtos.",
    );
    expect(textoErroSalvarIntegracao(p0001(`obrigatorios_faltando: ${A}=ncm_preenchido;+1`), linhas)).toMatch(/E mais 1 produto\.$/);
  });

  it("lista longa: mostra 5 produtos e conta o resto", () => {
    const muitos = Array.from({ length: 8 }, (_, i) => ({ modeloId: `m${i}`, nome: `P${i}`, ref: null }));
    const e = p0001(`obrigatorios_faltando: ${muitos.map((m) => `${m.modeloId}=ncm_preenchido`).join(";")}`);
    expect(textoErroSalvarIntegracao(e, muitos)).toBe(
      "8 produtos estão com campos obrigatórios vazios. Nada foi alterado. P0: NCM; P1: NCM; P2: NCM; P3: NCM; P4: NCM. E mais 3 produtos.",
    );
  });

  it("nome vazio na tela não deixa a lista em branco", () => {
    expect(textoErroSalvarIntegracao(p0001(`obrigatorios_faltando: ${A}=ncm_preenchido`), [{ modeloId: A, nome: "  ", ref: "R1" }])).toBe(
      "1 produto está com campos obrigatórios vazios. Nada foi alterado. (sem nome) (R1): NCM.",
    );
  });

  it("40P01 (ordem card → produto da integracao_salvar, ruling da Task 5B): texto próprio, sem conflito", () => {
    const e = { code: "40P01", message: "deadlock detected" };
    expect(textoErroSalvarIntegracao(e, linhas)).toBe(INTEGRACAO_JUNTOS);
    expect(ehConflitoRev(e)).toBe(false);
    // o texto GERAL de 40P01 (outras telas) segue como é
    expect(mensagemErro(e)).toMatch(/Outra pessoa salvou ou excluiu este produto/);
  });

  it("o que não é recusa de obrigatório nem 40P01 devolve null (a tela cai no mensagemErro de sempre)", () => {
    for (const e of [
      { code: "42501", message: "integracao_sem_permissao:preco_venda" },
      { code: "P0409", message: "integracao_mudou: x" },
      p0001("integracao_nome_vazio"),
      p0001(`obrigatorios_faltando_envio: ${A}=ncm_preenchido`),
      new Error(`obrigatorios_faltando: ${A}=ncm_preenchido`), // sem P0001
      null,
      undefined,
    ]) expect(textoErroSalvarIntegracao(e, linhas), JSON.stringify(e)).toBeNull();
  });

  it("o Salvar relança a recusa COMO VEM (P0001, nunca vira P0409), chama o servidor 1 vez e não refaz nada", async () => {
    const erro = p0001(`obrigatorios_faltando: ${A}=ncm_preenchido;${B}=ncm_preenchido`);
    const produto = (id: string, nome: string) =>
      lerLista({ campos: [], produtos: [{ modelo_id: id, estado: "nao_integravel", rev: 3, raw: { nome, ref: `R-${id}`, fotos_modelo: [], tamanho_tipo: "letra" }, gates: {} }] }).produtos[0];
    const r1 = editar(novoRascunho(produto(A, "Camisa Lino")), "peso_kg", 0.3);
    const r2 = editar(novoRascunho(produto(B, "Vestido Maré")), "peso_kg", 0.4);
    const deps: DepsSalvar = {
      subirFoto: vi.fn(async () => "x"),
      apagarFotos: vi.fn(async () => undefined),
      salvar: vi.fn(async () => { throw erro; }),
      previaSkus: vi.fn(),
      aplicarSkus: vi.fn(),
    } as never;
    const e = await salvarIntegracao([r1, r2], deps).catch((x) => x);
    expect(e).toBe(erro);
    expect(ehConflitoRev(e)).toBe(false);
    expect(deps.salvar).toHaveBeenCalledTimes(1);
    expect(deps.previaSkus).not.toHaveBeenCalled();
    // as linhas da tela vêm dos rascunhos enviados: o texto lista os 2 pelo nome
    const linhasDaTela = [r1, r2].map((r) => ({ modeloId: r.modeloId, nome: r.valores.nome ?? r.nome, ref: r.valores.ref }));
    expect(textoErroSalvarIntegracao(e, linhasDaTela)).toBe(
      "2 produtos estão com campos obrigatórios vazios. Nada foi alterado. Camisa Lino (R-aaaaaaaa-0000-4000-8000-000000000001): NCM; Vestido Maré (R-bbbbbbbb-0000-4000-8000-000000000002): NCM.",
    );
    // nada do rascunho foi tocado (a função não recebe nem devolve rascunho)
    expect(r1.valores.peso_kg).toBe(0.3);
    expect(r2.valores.peso_kg).toBe(0.4);
  });
});
