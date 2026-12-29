// Recebimento confirmado na Expedição trava as etapas anteriores (Deploy F / 71º, Tarefa 3 — telas). Puro, sem banco:
//  - as funções de `src/lib/exp-trava.ts` (quando a tela trava, o que a tela trava);
//  - a tradução das 2 recusas do servidor em `mensagemErro` (`exp_recebimento_confirmado:` e `exp_pre_nao_finalizado:`);
//  - o payload de `salvar_terceirizados` com a regra "bloco travado vai com os valores LIDOS" (`comLidosSeTravado`), pelo Salvar de Serviços e pela edição rápida;
//  - anti-drift: `COLUNAS_TRAVADAS` = as colunas que o gatilho da migration 999930 compara (lidas do texto da migration).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  COLUNAS_TRAVADAS,
  PREFIXO_EXP_PRE,
  PREFIXO_EXP_TRAVA,
  TEXTO_EXP_PRE,
  TEXTO_EXP_TRAVA,
  blocoTravado,
  expedicaoTrava,
  linkFichaExpedicao,
  origemCongelada,
} from "@/lib/exp-trava";
import { mensagemErro } from "@/lib/erro-mensagem";
import { blocoDeLinha, blocoParaPayload, comLidosSeTravado, montarPayloadEdicaoRapida } from "@/lib/servicos-payload";

describe("expedicaoTrava", () => {
  it("interno + confirmado = true (origem nula = interno)", () => {
    expect(expedicaoTrava({ origem: "interno", statusCq: "confirmado" })).toBe(true);
    expect(expedicaoTrava({ origem: null, statusCq: "confirmado" })).toBe(true);
  });
  it("revenda, importado, pendente e leitura que não veio = false", () => {
    expect(expedicaoTrava({ origem: "revenda", statusCq: "confirmado" })).toBe(false);
    expect(expedicaoTrava({ origem: "importado", statusCq: "confirmado" })).toBe(false);
    expect(expedicaoTrava({ origem: "interno", statusCq: "pendente" })).toBe(false);
    expect(expedicaoTrava({ origem: "interno", statusCq: undefined })).toBe(false);
    expect(expedicaoTrava({ origem: "interno", statusCq: null })).toBe(false);
    expect(expedicaoTrava({ origem: undefined, statusCq: "confirmado" })).toBe(false);
    expect(expedicaoTrava({ origem: undefined, statusCq: undefined })).toBe(false);
  });
});

describe("origemCongelada (R1: em qualquer origem)", () => {
  it("confirmado = true, em interno, revenda e importado (a origem nem entra na conta)", () => {
    expect(origemCongelada({ statusCq: "confirmado" })).toBe(true);
  });
  it("pendente e leitura que não veio = false", () => {
    expect(origemCongelada({ statusCq: "pendente" })).toBe(false);
    expect(origemCongelada({ statusCq: undefined })).toBe(false);
    expect(origemCongelada({ statusCq: null })).toBe(false);
  });
});

describe("blocoTravado", () => {
  it("até a costura e categoria sem etapa = travado", () => {
    expect(blocoTravado({ trava: true, etapa: "ate_costura", ativo: true })).toBe(true);
    expect(blocoTravado({ trava: true, etapa: null, ativo: true })).toBe(true);
    expect(blocoTravado({ trava: true, etapa: undefined, ativo: true })).toBe(true);
  });
  it("pós-costura, inativo e trava desligada = livre", () => {
    expect(blocoTravado({ trava: true, etapa: "pos_costura", ativo: true })).toBe(false);
    expect(blocoTravado({ trava: true, etapa: "ate_costura", ativo: false })).toBe(false);
    expect(blocoTravado({ trava: false, etapa: "ate_costura", ativo: true })).toBe(false);
  });
});

describe("linkFichaExpedicao", () => {
  it("aponta para a ficha da Expedição do produto", () => {
    expect(linkFichaExpedicao("m-1")).toEqual({ to: "/expedicao/cq/$modeloId", params: { modeloId: "m-1" } });
  });
});

describe("mensagemErro: as duas recusas do banco viram português", () => {
  it("exp_recebimento_confirmado: devolve TEXTO_EXP_TRAVA", () => {
    const e = { code: "P0001", message: `${PREFIXO_EXP_TRAVA} desmarque a confirmacao na Expedicao antes de mudar` };
    expect(mensagemErro(e, "Erro ao salvar")).toBe(TEXTO_EXP_TRAVA);
  });
  it("exp_pre_nao_finalizado: devolve TEXTO_EXP_PRE (as 2 variantes do banco)", () => {
    expect(mensagemErro({ code: "P0001", message: `${PREFIXO_EXP_PRE} finalize os servicos ate a costura e envie o corte antes de confirmar o recebimento` }, "x")).toBe(TEXTO_EXP_PRE);
    expect(mensagemErro({ code: "P0001", message: `${PREFIXO_EXP_PRE} o produto voltou ao Desenvolvimento; envie-o de novo antes de confirmar o recebimento` }, "x")).toBe(TEXTO_EXP_PRE);
  });
  it("os textos fixos (o do coordenador, adendo 1) e os prefixos", () => {
    expect(TEXTO_EXP_TRAVA).toBe("O recebimento deste produto já foi confirmado na Expedição. Para mudar, desmarque antes a confirmação na Expedição.");
    expect(TEXTO_EXP_PRE).toBe("Para confirmar o recebimento, o corte precisa estar enviado, o produto não pode ter voltado ao Desenvolvimento e os serviços até a costura precisam estar finalizados.");
    expect(PREFIXO_EXP_TRAVA).toBe("exp_recebimento_confirmado:");
    expect(PREFIXO_EXP_PRE).toBe("exp_pre_nao_finalizado:");
  });
  it("outro P0001 em português segue passando direto", () => {
    expect(mensagemErro({ code: "P0001", message: "Alguma outra regra em português." }, "x")).toBe("Alguma outra regra em português.");
  });
});

describe("anti-drift: COLUNAS_TRAVADAS = o que o gatilho da 999930 compara", () => {
  it("as colunas da lista são as do texto da migration (comparadas como conjunto)", () => {
    const sql = readFileSync(fileURLToPath(new URL("../../supabase/migrations/20261231999930_exp_trava_etapas_anteriores.sql", import.meta.url)), "utf8");
    const ini = sql.indexOf("CREATE OR REPLACE FUNCTION public.fn_exp_trava_servico()");
    expect(ini, "fn_exp_trava_servico não achada na migration").toBeGreaterThan(0);
    const fim = sql.indexOf("$function$;", sql.indexOf("$function$", ini) + 10);
    const corpo = sql.slice(ini, fim);
    const marca = corpo.indexOf("colunas TRAVADAS, comparadas por valor");
    expect(marca, "o comentário das colunas travadas mudou de lugar: ajuste o teste").toBeGreaterThan(0);
    const trecho = corpo.slice(marca);
    const lidas = new Set([...trecho.matchAll(/\bOLD\.([a-z_]+)/g)].map((m) => m[1]));
    expect([...lidas].sort()).toEqual([...COLUNAS_TRAVADAS].sort());
  });
});

// ------------------------------------------------------------------------------------------------ roundtrip e bloco antigo
const CAD = "cad00000-0000-4000-8000-000000000001";
const A = "aaaa0000-0000-4000-8000-00000000000a";
const B = "bbbb0000-0000-4000-8000-00000000000b";

/** Linha como o PostgREST devolve (`select("*")`). `sobre` muda colunas. */
const linha = (id: string, sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
  id, cad_id: CAD, tenant_id: "t", rev: 3, ativo: true, interno: false, categoria_terceirizado_id: "cat-costura", empresa_id: "emp-1", representante_id: null, colaborador_id: null,
  preco_metro_unidade: 12.5, aprovado: false, quantidade_enviada: 100, quantidade_recebida: 90, quantidade_defeito: 2, desconto_total: 1, multa_total: 0, numero_parcelas: 1,
  data_enviado: "2026-10-01", data_prevista: "2026-10-20", data_entregue: "2026-10-25", status: "finalizado", observacao: "", aviamentos_enviados: [], tecidos_enviados: [],
  detalhado: false, grade_detalhe: {}, pt_data_saida: null, pt_data_entrada: null, pt_aprovacao: null, nf_saida: [], nf_entrada: [], peca_foto: false, peca_foto_previsao: null, peca_foto_data: null,
  ...sobre,
});

const GRADE = { "vt-1": { P: { enviada: 5, cortada: 5, recebida: 4, defeito: 1 }, M: { enviada: 3, cortada: 3, recebida: 3, defeito: 0 } } };

// Valor que o gatilho enxerga depois de normalizar nulo (NULL ≡ 0 nas quantidades, NULL ≡ {} na grade, NULL ≡ false em `detalhado`).
const norm = (r: Record<string, unknown>) => ({
  categoria_terceirizado_id: r.categoria_terceirizado_id ?? null,
  ativo: r.ativo,
  detalhado: Boolean(r.detalhado),
  quantidade_enviada: Number(r.quantidade_enviada ?? 0),
  quantidade_recebida: Number(r.quantidade_recebida ?? 0),
  quantidade_defeito: Number(r.quantidade_defeito ?? 0),
  data_enviado: r.data_enviado ?? null,
  data_prevista: r.data_prevista ?? null,
  data_entregue: r.data_entregue ?? null,
  grade_detalhe: r.detalhado ? (r.grade_detalhe && typeof r.grade_detalhe === "object" ? r.grade_detalhe : {}) : {},
});
const doPayload = (p: Record<string, unknown>) => ({
  categoria_terceirizado_id: p.categoria_terceirizado_id ?? null,
  ativo: p.ativo,
  detalhado: Boolean(p.detalhado),
  quantidade_enviada: Number(p.quantidade_enviada ?? 0),
  quantidade_recebida: Number(p.quantidade_recebida ?? 0),
  quantidade_defeito: Number(p.quantidade_defeito ?? 0),
  data_enviado: p.data_enviado ?? null,
  data_prevista: p.data_prevista ?? null,
  data_entregue: p.data_entregue ?? null,
  grade_detalhe: p.detalhado ? (p.grade_detalhe && typeof p.grade_detalhe === "object" ? p.grade_detalhe : {}) : {},
});

/** Uma linha-fixture para cada coluna travada, com NULL naquela coluna. */
const FIXTURES_NULL: Array<[string, Record<string, unknown>]> = [
  ["categoria_terceirizado_id", { categoria_terceirizado_id: null }],
  ["quantidade_enviada", { quantidade_enviada: null }],
  ["quantidade_recebida", { quantidade_recebida: null }],
  ["quantidade_defeito", { quantidade_defeito: null }],
  ["data_enviado", { data_enviado: null }],
  ["data_prevista", { data_prevista: null }],
  ["data_entregue", { data_entregue: null }],
  ["detalhado", { detalhado: null }],
  ["grade_detalhe (não destrinchado)", { grade_detalhe: null }],
  ["grade_detalhe (destrinchado)", { detalhado: true, grade_detalhe: null, quantidade_enviada: null, quantidade_recebida: null, quantidade_defeito: null }],
  ["tudo nulo", { quantidade_enviada: null, quantidade_recebida: null, quantidade_defeito: null, data_enviado: null, data_prevista: null, data_entregue: null, detalhado: null, grade_detalhe: null }],
];

describe("roundtrip_colunas_travadas: o payload leva, em cada coluna travada, o valor que o gatilho enxerga na linha", () => {
  for (const [nome, sobre] of FIXTURES_NULL) {
    it(`blocoParaPayload(blocoDeLinha(r)) com NULL em ${nome}`, () => {
      const r = linha(A, sobre);
      const p = { ...blocoParaPayload(blocoDeLinha(r)), ativo: r.ativo !== false };
      expect(doPayload(p)).toEqual(norm(r));
    });
    it(`montarPayloadEdicaoRapida (blocos que não são o editado) com NULL em ${nome}`, () => {
      const r = linha(A, sobre);
      const outro = linha(B);
      const { _blocos } = montarPayloadEdicaoRapida({ linhas: [r, outro], blocoId: B, campo: "data_enviado", valor: "2026-11-01" });
      expect(doPayload(_blocos.find((b) => b.id === A)!)).toEqual(norm(r));
    });
    it(`comLidosSeTravado com NULL em ${nome}: grade nunca sai null`, () => {
      const r = linha(A, sobre);
      const payload = { ...blocoParaPayload(blocoDeLinha(r)), ativo: r.ativo !== false };
      const lido = comLidosSeTravado({ payload, linha: r, travado: true });
      expect(doPayload(lido)).toEqual(norm(r));
      expect(lido.grade_detalhe).not.toBeNull();
    });
  }
});

describe("lidos_em_bloco_antigo: bloco DESTRINCHADO cuja quantidade gravada ≠ soma da grade", () => {
  // grade: enviada 8, recebida 7, defeito 1; mas a linha guarda 100 / 90 / 2 (dado antigo)
  const antiga = linha(A, { detalhado: true, grade_detalhe: GRADE });
  const outro = linha(B, { quantidade_enviada: 7 });

  it("sem trava segue a soma da grade (como sempre)", () => {
    const p = blocoParaPayload(blocoDeLinha(antiga));
    expect(p.quantidade_enviada).toBe(8);
    expect(p.quantidade_recebida).toBe(7);
    expect(p.quantidade_defeito).toBe(1);
    const sem = comLidosSeTravado({ payload: p, linha: antiga, travado: false });
    expect(sem).toEqual(p);
  });

  it("travado: o payload leva a quantidade GRAVADA (Salvar de Serviços)", () => {
    const p = blocoParaPayload(blocoDeLinha(antiga));
    const lido = comLidosSeTravado({ payload: p, linha: antiga, travado: true });
    expect(lido.quantidade_enviada).toBe(100);
    expect(lido.quantidade_recebida).toBe(90);
    expect(lido.quantidade_defeito).toBe(2);
    expect(lido.detalhado).toBe(true);
    expect(lido.grade_detalhe).toEqual(GRADE);
  });

  it("travado: só as colunas travadas voltam à linha; as livres seguem como a tela mandou", () => {
    const p = { ...blocoParaPayload({ ...blocoDeLinha(antiga), observacao: "mudei a observação", preco_metro_unidade: 99 }), ativo: true };
    const lido = comLidosSeTravado({ payload: p, linha: antiga, travado: true });
    expect(lido.observacao).toBe("mudei a observação");
    expect(lido.preco_metro_unidade).toBe(99);
    expect(lido.quantidade_enviada).toBe(100);
  });

  it("travado: o mesmo na edição rápida (blocos que não são o editado)", () => {
    const { _blocos } = montarPayloadEdicaoRapida({ linhas: [antiga, outro], blocoId: B, campo: "data_enviado", valor: "2026-11-01", travados: new Set([A]) });
    const a = _blocos.find((b) => b.id === A)!;
    expect(a.quantidade_enviada).toBe(100);
    expect(a.quantidade_recebida).toBe(90);
    expect(a.quantidade_defeito).toBe(2);
    // sem `travados`, a edição rápida segue a soma
    const { _blocos: sem } = montarPayloadEdicaoRapida({ linhas: [antiga, outro], blocoId: B, campo: "data_enviado", valor: "2026-11-01" });
    expect(sem.find((b) => b.id === A)!.quantidade_enviada).toBe(8);
  });

  it("edição rápida: o bloco editado leva o campo novo; só os OUTROS blocos travados voltam aos lidos", () => {
    const { _blocos } = montarPayloadEdicaoRapida({ linhas: [antiga, outro], blocoId: B, campo: "data_enviado", valor: "2026-11-01", travados: new Set([A, B]) });
    expect(_blocos.find((b) => b.id === B)!.data_enviado).toBe("2026-11-01");
    expect(_blocos.find((b) => b.id === A)!.quantidade_enviada).toBe(100);
  });

  it("linha inativa na edição rápida segue com `ativo: false`", () => {
    const inativa = linha("cccc0000-0000-4000-8000-00000000000c", { ativo: false });
    const { _blocos } = montarPayloadEdicaoRapida({ linhas: [antiga, inativa], blocoId: A, campo: "data_enviado", valor: "2026-11-01", travados: new Set([inativa.id as string]) });
    expect(_blocos.find((b) => b.id === inativa.id)!.ativo).toBe(false);
  });
});
