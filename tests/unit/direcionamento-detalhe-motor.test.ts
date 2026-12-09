// Reforma do Direcionamento — T3: o MOTOR vira a fonte do `plano` no detalhe (`DirecionamentoDetail`).
//
// Duas camadas, no estilo do projeto:
//  (1) COMPORTAMENTO do helper puro `src/lib/direcionamento/detalhe.ts` (monta a entrada do motor a partir do que a tela já
//      carrega; decide quando pode AUTO-preencher) — é aqui que mora a regra testável.
//  (2) Fiação da tela por asserção de FONTE (a rota é grande e depende de router/supabase/realtime; o resto da suíte já
//      testa essa tela assim — ver direcionamento-plano-fonte.test.ts).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { preencherComPlano } from "@/lib/direcionamento-plano";
import {
  deveAutoPreencher,
  ehGradeAcessorio,
  escolherFontePlano,
  montarEntradaMotor,
  planoPeloMotor,
  podeHidratar,
  podeMergear,
  tamanhosConfigurados,
  tamanhosDaTela,
  FALLBACK_TAMANHOS,
  tipoProdutoDaOrigem,
  type DadosDetalhe,
} from "@/lib/direcionamento/detalhe";
import { distribuir, distribuirComDetalhes } from "@/lib/direcionamento";
import {
  ID,
  REGRAS_ACESSORIO,
  REGRAS_AVE_RARA,
  TAM6,
} from "../fixtures/direcionamento-motor-casos";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const tela = readFileSync(
  ROOT + "src/routes/_authenticated/expedicao.direcionamento.$modeloId.tsx",
  "utf8",
);
const conta = (s: string) => tela.split(s).length - 1;

const LOJAS = [
  { id: ID.ECOM, nome: "E-commerce", ativo: true, is_default: true, ordem: 1 },
  { id: ID.MOEMA, nome: "Moema", ativo: true, is_default: false, ordem: 2 },
  { id: ID.DIAMOND, nome: "Diamond", ativo: true, is_default: false, ordem: 3 },
  { id: ID.MORUMBI, nome: "Morumbi", ativo: true, is_default: false, ordem: 4 },
  { id: ID.ATACADO, nome: "Atacado", ativo: false, is_default: false, ordem: 5 },
];
const REAL = [9, 10, 21, 22, 9, 10];
const gradeReal = (v: number[]) => Object.fromEntries(TAM6.map((t, i) => [t, v[i]]));

function dados(over: Partial<DadosDetalhe> = {}): DadosDetalhe {
  return {
    cadGrades: [{ variante_numero: 1, grades_reais: gradeReal(REAL) }],
    lojas: LOJAS,
    tamanhos: TAM6,
    tamanhoTipo: "letra",
    ordemConfigurada: TAM6,
    rotuloVariante: { 1: "1 - Vestido - Preto" },
    regras: REGRAS_AVE_RARA,
    leitura: null,
    modelo: {
      origem: "interno",
      categoria: "Vestido",
      linha: "Casual",
      colecao: "Verão",
      preco: 199.9,
      versao: 1,
    },
    ...over,
  };
}

const somaPorTam = (plano: NonNullable<ReturnType<typeof planoPeloMotor>["plano"]>, vn: number) => {
  const out: Record<string, number> = {};
  for (const c of plano.celulas)
    if (c.variante_numero === vn)
      for (const [t, q] of Object.entries(c.grades)) out[t] = (out[t] ?? 0) + q;
  return out;
};

describe("montarEntradaMotor — o que a tela já tem vira a entrada do motor", () => {
  it("grade real por variante, variantes com o rótulo da tela, lojas no shape do plano", () => {
    const e = montarEntradaMotor(dados());
    expect(e.gradeReal).toEqual({ 1: gradeReal(REAL) });
    expect(e.variantes).toEqual([
      {
        variante_numero: 1,
        variante_tecido_id: null,
        cor_nome: "1 - Vestido - Preto",
        apelido_nome: null,
      },
    ]);
    expect(e.lojas[0]).toEqual({
      loja_id: ID.ECOM,
      nome: "E-commerce",
      ativo: true,
      is_default: true,
      ordem: 1,
    });
    expect(e.lojas).toHaveLength(5); // inativas vão junto: o motor as ignora em silêncio
    expect(e.tamanhos).toEqual(TAM6);
    expect(e.tamanho_tipo).toBe("letra");
    expect(e.regras).toBe(REGRAS_AVE_RARA); // jsonb CRU: o motor re-filtra
  });

  it("produto para as condições: nº de cores, categoria, linha, coleção, tipo e preço (o que não houver fica undefined)", () => {
    const e = montarEntradaMotor(
      dados({
        cadGrades: [
          { variante_numero: 1, grades_reais: gradeReal(REAL) },
          { variante_numero: 2, grades_reais: gradeReal(REAL) },
        ],
      }),
    );
    expect(e.produto).toEqual({
      num_cores: 2,
      categoria: "Vestido",
      linha: "Casual",
      colecao: "Verão",
      tipo_produto: "interno",
      eh_repeticao: false, // dados() não passa `versao` no modelo → ver teste próprio abaixo; aqui versao=1
      preco: 199.9,
    });
    const vazio = montarEntradaMotor(
      dados({
        modelo: { origem: null, categoria: null, linha: "  ", colecao: undefined, preco: null },
      }),
    );
    expect(vazio.produto).toEqual({
      num_cores: 1,
      categoria: undefined,
      linha: undefined,
      colecao: undefined,
      tipo_produto: "interno", // origem ausente = interno (mesma regra do resto do sistema)
      eh_repeticao: undefined, // versão desconhecida: a condição não vale (nunca chuta)
      preco: undefined,
    });
  });

  it("eh_repeticao: é REPETIÇÃO quando modelos.versao > 1 (mesma coluna da 'Versão' do Exportar); v1 / sem versão não", () => {
    const rep = (versao: number | null | undefined) =>
      montarEntradaMotor(dados({ modelo: { origem: "interno", versao } })).produto?.eh_repeticao;
    expect(rep(1)).toBe(false);
    expect(rep(2)).toBe(true);
    expect(rep(5)).toBe(true);
    expect(rep(0)).toBe(false);
    expect(rep(null)).toBeUndefined();
    expect(rep(undefined)).toBeUndefined();
    expect(rep(Number.NaN)).toBeUndefined();
  });

  it("eh_repeticao ponta a ponta: a MESMA regra distribui diferente para versão 1 e versão 2", () => {
    const regras = [
      { tipo: "proporcao", lojas: [ID.MOEMA], params: { qtd: 1 } },
      { tipo: "condicao", lojas: [ID.MOEMA], params: { condicoes: [{ campo: "eh_repeticao", op: "=", valor: true }] } },
    ];
    const moema = (versao: number) => {
      const r = planoPeloMotor(dados({ regras, modelo: { origem: "interno", versao } }));
      let t = 0;
      for (const c of r.plano?.celulas ?? [])
        if (c.loja_id === ID.MOEMA) for (const q of Object.values(c.grades)) t += q;
      return t;
    };
    expect(moema(1)).toBe(0);
    expect(moema(2)).toBeGreaterThan(0);
  });

  it("leitura: jsonb cru é normalizado (null/ausente → padrão da marca)", () => {
    expect(montarEntradaMotor(dados({ leitura: null })).leitura).toEqual({
      margem: 3,
      limiar: 0.08,
      opcao4x: true,
    });
    expect(
      montarEntradaMotor(dados({ leitura: { margem: 5, limiar: 0.1, opcao4x: false } })).leitura,
    ).toEqual({ margem: 5, limiar: 0.1, opcao4x: false });
  });

  it("tipo do produto vem da origem: interno | revenda | importado", () => {
    expect(tipoProdutoDaOrigem(null)).toBe("interno");
    expect(tipoProdutoDaOrigem("interno")).toBe("interno");
    expect(tipoProdutoDaOrigem("revenda")).toBe("revenda");
    expect(tipoProdutoDaOrigem("importado")).toBe("importado");
    expect(tipoProdutoDaOrigem("qualquer")).toBe("interno");
  });
});

describe("acessório (grade UN): a tela passa ehAcessorio certo", () => {
  it("detecção: só quando a grade inteira é um único tamanho UN", () => {
    expect(ehGradeAcessorio(["UN"])).toBe(true);
    expect(ehGradeAcessorio([" un "])).toBe(true);
    expect(ehGradeAcessorio(["UN|UN"])).toBe(true);
    expect(ehGradeAcessorio(["P", "M"])).toBe(false);
    expect(ehGradeAcessorio(["UN", "P"])).toBe(false);
    expect(ehGradeAcessorio([])).toBe(false);
  });

  it("montarEntradaMotor liga ehAcessorio com tamanhos ['UN'] e desliga com a grade de roupa", () => {
    expect(
      montarEntradaMotor(
        dados({ tamanhos: ["UN"], cadGrades: [{ variante_numero: 1, grades_reais: { UN: 12 } }] }),
      ).ehAcessorio,
    ).toBe(true);
    expect(montarEntradaMotor(dados()).ehAcessorio).toBe(false);
  });

  it("no acessório as regras de TAMANHO não mudam o resultado (só a quantidade total vale) e Σ = real", () => {
    const base = dados({
      tamanhos: ["UN"],
      cadGrades: [{ variante_numero: 1, grades_reais: { UN: 30 } }],
      regras: REGRAS_ACESSORIO,
    });
    const r = planoPeloMotor(base);
    expect(r.plano).not.toBeNull();
    expect(somaPorTam(r.plano!, 1)).toEqual({ UN: 30 });
    // tirando as regras de tamanho o resultado é o mesmo
    const soQtd = REGRAS_ACESSORIO.filter(
      (x) => !["umportam", "maxtam", "substtam", "central", "arredonda"].includes(x.tipo),
    );
    const r2 = planoPeloMotor({ ...base, regras: soQtd });
    expect(r.plano!.celulas).toEqual(r2.plano!.celulas);
  });
});

describe("planoPeloMotor — a nova fonte do plano", () => {
  it("interno: Σ por tamanho = grade real e cada loja ATIVA tem célula; a inativa não recebe nada", () => {
    const { plano, motivo } = planoPeloMotor(dados());
    expect(motivo).toBeNull();
    expect(plano).not.toBeNull();
    expect(somaPorTam(plano!, 1)).toEqual(gradeReal(REAL));
    expect(plano!.celulas.some((c) => c.loja_id === ID.ATACADO)).toBe(false);
    expect(plano!.lojas.map((l) => l.loja_id)).toContain(ID.ATACADO);
  });

  it("PA/PI (revenda/importado) ENTRAM: ganham plano, não 'produto comprado fica fora'", () => {
    for (const origem of ["revenda", "importado"]) {
      const r = planoPeloMotor(
        dados({ modelo: { origem, categoria: null, linha: null, colecao: null, preco: null } }),
      );
      expect(r.motivo).toBeNull();
      expect(r.plano).not.toBeNull();
      expect(somaPorTam(r.plano!, 1)).toEqual(gradeReal(REAL));
    }
  });

  it("o tipo do produto chega às condições (regra 'só para revenda' acerta o comprado e não o interno)", () => {
    const regras = [
      { tipo: "minimo", lojas: [ID.ECOM], params: { min: 8 } },
      { tipo: "proporcao", lojas: [ID.MOEMA], params: { qtd: 1 } },
      {
        tipo: "condicao",
        lojas: [ID.MOEMA],
        params: { condicoes: [{ campo: "tipo_produto", op: "=", valor: "revenda" }] },
      },
    ];
    const moema = (origem: string) => {
      const p = planoPeloMotor(
        dados({
          regras,
          modelo: { origem, categoria: null, linha: null, colecao: null, preco: null },
        }),
      ).plano!;
      return p.celulas
        .filter((c) => c.loja_id === ID.MOEMA)
        .reduce((s, c) => s + Object.values(c.grades).reduce((a, q) => a + q, 0), 0);
    };
    expect(moema("revenda")).toBeGreaterThan(0);
    expect(moema("interno")).toBe(0);
  });

  it("sem regras ATIVAS não há plano (nada de despejar tudo na loja default): motivo 'sem_regras'", () => {
    expect(planoPeloMotor(dados({ regras: [] }))).toEqual({ plano: null, motivo: "sem_regras" });
    expect(planoPeloMotor(dados({ regras: null }))).toEqual({ plano: null, motivo: "sem_regras" });
    expect(
      planoPeloMotor(
        dados({
          regras: [{ tipo: "minimo", lojas: [ID.ECOM], params: { min: 8 }, pausada: true }],
        }),
      ).motivo,
    ).toBe("sem_regras");
    expect(planoPeloMotor(dados({ regras: [{ tipo: "tipo-que-nao-existe" }] })).motivo).toBe(
      "sem_regras",
    );
  });

  it("sem grade real ou sem loja ativa: sem plano, com o motivo certo", () => {
    expect(planoPeloMotor(dados({ cadGrades: [] }))).toEqual({
      plano: null,
      motivo: "sem_grade_real",
    });
    expect(planoPeloMotor(dados({ lojas: LOJAS.map((l) => ({ ...l, ativo: false })) }))).toEqual({
      plano: null,
      motivo: "sem_lojas",
    });
  });

  it("é o MESMO resultado de chamar o motor direto (a tela não reimplementa regra)", () => {
    const d = dados();
    expect(planoPeloMotor(d).plano).toEqual(distribuir(montarEntradaMotor(d)));
  });

  it("expõe a proporção LIDA por variante (as `leituras` do motor), sem mudar o plano", () => {
    const d = dados();
    const r = planoPeloMotor(d);
    const direto = distribuirComDetalhes(montarEntradaMotor(d));
    expect(r.leituras).toEqual(direto.leituras);
    expect(r.plano).toEqual(direto.plano);
    expect(r.leituras?.[1]?.proporcao.length).toBe(TAM6.length);
  });

  it("sem plano não há leituras", () => {
    expect(planoPeloMotor(dados({ regras: [] })).leituras).toBeUndefined();
  });

  it("alimenta o preencherComPlano que já existe: tudo bate com a Grade Real, nenhuma pendência", () => {
    const { plano } = planoPeloMotor(dados());
    const r = preencherComPlano({
      variantes: [{ variante_numero: 1, real: gradeReal(REAL) }],
      tamanhos: TAM6,
      lojas: LOJAS.map((l) => ({ id: l.id })),
      podeEditar: (id) => LOJAS.find((l) => l.id === id)!.ativo,
      plano,
      base: {},
    });
    expect(r.pendentes).toEqual([]);
    for (const t of TAM6) {
      const s = LOJAS.reduce((a, l) => a + (r.linhas[1]?.[l.id]?.[t] ?? 0), 0);
      expect(s).toBe(gradeReal(REAL)[t]);
    }
  });
});

describe("escolherFontePlano — com regras vale o MOTOR; sem regras, o plano do Plan. Tecido (RPC) como sempre foi (reforma ADITIVA)", () => {
  const motor = planoPeloMotor(dados()).plano!;
  const rpc = { ...motor, tamanhos: ["RPC"] }; // marcador: um plano "do Plan. Tecido" distinguível do motor
  const base = {
    temRegras: true,
    travado: false,
    planoMotor: motor,
    motivoMotor: null,
    planoRpc: rpc,
    motivoRpc: null,
  } as const;

  it("com regras ativas → motor (fonte 'regras'), ignora a RPC", () => {
    expect(escolherFontePlano(base)).toEqual({ plano: motor, motivo: null, fonte: "regras" });
  });
  it("sem regras → RPC (fonte 'plano_tecido'): comportamento de antes da reforma", () => {
    expect(escolherFontePlano({ ...base, temRegras: false })).toEqual({
      plano: rpc,
      motivo: null,
      fonte: "plano_tecido",
    });
  });
  it("sem regras e comprado (RPC sem plano, motivo 'comprado') → segue sem plano, como hoje", () => {
    expect(
      escolherFontePlano({ ...base, temRegras: false, planoRpc: null, motivoRpc: "comprado" }),
    ).toEqual({
      plano: null,
      motivo: "comprado",
      fonte: "plano_tecido",
    });
  });
  it("sem regras e RPC ainda sem resposta → sem plano, motivo padrão da RPC", () => {
    expect(
      escolherFontePlano({ ...base, temRegras: false, planoRpc: null, motivoRpc: null }).motivo,
    ).toBe("sem_distribuicao");
  });
  it("com regras mas o motor sem plano (ex.: sem grade real) → sem plano com o motivo do MOTOR (não cai na RPC)", () => {
    expect(
      escolherFontePlano({ ...base, planoMotor: null, motivoMotor: "sem_grade_real" }),
    ).toEqual({
      plano: null,
      motivo: "sem_grade_real",
      fonte: "regras",
    });
  });
  it("confirmado e travado → plano null nas DUAS fontes (o salvo está congelado)", () => {
    expect(escolherFontePlano({ ...base, travado: true }).plano).toBeNull();
    expect(escolherFontePlano({ ...base, travado: true, temRegras: false }).plano).toBeNull();
  });
});

describe("I2/S2/S3 — o motor é POSICIONAL: sem a ORDEM configurada (`tenant_config.tamanhos_grade`) não há plano (ordem errada seria MUDA)", () => {
  it("S3: a ordem vem do DADO — null/undefined/[]/não-lista/itens vazios NÃO contam como configurada (loja sem linha de config incluída)", () => {
    expect(tamanhosConfigurados(null)).toBeNull();
    expect(tamanhosConfigurados(undefined)).toBeNull();
    expect(tamanhosConfigurados([])).toBeNull();
    expect(tamanhosConfigurados("PP,P")).toBeNull();
    expect(tamanhosConfigurados(["", "  "])).toBeNull();
    expect(tamanhosConfigurados([" PP ", "P", 38])).toEqual(["PP", "P", "38"]);
  });
  it("sem ordem configurada → sem plano, motivo 'sem_tamanhos' (nunca a ordem de fallback)", () => {
    expect(planoPeloMotor(dados({ ordemConfigurada: null }))).toEqual({
      plano: null,
      motivo: "sem_tamanhos",
    });
    expect(planoPeloMotor(dados({ ordemConfigurada: [] }))).toEqual({
      plano: null,
      motivo: "sem_tamanhos",
    });
  });
  it("com a ordem configurada cobrindo a grade o plano sai normalmente", () => {
    expect(planoPeloMotor(dados({ ordemConfigurada: TAM6 })).plano).not.toBeNull();
  });
  it("S2: tamanho PRESENTE na grade real mas FORA da ordem configurada → recusa (sem append silencioso de 'extras')", () => {
    const grade = { PPP: 2, PP: 2, P: 4, M: 4, G: 2, GG: 2 };
    const r = planoPeloMotor(
      dados({
        ordemConfigurada: ["PP", "P", "M", "G", "GG"],
        tamanhos: ["PP", "P", "M", "G", "GG", "PPP"],
        cadGrades: [{ variante_numero: 1, grades_reais: grade }],
      }),
    );
    expect(r).toEqual({ plano: null, motivo: "sem_tamanhos" });
    // a MESMA grade com a ordem correta distribui
    expect(
      planoPeloMotor(dados({ cadGrades: [{ variante_numero: 1, grades_reais: grade }] })).plano,
    ).not.toBeNull();
  });
  it("S2: vale para QUALQUER variante (não só a primeira)", () => {
    const r = planoPeloMotor(
      dados({
        cadGrades: [
          { variante_numero: 1, grades_reais: gradeReal(REAL) },
          { variante_numero: 2, grades_reais: { ...gradeReal(REAL), XG: 3 } },
        ],
      }),
    );
    expect(r.motivo).toBe("sem_tamanhos");
  });
  it("acessório (grade UN) é isento: 'UN' não está em tamanhos_grade e mesmo assim distribui", () => {
    const r = planoPeloMotor(
      dados({
        tamanhos: ["UN"],
        ordemConfigurada: TAM6,
        cadGrades: [{ variante_numero: 1, grades_reais: { UN: 30 } }],
        regras: REGRAS_ACESSORIO,
      }),
    );
    expect(r.plano).not.toBeNull();
  });
});

describe("fonte ÚNICA da ordem dos tamanhos (fecha o parser differential config × colunas × motor)", () => {
  const g = (obj: Record<string, number>) => [{ variante_numero: 1, grades_reais: obj }];

  it("config com espaço nas pontas normaliza e CASA: '  M ' vira 'M' na ordem, nas colunas e no motor", () => {
    const ordem = tamanhosConfigurados(["  PP", "P ", "  M ", "G", " GG"])!;
    expect(ordem).toEqual(["PP", "P", "M", "G", "GG"]);
    const grade = { PP: 2, P: 2, M: 4, G: 2, GG: 2 };
    const colunas = tamanhosDaTela(ordem, g(grade));
    expect(colunas).toEqual(["PP", "P", "M", "G", "GG"]);
    const r = planoPeloMotor(
      dados({ ordemConfigurada: ordem, tamanhos: colunas, cadGrades: g(grade) }),
    );
    expect(r.plano).not.toBeNull();
    expect(r.plano!.tamanhos).toEqual(colunas); // ordem do motor == ordem exibida
  });

  it("as colunas exibidas saem da MESMA lista normalizada que o motor usa — nunca do jsonb cru", () => {
    // o jsonb cru ('  M ') não casaria com a chave 'M' da grade; a lista normalizada casa
    const cru = ["PP", "P", "  M ", "G"];
    const grade = g({ PP: 1, P: 1, M: 1, G: 1 });
    expect(tamanhosDaTela(tamanhosConfigurados(cru), grade)).toEqual(["PP", "P", "M", "G"]);
  });

  it("sem ordem configurada (null) as colunas caem no fallback de EXIBIÇÃO, mas o motor NÃO roda", () => {
    const colunas = tamanhosDaTela(null, g({ PP: 1, P: 1 }));
    expect(colunas).toEqual(["PP", "P"]);
    expect(FALLBACK_TAMANHOS).toEqual(["PP", "P", "M", "G", "GG"]);
    expect(
      planoPeloMotor(
        dados({ ordemConfigurada: null, tamanhos: colunas, cadGrades: g({ PP: 1, P: 1 }) }),
      ).motivo,
    ).toBe("sem_tamanhos");
  });

  it("grade vazia → colunas = a ordem inteira (como antes)", () => {
    expect(tamanhosDaTela(["P", "M"], [])).toEqual(["P", "M"]);
  });

  it("tamanho da grade FORA da ordem configurada: a coluna aparece (a pessoa vê o dado), mas o motor recusa", () => {
    const grade = g({ PPP: 2, PP: 2, P: 4, M: 4, G: 2, GG: 2 });
    const colunas = tamanhosDaTela(["PP", "P", "M", "G", "GG"], grade);
    expect(colunas).toEqual(["PP", "P", "M", "G", "GG", "PPP"]); // extra no fim, só p/ exibição
    expect(
      planoPeloMotor(
        dados({
          ordemConfigurada: ["PP", "P", "M", "G", "GG"],
          tamanhos: colunas,
          cadGrades: grade,
        }),
      ).motivo,
    ).toBe("sem_tamanhos");
  });

  it("chave da grade com espaço nas pontas é AMBÍGUA (a tela e o servidor usam a chave crua): recusa em vez de adivinhar", () => {
    const grade = g({ PP: 2, P: 2, " M": 4, G: 2, GG: 2 });
    const r = planoPeloMotor(
      dados({
        ordemConfigurada: ["PP", "P", "M", "G", "GG"],
        tamanhos: ["PP", "P", "G", "GG", " M"],
        cadGrades: grade,
      }),
    );
    expect(r).toEqual({ plano: null, motivo: "sem_tamanhos" });
  });

  it("`tamanhos` tem de ser PROJEÇÃO EM ORDEM da ordem configurada: fora de ordem / duplicado / apensado → recusa", () => {
    const grade = g({ PP: 2, P: 2, M: 4, G: 2, GG: 2 });
    const base = { ordemConfigurada: ["PP", "P", "M", "G", "GG"], cadGrades: grade };
    expect(
      planoPeloMotor(dados({ ...base, tamanhos: ["PP", "P", "M", "G", "GG"] })).plano,
    ).not.toBeNull();
    expect(planoPeloMotor(dados({ ...base, tamanhos: ["PP", "M", "G"] })).plano).not.toBeNull(); // subsequência com buracos vale
    expect(planoPeloMotor(dados({ ...base, tamanhos: ["P", "PP", "M", "G", "GG"] })).motivo).toBe(
      "sem_tamanhos",
    ); // trocado
    expect(
      planoPeloMotor(dados({ ...base, tamanhos: ["PP", "P", "P", "M", "G", "GG"] })).motivo,
    ).toBe("sem_tamanhos"); // duplicado
    expect(
      planoPeloMotor(dados({ ...base, tamanhos: ["PP", "P", "M", "G", "GG", "XG"] })).motivo,
    ).toBe("sem_tamanhos"); // apensado
  });

  it("acessório (UN) segue isento da checagem de ordem/projeção", () => {
    const r = planoPeloMotor(
      dados({ tamanhos: ["UN"], ordemConfigurada: TAM6, cadGrades: g({ UN: 10 }) }),
    );
    expect(r.plano).not.toBeNull();
  });

  it("invariante: sempre que o motor roda, a ordem dele == a ordem exibida (mesma fonte)", () => {
    const configs = [TAM6, ["PP", "P", "M", "G", "GG"], ["34", "36", "38", "40"], ["  M ", "G"]];
    for (const cfg of configs) {
      const ordem = tamanhosConfigurados(cfg)!;
      for (let k = 1; k <= ordem.length; k++) {
        const usados = ordem.slice(0, k);
        const grade = g(Object.fromEntries(usados.map((t, i) => [t, 2 + (i % 3)])));
        const colunas = tamanhosDaTela(ordem, grade);
        const { plano } = planoPeloMotor(
          dados({ ordemConfigurada: ordem, tamanhos: colunas, cadGrades: grade }),
        );
        expect(plano).not.toBeNull();
        expect(plano!.tamanhos).toEqual(colunas);
      }
    }
  });
});

describe("S1/I1 — merge e hidratação são decisões SEPARADAS: referência (tamanhos/regras/modelo/plano) nunca bloqueia o merge", () => {
  const ok = {
    grades: { fetched: true, fetching: false, ok: true },
    existing: { fetched: true, fetching: false, ok: true },
    lojas: { fetched: true, ok: true },
  };
  const hid = {
    ...ok,
    regrasOk: true,
    modeloOk: true,
    tamanhosAssentou: true,
    usaMotor: false,
    planoFetched: true,
  };

  it("podeMergear: só grade + existing + lojas — tabela-verdade", () => {
    expect(podeMergear(ok)).toBe(true);
    expect(podeMergear({ ...ok, grades: { ...ok.grades, fetching: true } })).toBe(false);
    expect(podeMergear({ ...ok, grades: { ...ok.grades, ok: false } })).toBe(false);
    expect(podeMergear({ ...ok, grades: { ...ok.grades, fetched: false } })).toBe(false);
    expect(podeMergear({ ...ok, existing: { ...ok.existing, fetching: true } })).toBe(false);
    expect(podeMergear({ ...ok, existing: { ...ok.existing, ok: false } })).toBe(false);
    expect(podeMergear({ ...ok, lojas: { fetched: true, ok: false } })).toBe(false);
    expect(podeMergear({ ...ok, lojas: { fetched: false, ok: true } })).toBe(false);
  });
  it("podeMergear NÃO conhece tamanhos/regras/modelo/plano (o contrato não os aceita)", () => {
    expect(podeMergear.length).toBe(1);
    // mesmo com tudo de referência 'ruim' o merge segue liberado — a função só olha as 3 fontes do payload
    expect(
      podeMergear({
        ...ok,
        ...({
          tamanhosAssentou: false,
          regrasOk: false,
          modeloOk: false,
          planoFetched: false,
        } as object),
      }),
    ).toBe(true);
  });
  it("podeHidratar = podeMergear + tamanhos + regras + modelo + (motor || RPC já respondeu) — tabela-verdade", () => {
    expect(podeHidratar(hid)).toBe(true);
    expect(podeHidratar({ ...hid, grades: { ...ok.grades, fetching: true } })).toBe(false); // herda o merge
    expect(podeHidratar({ ...hid, existing: { ...ok.existing, ok: false } })).toBe(false);
    expect(podeHidratar({ ...hid, tamanhosAssentou: false })).toBe(false);
    expect(podeHidratar({ ...hid, regrasOk: false })).toBe(false);
    expect(podeHidratar({ ...hid, modeloOk: false })).toBe(false);
    expect(podeHidratar({ ...hid, planoFetched: false })).toBe(false); // sem regras: espera a RPC na 1ª carga
    expect(podeHidratar({ ...hid, planoFetched: false, usaMotor: true })).toBe(true); // com regras a RPC não gateia
  });
  it("RPC do plano em refetch não aparece em NENHUMA das duas decisões (sem `planoFetching`)", () => {
    expect("planoFetching" in hid).toBe(false);
    expect(podeMergear(ok)).toBe(true);
    expect(podeHidratar(hid)).toBe(true);
  });
});

describe("deveAutoPreencher — a guarda de quando o motor pode rodar SOZINHO (na abertura)", () => {
  const ok = {
    temPlano: true,
    linhasSalvas: 0,
    statusServidor: "pendente" as string | null,
    readOnly: false,
  };
  it("não confirmado + sem direcionamento_lojas salvo + com plano → auto-preenche", () => {
    expect(deveAutoPreencher(ok)).toBe(true);
    expect(deveAutoPreencher({ ...ok, statusServidor: null })).toBe(true);
  });
  it("CONFIRMADO ('separado') NUNCA auto-roda — mostra o salvo", () => {
    expect(deveAutoPreencher({ ...ok, statusServidor: "separado" })).toBe(false);
  });
  it("com linhas salvas (rascunho) NUNCA auto-roda — mostra o salvo", () => {
    expect(deveAutoPreencher({ ...ok, linhasSalvas: 1 })).toBe(false);
    expect(deveAutoPreencher({ ...ok, linhasSalvas: 7 })).toBe(false);
  });
  it("sem plano ou só-leitura não auto-preenche", () => {
    expect(deveAutoPreencher({ ...ok, temPlano: false })).toBe(false);
    expect(deveAutoPreencher({ ...ok, readOnly: true })).toBe(false);
  });
});

describe("fiação da tela (asserção de fonte)", () => {
  it("lê as regras da loja por query própria que LANÇA o erro e gateia a hidratação", () => {
    expect(tela).toContain('queryKey: ["dir-regras", tenantId]');
    expect(tela).toContain("direcionamento_regras, direcionamento_leitura");
    expect(tela).toMatch(/dir-regras[\s\S]{0,700}if \(error\) throw error;/);
    expect(tela).toContain("regrasOk");
    expect(tela).toContain("regrasErrored");
    expect(tela).toContain("refetchRegras()");
  });

  it("a fonte do plano é escolhida pelo helper: motor com regras, RPC do Plan. Tecido sem regras (fallback aditivo)", () => {
    expect(tela).toContain('from "@/lib/direcionamento/detalhe"');
    expect(tela).toContain("planoPeloMotor(");
    expect(tela).toContain("escolherFontePlano({");
    expect(tela).toContain("planoRpc: planoResp?.plano ?? null");
    expect(tela).toContain("motivoRpc: planoResp?.motivo_sem_plano ?? null");
    expect(tela).not.toContain("const plano = planoResp?.plano");
  });

  it("sem regras a hidratação volta a esperar a RPC (como antes); com regras ela não gateia", () => {
    expect(tela).toContain("podeHidratar({");
    expect(tela).toContain("podeMergear({");
    expect(tela).not.toContain("dadosAssentados");
    expect(tela).not.toContain("(usaMotor || (planoFetched && !planoFetching))");
    expect(tela).toContain(
      "if (!hydrateSettled || regrasFetching || modeloFetching || lojasFetching || (!usaMotor && planoFetching)) return;",
    );
  });

  it("auto-preenche pela guarda pura (confirmado/rascunho salvo nunca auto-rodam)", () => {
    expect(tela).toContain("const preencher = deveAutoPreencher({");
    expect(tela).toContain("statusServidor: (cad as any)?.direcionamento_status ?? null");
    expect(tela).toContain("linhasSalvas: (existing as any[]).length");
    // a guarda antiga inline saiu (uma só fonte da regra)
    expect(tela).not.toContain('(cad as any)?.direcionamento_status !== "separado" && !readOnly');
  });

  it("eh_repeticao: a tela lê modelos.versao no select do modelo e repassa ao helper puro (que deriva versao > 1)", () => {
    const sel = tela.match(/from\("modelos"\) as any\)\.select\("([^"]*)"\)\.eq\("id", modeloId\)/);
    expect(sel, "select do modelo não achado").not.toBeNull();
    expect(sel![1].split(",").map((c) => c.trim())).toContain("versao");
    expect(tela).toContain("versao: (modelo as any)?.versao,");
  });

  it("travado (confirmado, fora de 'Editar') não mostra plano nem anotações de plano", () => {
    expect(tela).toContain("travado: travadoPelaConfirmacao,");
  });

  it("rótulo do botão acompanha a fonte: 'Recalcular pelas regras' (motor) | 'Preencher com o plano' (Plan. Tecido, sem regras)", () => {
    // o botão agora vive na barra de ação ACIMA dos cards de cor (o bloco "Plano de distribuição do modelo" foi removido)
    expect(tela).toContain('fontePlano === "regras" || usaMotor ? "Recalcular pelas regras" : "Preencher com o plano"');
    expect(tela).not.toContain("PlanoDoModeloCard");
    expect(tela).toContain("onClick={() => (temNumero ? setConfirmarPreencher(true) : preencherAgora())}");
    expect(tela).toContain(
      'fontePlano === "regras" ? "Recalcular pelas regras?" : "Preencher com o plano?"',
    );
  });

  it("servidor intocado (#10): Salvar e Confirmar seguem mandando o MESMO payload de estado completo", () => {
    expect(conta("_rows: buildRows(), _rev_base: { dir: revRef.current }")).toBe(2);
    expect(tela).toContain('"salvar_direcionamento"');
    expect(tela).toContain('"confirmar_direcionamento"');
  });

  it("S1: o effect de MERGE usa só podeMergear; a HIDRATAÇÃO usa podeHidratar (que inclui tamanhos/regras/modelo)", () => {
    expect(tela).toContain(
      "if (!hydrated || reseedingRef.current || !cad?.id || !mergeSettled) return;",
    );
    expect(tela).toContain(
      "if (!hydrateSettled || regrasFetching || modeloFetching || lojasFetching || (!usaMotor && planoFetching)) return;",
    );
    expect(tela).toContain("hydrated, hydrateSettled, regrasFetching");
  });

  it("S1: Salvar/Confirmar travam sem a ordem dos tamanhos carregada (`tamanhosAssentou`) — 3 botões", () => {
    expect(conta("|| !tenantId || !tamanhosAssentou}")).toBe(3);
  });

  it("fonte única: o memo `tamanhos` da rota delega a `tamanhosDaTela(ordemTamanhos, …)` e não re-lê o jsonb cru", () => {
    expect(tela).toContain("tamanhosDaTela(ordemTamanhos, cadGrades as any[])");
    expect(tela).not.toContain("cfg.map(String)");
    expect(tela).not.toContain("const cfg = (tenantCfg as any)?.tamanhos_grade;");
  });

  it("S3: `tamanhosOk` vem do DADO (lista não vazia), `tamanhosAssentou` = a query já entregou; erro/retry no banner", () => {
    expect(tela).toContain(
      "const ordemTamanhos = tamanhosConfigurados((tenantCfg as any)?.tamanhos_grade);",
    );
    expect(tela).toContain("const tamanhosAssentou = tenantCfg !== undefined;");
    expect(tela).toContain("isError: tamanhosErrored");
    expect(tela).toContain("|| tamanhosErrored");
    expect(tela).toContain("refetchTamanhos()");
    expect(tela).toContain("ordemConfigurada: ordemTamanhos");
    expect(tela).not.toContain("isSuccess: tamanhosOk");
  });

  it("M1: o card do plano só renderiza depois de hidratar (nada de 'Sem plano' durante o Carregando…)", () => {
    // a barra renderiza só com hydrated && regrasOk; o botão fica SEMPRE visível (disabled com motivo no title, não some)
    expect(tela).toContain("{hydrated && regrasOk && (() => {");
  });

  it("o modelo traz o que as condições precisam (categoria, linha, preço)", () => {
    expect(tela).toContain("preco_venda");
    expect(tela).toContain("linha:linha_id(nome)");
    expect(tela).toContain("categorias_produto:categoria_principal_id(nome)");
  });
});
