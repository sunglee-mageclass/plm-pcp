// @vitest-environment happy-dom
// E1 · T10 — o Sheet do Planejamento com a GRADE ÚNICA (desenho 5.1 / 5.2 / 5.3) e, desde o delta da SOBRA (16/dez, desenho §13, D5), a conta NOVA:
//  · o ESTADO da cor na linha ("não fecha"/"fora da proporção"/"não se encaixa"/sobra/confirmada) — o MESMO do Plan. Tecido (Ruling 50: cor distribuída só acende com célula à mão);
//  · a conta única na Grade Total e ao mudar a proporção: a sobra pela proporção NÃO é repartida (§13.1: 74 em 1-2-3-3 = 8/16/24/24, total 74 gravado) e o total digitado é mantido (Ruling 64);
//    os casos que pinavam o maior resto (8/16/25/25, total = soma) foram atualizados por esta regra — o maior resto só vale na cor distribuída por loja;
//  · `distribuiTotal` lê a proporção pela regra de chave do banco (Ruling 47);
//  · todas as cores depois de um buraco legado (1–7 e 9) aparecem, com o número de slot certo;
//  · `grade_nao_fecha` traduzida com o NOME da cor e 40P01 ("salvou ao mesmo tempo") no Salvar do card.
// O hook roda de verdade (mesmo harness do usefichabom-tamanho-em.test.ts, com a proporção como ESTADO para a tela reagir à mudança).
import { describe, it, expect, vi } from "vitest";
import { createElement, useState, act } from "react";
import { readFileSync } from "node:fs";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useFichaBom } from "@/components/planejamento/planejamento-detail/ficha/useFichaBom";
import type { FichaDados } from "@/components/planejamento/planejamento-detail/ficha/useFichaDados";
import {
  chaveDistribuicaoPlano, chavesFichaBom, distribuicaoPlanejadaPorVariante, invalidarCachesDaFicha,
} from "@/components/planejamento/planejamento-detail/ficha/useFichaDados";
import {
  acompanharBase, assinaturaBom, estadoBomDoServidor, estadoDaCorDaLinha, herdarGrades, hidratarBlocos, montarGradesPayload, tecido1VarianteIds, tecido1VarianteNumeros, tecido1VariantesInfo,
} from "@/components/planejamento/planejamento-detail/ficha/ficha-calc";
import { ModeloGradeSection, TEXTO_FORA_DA_PROPORCAO, textoNaoFecha, type GradeVarianteInfo } from "@/components/desenvolvimento/modelo-detail/ModeloGradeSection";
import { destrincharGrade, destrincharMaiorResto, distribuiTotal, somaGrade, somaProporcao } from "@/lib/grade-proporcao";
import { RecusaEsperadaError } from "@/lib/categoria-card-produto";
import { mensagemErro, parseGradeNaoFecha, textoErroSalvarCard, TEXTO_SALVOU_AO_MESMO_TEMPO } from "@/lib/erro-mensagem";
import type { GradeRow } from "@/components/desenvolvimento/modelo-detail/types";
import { GRADE_6 } from "../fixtures/grade-unica-casos";

// A query de artigo↔variante do `useFichaBom` liga quando o Tecido 1 tem artigo (teste da troca do tecido): sem rede — devolve vazio.
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ select: () => ({ in: () => Promise.resolve({ data: [], error: null }) }) }) },
}));

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const PROP_MARIENE = { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 };

function dadosMinimos(tamanhos: string[]): FichaDados {
  return {
    artigos: [], artigoMap: {}, artigosForro: [], artigosEntretela: [],
    aviamentos: [], aviamentoMap: {}, etiquetaOpts: [], etiquetaMap: {},
    tamanhos, tenantCfg: null, revendaCfg: {} as any,
    tecidosData: undefined, ocLinksData: undefined, frozenPrecos: {},
    aviamentosData: undefined, etiquetasData: undefined, etiquetasDataRef: { current: undefined } as any,
    gradesData: undefined, bomFetching: false, condicoes: {},
    cadExiste: false, cadFetched: false, cadErro: false, cadData: undefined, condicoesProntas: false, catalogosProntos: false,
  } as unknown as FichaDados;
}

/** Monta `useFichaBom` de verdade; a PROPORÇÃO é estado do harness (como o `Draft` da tela): `setDraftTracked` a atualiza e o hook re-renderiza com ela.
 *  `distribuicaoPronta` = a query da distribuição do plano já chegou (padrão `true`; `false`/`undefined` = carregando ou com erro). `carga` = o que as 6 queries do BOM
 *  devolvem: com ela o hook HIDRATA de verdade (habilitada) como numa abertura de card. */
function montar(params: {
  tamanhos: string[]; proporcoes: Record<string, number>; tamanhoTipo?: "letra" | "numero" | null;
  distribuicaoT1?: Record<string, unknown>; distribuicaoPronta?: boolean | undefined;
  carga?: { tecidos: any[]; variantes: any[]; grades: any[] };
  onResult: (r: ReturnType<typeof useFichaBom>) => void;
}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const pronta = "distribuicaoPronta" in params ? params.distribuicaoPronta : true;
  const dados = {
    ...dadosMinimos(params.tamanhos),
    ...(params.distribuicaoT1 ? { distribuicaoT1: params.distribuicaoT1 } : {}),
    distribuicaoPronta: pronta,
    ...(params.carga ? {
      tecidosData: { tecidos: params.carga.tecidos, variantes: params.carga.variantes }, ocLinksData: [], aviamentosData: [], etiquetasData: [],
      gradesData: params.carga.grades, cadData: null,
    } : {}),
  } as unknown as FichaDados;
  function Harness() {
    const [prop, setProp] = useState<Record<string, number>>(params.proporcoes);
    const bom = useFichaBom({
      modeloId: params.carga ? "m1" : null, habilitada: !!params.carga, dados, tecidosPlanejados: [],
      proporcoes: prop,
      setDraftTracked: ((fn: (d: any) => any) => { setProp((fn({ proporcoes: prop }) as any).proporcoes); }) as any,
      tamanhoTipo: params.tamanhoTipo ?? "letra",
    });
    params.onResult(bom);
    return null;
  }
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  act(() => { root.render(createElement(QueryClientProvider, { client: qc }, createElement(Harness))); });
  return { unmount: () => { act(() => { root.unmount(); }); container.remove(); } };
}

/** Uma carga de card como o servidor devolve: Tecido 1 com as cores `ordens` (slot = ordem) e as linhas de grade dadas (artigo nulo = a query de artigo fica desligada). */
function cargaDe(ordens: number[], grades: { variante_numero: number; grades: Record<string, number>; grade_total: number }[]) {
  return {
    tecidos: [{ id: "mt1", tipo: "tecido", numero: 1, artigo_id: null, consumo: 1, loss_percent: 0, custo_previsto: 0 }],
    variantes: ordens.map((o) => ({ modelo_tecido_id: "mt1", variante_tecido_id: `var-${o}`, ordem: o, multiplicador: 1, complementa_variante_ids: null, variantes_tecido: { artigo_id: null } })),
    grades,
  };
}

const linha = (bom: ReturnType<typeof useFichaBom>, n = 1) => bom.grades.find((g) => g.variante_numero === n)!;

describe("Planejamento — fora da proporção e a conta única na grade (hook de verdade)", () => {
  it("10/20/30/31 com auto desligado → total 91 = soma e âmbar 'não se encaixa' (a grade à mão é legítima; §13.1: a conta nova de 91 é 10/20/30/30 e sobra 1)", () => {
    let atual!: ReturnType<typeof useFichaBom>;
    const { unmount } = montar({ tamanhos: GRADE_6, proporcoes: PROP_MARIENE, onResult: (r) => { atual = r; } });
    act(() => { atual.handlers.toggleGradeAuto(false); });
    act(() => { atual.handlers.updateGradeCell(1, "34|PPP", 10); });
    act(() => { atual.handlers.updateGradeCell(1, "36|PP", 20); });
    act(() => { atual.handlers.updateGradeCell(1, "38|P", 30); });
    act(() => { atual.handlers.updateGradeCell(1, "40|M", 31); });
    expect(linha(atual).grades).toMatchObject({ "34|PPP": 10, "36|PP": 20, "38|P": 30, "40|M": 31 });
    expect(linha(atual).grade_total).toBe(91);
    // a conta nova de 91 em 1-2-3-3 é 10/20/30/30 (k = 10) e SOBRA 1 (§13.1) — a linha à mão 10/20/30/31 fecha (Σ = total) mas 91 não se encaixa na proporção: âmbar, sobrando 1 peça
    expect(destrincharGrade(91, PROP_MARIENE, GRADE_6, "letra")["38|P"]).toBe(30);
    expect(atual.estadoDaCor(1)).toEqual({ tipo: "nao_encaixa", sobra: 1, por: null });
    unmount();
  });

  it("74 em 1-2-3-3-0-0 → 8/16/24/24/0/0 (o exemplo do dono, §13.1), total 74 DIGITADO e estado 'sobra' de 2 (vermelho, ainda sem confirmação)", () => {
    let atual!: ReturnType<typeof useFichaBom>;
    const { unmount } = montar({ tamanhos: GRADE_6, proporcoes: PROP_MARIENE, onResult: (r) => { atual = r; } });
    act(() => { atual.handlers.updateGradeTotal(1, 74); });
    expect(linha(atual).grades).toEqual({ "34|PPP": 8, "36|PP": 16, "38|P": 24, "40|M": 24, "42|G": 0, "44|GG": 0 });
    expect(linha(atual).grade_total).toBe(74); // o total digitado fica (não a soma 72)
    expect(atual.estadoDaCor(1)).toEqual({ tipo: "sobra", sobra: 2 });
    unmount();
  });

  it("mudar a proporção com o automático ligado: MANTÉM o total digitado (Ruling 64, ponto 7), tamanhos pela conta da proporção nova e a sobra vira pendência", () => {
    let atual!: ReturnType<typeof useFichaBom>;
    const { unmount } = montar({ tamanhos: GRADE_6, proporcoes: PROP_MARIENE, carga: cargaDe([1], []), onResult: (r) => { atual = r; } }); // com a carga (hidratado) a pendência da sobra é calculada
    act(() => { atual.handlers.updateGradeTotal(1, 74); });
    // 42|G passa de 0 para 2: a proporção vira 1-2-3-3-2 (Σ 11); o total 74 NÃO anda (antes a escala o levava a 90): k = ⌊74 ÷ 11⌋ = 6 → 6/12/18/18/12/0 (Σ 66) e sobram 8
    act(() => { atual.handlers.updateProporcao("42|G", 2); });
    const novaProp = { ...PROP_MARIENE, "42|G": 2 };
    expect(linha(atual).grade_total).toBe(74);
    expect(linha(atual).grades).toEqual(destrincharGrade(74, novaProp, GRADE_6, "letra"));
    expect(somaGrade(linha(atual).grades)).toBe(66);
    expect(atual.estadoDaCor(1)).toEqual({ tipo: "sobra", sobra: 8 });
    expect(atual.coresComSobra()).toEqual([1]); // pendente: pede confirmação no Salvar
    unmount();
  });

  it("mudar a proporção mantém o total digitado (varredura): tamanhos = a conta nova da proporção nova; 'sobra' sse total mod Σw' > 0", () => {
    for (const total of [1, 7, 33, 74, 91, 137, 250]) {
      let atual!: ReturnType<typeof useFichaBom>;
      const { unmount } = montar({ tamanhos: GRADE_6, proporcoes: PROP_MARIENE, onResult: (r) => { atual = r; } });
      act(() => { atual.handlers.updateGradeTotal(1, total); });
      act(() => { atual.handlers.updateProporcao("44|GG", 1); }); // 1-2-3-3-0-1 → Σw' = 10
      const l = linha(atual);
      expect(l.grade_total).toBe(total);
      expect(l.grades).toEqual(destrincharGrade(total, { ...PROP_MARIENE, "44|GG": 1 }, GRADE_6, "letra"));
      expect(atual.estadoDaCor(1).tipo).toBe(total % 10 === 0 ? "ok" : "sobra");
      unmount();
    }
  });

  it("cor distribuída por loja (Ruling 50): soma das lojas ≠ conta única NÃO acende; célula corrigida à mão acende; Σ ≠ total nunca acende (é o 'não fecha')", () => {
    // grade do card = Σ das lojas, cada uma pelo MAIOR RESTO do pç dela (`DistLoja.pc`, §13.1: a distribuição por loja segue no maior resto): 23 pç na loja 1 e 37 na loja 2 = 60, que NÃO é a conta nova de 60 inteiro (6/12/18/18)
    const { soma, distribuicao } = lojasDe(23, 37);
    expect(somaGrade(soma)).toBe(60);
    expect(soma).not.toEqual(destrincharGrade(60, PROP_MARIENE, GRADE_6, "letra")); // senão o caso não prova nada
    const grade: GradeRow = { variante_numero: 1, grades: soma, grade_total: 60 };
    const base = { linha: grade, base: undefined, proporcoes: PROP_MARIENE, tamanhos: GRADE_6, tamanhoTipo: "letra" as const, distribuicaoPronta: true };
    // sem a distribuição conhecida seria um aviso âmbar falso (60 mod 9 = 6: "não se encaixa"); com ela (e sem célula à mão) a cor fica ok — nunca "sobra"/"confirmada"/"não se encaixa"
    expect(estadoDaCorDaLinha({ ...base, distribuicao: undefined }).tipo).toBe("nao_encaixa");
    expect(estadoDaCorDaLinha({ ...base, distribuicao })).toEqual({ tipo: "ok" });
    // com célula corrigida à mão acende o âmbar "fora da proporção"
    const comManual = { ...distribuicao, L1: { ...distribuicao.L1, manuais: ["34|PPP"] } };
    expect(estadoDaCorDaLinha({ ...base, distribuicao: comManual })).toEqual({ tipo: "fora" });
    // Σ tamanhos ≠ total: o vermelho "não fecha" (a cor distribuída nunca vira "sobra": a soma das lojas fecha o total)
    expect(estadoDaCorDaLinha({ ...base, linha: { ...grade, grade_total: 61 }, distribuicao })).toEqual({ tipo: "nao_fecha", soma: 60 });
    expect(estadoDaCorDaLinha({ ...base, linha: { ...grade, grade_total: 61 }, distribuicao: undefined })).toEqual({ tipo: "nao_fecha", soma: 60 });
  });

  it("o hook usa a distribuição do plano: cor distribuída (sem célula à mão) fica ok, e a cor ao lado sem distribuição acende o âmbar 'não se encaixa'", () => {
    const { soma, distribuicao } = lojasDe(23, 37);
    let atual!: ReturnType<typeof useFichaBom>;
    const { unmount } = montar({ tamanhos: GRADE_6, proporcoes: PROP_MARIENE, distribuicaoT1: { "v-azul": distribuicao }, onResult: (r) => { atual = r; } });
    // dois slots do Tecido 1: a cor 1 (v-azul, distribuída) e a cor 2 (v-verde, sem distribuição), as duas com a grade "soma das lojas"
    act(() => {
      atual.aplicarImportacao({ blocks: blocosT1(["v-azul", "v-verde"]), grades: [
        { variante_numero: 1, grades: soma, grade_total: 60 }, { variante_numero: 2, grades: soma, grade_total: 60 },
      ] } as any, new Set());
    });
    expect(atual.estadoDaCor(1)).toEqual({ tipo: "ok" });
    expect(atual.estadoDaCor(2).tipo).toBe("nao_encaixa");
    unmount();
  });

  // I2 — a distribuição do plano ainda carrega ou a query deu erro: DESCONHECIDO não é "fora" (a cor distribuída acenderia o âmbar falso).
  it("distribuição ainda carregando ou com erro (não pronta): NENHUMA cor acende o âmbar — nem a distribuída, nem a feita à mão", () => {
    const { soma, distribuicao } = lojasDe(23, 37);
    const grades = [{ variante_numero: 1, grades: soma, grade_total: 60 }, { variante_numero: 2, grades: { "34|PPP": 6, "36|PP": 14, "38|P": 20, "40|M": 20, "42|G": 0, "44|GG": 0 }, grade_total: 60 }]; // 60 à mão ≠ 6/12/18/18 (a conta nova)
    for (const pronta of [false, undefined]) {
      let atual!: ReturnType<typeof useFichaBom>;
      const { unmount } = montar({ tamanhos: GRADE_6, proporcoes: PROP_MARIENE, distribuicaoT1: { "v-azul": distribuicao }, distribuicaoPronta: pronta, onResult: (r) => { atual = r; } });
      act(() => { atual.aplicarImportacao({ blocks: blocosT1(["v-azul", "v-verde"]), grades } as any, new Set()); });
      expect(atual.estadoDaCor(1)).toEqual({ tipo: "ok" }); // sem a trava, a distribuída (soma das lojas ≠ conta única) acenderia o âmbar
      expect(atual.estadoDaCor(2)).toEqual({ tipo: "ok" }); // a grade à mão também espera: desconhecido ≠ fora
      unmount();
    }
    // e quando a distribuição chega (pronta) o âmbar volta a valer para a cor à mão
    let atual!: ReturnType<typeof useFichaBom>;
    const { unmount } = montar({ tamanhos: GRADE_6, proporcoes: PROP_MARIENE, distribuicaoT1: { "v-azul": distribuicao }, distribuicaoPronta: true, onResult: (r) => { atual = r; } });
    act(() => { atual.aplicarImportacao({ blocks: blocosT1(["v-azul", "v-verde"]), grades } as any, new Set()); });
    expect(atual.estadoDaCor(1)).toEqual({ tipo: "ok" });
    expect(atual.estadoDaCor(2).tipo).toBe("nao_encaixa"); // Σ = 60 = total, mas 60 mod 9 = 6: o total não se encaixa na proporção
    unmount();
  });
});

describe("Ruling 47 — distribuiTotal lê a proporção pela regra de chave do banco", () => {
  const TAM = ["34|PPP", "36|PP", "38|P", "40|M"];
  it("proporção gravada com a chave SÓ-LETRA (legada) vale como a cheia: igual à conta única do banco", () => {
    const legada = { PPP: 1, PP: 2, P: 3, M: 3 };
    expect(somaProporcao(TAM, legada)).toBe(9);
    expect(distribuiTotal(74, TAM, legada)).toEqual(destrincharGrade(74, legada, TAM, "letra"));
    expect(distribuiTotal(74, TAM, legada)).toEqual({ "34|PPP": 8, "36|PP": 16, "38|P": 24, "40|M": 24 }); // §13.1: a sobra (2) não é repartida
  });
  it("proporção gravada com a chave SÓ-NÚMERO também vale (cheia → letra → número)", () => {
    const legada = { "34": 1, "36": 2, "38": 3, "40": 3 };
    expect(distribuiTotal(74, TAM, legada)).toEqual(destrincharGrade(74, legada, TAM, "letra"));
  });
  it("a chave cheia continua vencendo; sem proporção nenhuma o 'divide igual' segue de antes (visiveis)", () => {
    expect(distribuiTotal(10, TAM, { "34|PPP": 1, "36|PP": 1, PPP: 9 })).toEqual({ "34|PPP": 5, "36|PP": 5, "38|P": 0, "40|M": 0 });
    expect(distribuiTotal(10, ["36", "PP", "P"], {}, ["PP", "P"])).toEqual({ "36": 0, PP: 5, P: 5 });
  });
});

describe("cores depois de um buraco legado (cores 1–7 e 9) — a grade mostra as 8", () => {
  const V = (n: number) => `var-${n}`;
  const blocos = hidratarBlocos({
    tecidos: [{ id: "mt1", tipo: "tecido", numero: 1, artigo_id: "art", consumo: 1, loss_percent: 0, custo_previsto: 0 }],
    variantes: [1, 2, 3, 4, 5, 6, 7, 9].map((o) => ({ modelo_tecido_id: "mt1", variante_tecido_id: V(o), ordem: o, multiplicador: 1, complementa_variante_ids: null, variantes_tecido: { artigo_id: "art" } })),
    ocLinks: [], planejados: [],
  });

  it("tecido1VarianteIds traz as 8 cores e tecido1VarianteNumeros o slot de cada uma (a última é a 9)", () => {
    expect(tecido1VarianteIds(blocos)).toEqual([1, 2, 3, 4, 5, 6, 7, 9].map(V));
    expect(tecido1VarianteNumeros(blocos)).toEqual([1, 2, 3, 4, 5, 6, 7, 9]);
  });

  it("a lista de cores da seção Grade numera pelo slot (a 8ª cor é a Variante 9, onde está a grade dela)", () => {
    const info = tecido1VariantesInfo({
      ids: tecido1VarianteIds(blocos), numeros: tecido1VarianteNumeros(blocos), labels: {}, varianteArtigoMap: {}, nomeArtigo: () => undefined, pares: [], compLabels: {},
    });
    expect(info.map((i) => i.numero)).toEqual([1, 2, 3, 4, 5, 6, 7, 9]);
  });

  // Ruling 56 (I1): AO CARREGAR o card a herança NUNCA roda — a cor sem linha de grade aparece VAZIA (0/0), não vira cópia da 1ª e o Salvar não grava linha para ela.
  it("a cor 9 depois do buraco aparece vazia e não herda (carga real do hook)", () => {
    let atual!: ReturnType<typeof useFichaBom>;
    const { unmount } = montar({
      tamanhos: GRADE_6, proporcoes: PROP_MARIENE, carga: cargaDe([1, 2, 3, 4, 5, 6, 7, 9], [{ variante_numero: 2, grades: { "34|PPP": 4 }, grade_total: 4 }]),
      onResult: (r) => { atual = r; },
    });
    expect(atual.hidratado).toBe(true);
    expect(atual.tecido1VarianteNumeros).toEqual([1, 2, 3, 4, 5, 6, 7, 9]);
    expect(atual.grades.map((g) => g.variante_numero)).toEqual([2]); // só a que o banco tem: nenhuma cópia da 2 para a 1, nem para a 9
    expect(atual.grades.find((g) => g.variante_numero === 9)).toBeUndefined();
    expect(atual.estadoDaCor(9)).toEqual({ tipo: "ok" });
    unmount();
    // a seção mostra a 9 vazia: 0/0, sem "não fecha" e sem âmbar
    const cores: GradeVarianteInfo[] = [{ numero: 9, label: "Cor 9" }];
    const { container, unmount: u2 } = renderizar(createElement(ModeloGradeSection, props({ tecido1Variantes: cores, grades: [], estadoDaCor: () => ({ tipo: "ok" }) }) as any));
    expect((container.querySelector("input[data-colab-path='grade-total:9']") as HTMLInputElement).value).toBe("");
    expect(container.querySelector("[data-testid='grade-nao-fecha-9']")).toBeNull();
    expect(container.querySelector("[data-testid='grade-fora-proporcao-9']")).toBeNull();
    u2();
  });

  it("cor sem linha ao carregar não herda e um Salvar não cria linha para ela", () => {
    let atual!: ReturnType<typeof useFichaBom>;
    const { unmount } = montar({
      tamanhos: GRADE_6, proporcoes: PROP_MARIENE, carga: cargaDe([1, 2, 3], [{ variante_numero: 1, grades: { "34|PPP": 10, "36|PP": 20, "38|P": 30, "40|M": 30 }, grade_total: 90 }]),
      onResult: (r) => { atual = r; },
    });
    expect(atual.grades.map((g) => g.variante_numero)).toEqual([1]);
    // o que o Salvar manda para o banco (`montarGradesPayload` do estado da tela, filtrado como o RPC) só tem a linha 1
    const enviado = montarGradesPayload(atual.estadoRef.current.grades).filter((g) => g.grade_total > 0 || Object.values(g.grades).some((v) => v > 0));
    expect(enviado.map((g) => g.variante_numero)).toEqual([1]);
    // e a conferência "alterado à toa" (R5): estado carregado × estado que o servidor devolve = a MESMA assinatura
    const doServidor = estadoBomDoServidor({ ...cargaDe([1, 2, 3], [{ variante_numero: 1, grades: { "34|PPP": 10, "36|PP": 20, "38|P": 30, "40|M": 30 }, grade_total: 90 }]), ocLinks: [], aviamentos: [], etiquetas: [], planejados: [] });
    expect(assinaturaBom(atual.estadoRef.current)).toBe(assinaturaBom(doServidor));
    unmount();
  });

  it("cor acrescentada na sessão ainda herda a grade da 1ª com quantidade (só ela; as que já vieram sem linha seguem sem)", () => {
    let atual!: ReturnType<typeof useFichaBom>;
    const { unmount } = montar({
      tamanhos: GRADE_6, proporcoes: PROP_MARIENE, carga: cargaDe([1, 2, 3], [{ variante_numero: 1, grades: { "34|PPP": 10, "36|PP": 20, "38|P": 30, "40|M": 30 }, grade_total: 90 }]),
      onResult: (r) => { atual = r; },
    });
    expect(atual.grades.map((g) => g.variante_numero)).toEqual([1]);
    const idxT1 = atual.blocks.findIndex((b) => b.tipo === "tecido" && b.numero === 1);
    act(() => { atual.handlers.updateBlockVariante(idxT1, 3, "var-4"); }); // o usuário põe a 4ª cor (slot 4)
    expect(atual.tecido1VarianteNumeros).toEqual([1, 2, 3, 4]);
    expect(atual.grades.map((g) => g.variante_numero)).toEqual([1, 4]);
    expect(linha(atual, 4)).toEqual({ variante_numero: 4, grades: linha(atual, 1).grades, grade_total: 90 });
    expect(atual.grades.find((g) => g.variante_numero === 2)).toBeUndefined(); // as cores 2 e 3 vieram sem linha e continuam sem
    unmount();
  });

  it("herdarGrades por lista de números (a cor acrescentada) não fabrica linha para o buraco", () => {
    const prev: GradeRow[] = [{ variante_numero: 2, grades: { P: 4 }, grade_total: 4 }];
    expect(herdarGrades(prev, [9]).map((g) => g.variante_numero)).toEqual([2, 9]);
    expect(herdarGrades(prev, [2]) === prev).toBe(true);
  });

  it("estadoBomDoServidor e assinaturaBom usam o MESMO critério da carga: nenhuma linha fabricada no card com buraco", () => {
    const estado = estadoBomDoServidor({
      tecidos: [{ id: "mt1", tipo: "tecido", numero: 1, artigo_id: "art", consumo: 1, loss_percent: 0, custo_previsto: 0 }],
      variantes: [1, 2, 3, 4, 5, 6, 7, 9].map((o) => ({ modelo_tecido_id: "mt1", variante_tecido_id: V(o), ordem: o, multiplicador: 1, complementa_variante_ids: null, variantes_tecido: { artigo_id: "art" } })),
      ocLinks: [], aviamentos: [], etiquetas: [],
      grades: [{ variante_numero: 2, grades: { P: 4 }, grade_total: 4 }], planejados: [],
    });
    expect(estado.grades.map((g) => g.variante_numero)).toEqual([2]);
    expect(JSON.parse(assinaturaBom(estado)).grades.map((g: GradeRow) => g.variante_numero)).toEqual([2]);
    // linha zerada que o RPC descarta também não volta copiada da 1ª na assinatura
    const comZerada = { ...estado, grades: [...estado.grades, { variante_numero: 9, grades: {}, grade_total: 0 }] };
    expect(assinaturaBom(comZerada)).toBe(assinaturaBom(estado));
  });

  it("a seção renderiza as 8 cores", () => {
    const cores: GradeVarianteInfo[] = [1, 2, 3, 4, 5, 6, 7, 9].map((n) => ({ numero: n, label: `Cor ${n}` }));
    const { container, unmount } = renderizar(createElement(ModeloGradeSection, props({ tecido1Variantes: cores, grades: [] }) as any));
    expect(container.querySelectorAll("input[data-colab-path^='grade-total:']").length).toBe(8);
    expect(container.querySelector("input[data-colab-path='grade-total:9']")).toBeTruthy();
    expect(container.querySelector("input[data-colab-path='grade-total:8']")).toBeNull();
    unmount();
  });
});

describe("ModeloGradeSection — avisos da linha da cor", () => {
  it("fora da proporção: âmbar com o texto do desenho no InfoHover; não impede digitar", () => {
    const { container, unmount } = renderizar(createElement(ModeloGradeSection, props({ estadoDaCor: (n: number) => (n === 1 ? { tipo: "fora" } : { tipo: "ok" }) }) as any));
    const aviso = container.querySelector("[data-testid='grade-fora-proporcao-1']") as HTMLElement;
    expect(aviso).toBeTruthy();
    expect(aviso.textContent).toContain("fora da proporção");
    expect(aviso.className).toContain("text-amber-600");
    expect(aviso.className).toContain("dark:text-amber-400"); // variante escura (ui-padroes)
    // a explicação mora no InfoHover (nada de texto fixo debaixo do campo): abre ao clique e traz o texto verbatim
    expect(container.textContent).not.toContain(TEXTO_FORA_DA_PROPORCAO);
    const botao = aviso.querySelector("[role='button'][aria-label='Sobre fora da proporção']") as HTMLElement;
    act(() => { botao.click(); });
    expect(document.body.textContent).toContain(
      "Os tamanhos não seguem a proporção. Pode salvar; o total é a soma. Se o Plan. Tecido mudar o pç desta cor, os tamanhos serão refeitos pela proporção.",
    );
    expect(container.querySelector("[data-testid='grade-nao-fecha-1']")).toBeNull();
    unmount();
  });

  it("linha com total ≠ Σ (legado do banco): 'não fecha' em vermelho — uma mensagem por vez, o âmbar não aparece junto", () => {
    const grades = [{ variante_numero: 1, grades: { "34|PPP": 2, "36|PP": 0, "38|P": 0 }, grade_total: 5 }];
    const { container, unmount } = renderizar(createElement(ModeloGradeSection, props({ grades, estadoDaCor: () => ({ tipo: "nao_fecha", soma: 2 }) }) as any));
    const aviso = container.querySelector("[data-testid='grade-nao-fecha-1']") as HTMLElement;
    expect(aviso).toBeTruthy();
    expect(aviso.textContent).toContain("não fecha");
    expect(aviso.className).toContain("text-destructive");
    expect(container.querySelector("[data-testid='grade-fora-proporcao-1']")).toBeNull();
    act(() => { (aviso.querySelector("[role='button']") as HTMLElement).click(); });
    expect(document.body.textContent).toContain(textoNaoFecha(5, 2));
    unmount();
  });

  it("sem a prop (o Sheet do Dev só leitura): nenhum aviso, nem para linha que não fecha — byte a byte o de antes", () => {
    const grades = [{ variante_numero: 1, grades: { "34|PPP": 2, "36|PP": 0, "38|P": 0 }, grade_total: 5 }];
    const { container, unmount } = renderizar(createElement(ModeloGradeSection, props({ grades }) as any));
    expect(container.querySelector("[data-testid^='grade-fora-proporcao']")).toBeNull();
    expect(container.querySelector("[data-testid^='grade-nao-fecha']")).toBeNull();
    expect(container.textContent).not.toContain("não fecha");
    unmount();
  });

  it("linha que fecha e segue a proporção: nenhum aviso", () => {
    const { container, unmount } = renderizar(createElement(ModeloGradeSection, props({ estadoDaCor: () => ({ tipo: "ok" }) }) as any));
    expect(container.querySelector("[data-testid^='grade-fora-proporcao']")).toBeNull();
    expect(container.querySelector("[data-testid^='grade-nao-fecha']")).toBeNull();
    unmount();
  });
});

describe("distribuicaoPlanejadaPorVariante — a distribuição por loja das cores do Tecido 1 no plano", () => {
  const dist = { L1: { base: 3, grades: { P: 3 }, manuais: [] as string[] } };
  it("só o Tecido 1, só cor que tem distribuição", () => {
    const out = distribuicaoPlanejadaPorVariante([{
      plan_tecido_materiais: [
        { tipo: "tecido", numero: 1, plan_tecido_variantes: [
          { variante_tecido_id: "v1", distribuicao: dist }, { variante_tecido_id: "v2", distribuicao: {} }, { variante_tecido_id: "v3", distribuicao: null },
          { variante_tecido_id: null, distribuicao: dist },
        ] },
        { tipo: "forro", numero: 1, plan_tecido_variantes: [{ variante_tecido_id: "vf", distribuicao: dist }] },
        { tipo: "tecido", numero: 2, plan_tecido_variantes: [{ variante_tecido_id: "vt2", distribuicao: dist }] },
      ],
    }]);
    expect(Object.keys(out)).toEqual(["v1"]);
  });
  it("sem vaga / sem materiais = vazio", () => {
    expect(distribuicaoPlanejadaPorVariante([])).toEqual({});
    expect(distribuicaoPlanejadaPorVariante([{ plan_tecido_materiais: null }])).toEqual({});
  });
});

describe("Salvar do card — grade_nao_fecha com o nome da cor e 40P01", () => {
  const nomes: Record<number, string> = { 1: "Azul", 2: "Linho · Verde" };
  const nomeDaCor = (n: number) => nomes[n] ?? null;

  it("grade_nao_fecha traduzida com o nome da cor (o vN é o número da cor deste card)", () => {
    const e = { code: "P0001", message: "grade_nao_fecha: v2 total 91 soma 90" };
    expect(textoErroSalvarCard(e, nomeDaCor)).toBe("A grade de Linho · Verde não fecha: total 91, tamanhos somam 90");
    // o texto do banco SEM o nome (outras telas) continua sendo o "cor N" do mensagemBackend
    expect(mensagemErro(e, "x")).toBe("A grade de cor 2 não fecha: total 91, tamanhos somam 90");
  });

  it("sem nome para a cor (rótulo ainda não chegou) cai em 'cor N'", () => {
    expect(textoErroSalvarCard({ code: "P0001", message: "grade_nao_fecha: v7 total 10 soma 9" }, nomeDaCor)).toBe("A grade de cor 7 não fecha: total 10, tamanhos somam 9");
  });

  it("40P01 (Ruling 30): 'Outra pessoa salvou ao mesmo tempo — tente de novo'", () => {
    expect(textoErroSalvarCard({ code: "40P01", message: "deadlock detected" }, nomeDaCor)).toBe(TEXTO_SALVOU_AO_MESMO_TEMPO);
    expect(TEXTO_SALVOU_AO_MESMO_TEMPO.startsWith("Outra pessoa salvou ao mesmo tempo — tente de novo.")).toBe(true);
  });

  it("outros erros (P0409, 42501, RecusaEsperada, texto livre) seguem para o mensagemErro (null)", () => {
    expect(textoErroSalvarCard({ code: "P0409", message: "conflito_versao: card" }, nomeDaCor)).toBeNull();
    expect(textoErroSalvarCard({ code: "42501", message: "x" }, nomeDaCor)).toBeNull();
    expect(textoErroSalvarCard(new RecusaEsperadaError("já em PT"), nomeDaCor)).toBeNull();
    expect(textoErroSalvarCard(new Error("falha"), nomeDaCor)).toBeNull();
  });

  it("parseGradeNaoFecha só entende o formato do banco", () => {
    expect(parseGradeNaoFecha("grade_nao_fecha: v3 total 10 soma 8")).toEqual({ cor: 3, total: 10, soma: 8 });
    expect(parseGradeNaoFecha("grade_linha_invalida: v3")).toBeNull();
  });
});

// Rodada 2 — a herança vale para a cor ACRESCENTADA na sessão mesmo quando ela entra ANTES de existir uma linha com quantidade (card novo: cores 1, 2, 3 e SÓ DEPOIS a
// grade da 1ª); a cor que veio da CARGA nunca herda (Ruling 56); linha zerada pelo usuário não é recopiada.
describe("herança de grade só para a cor acrescentada na sessão (Ruling 56, rodada 2)", () => {
  const idxT1 = (b: ReturnType<typeof useFichaBom>) => b.blocks.findIndex((x) => x.tipo === "tecido" && x.numero === 1);
  const numeros = (b: ReturnType<typeof useFichaBom>) => b.grades.map((g) => g.variante_numero);
  const montarCard = (carga: ReturnType<typeof cargaDe>, onResult: (r: ReturnType<typeof useFichaBom>) => void) =>
    montar({ tamanhos: GRADE_6, proporcoes: PROP_MARIENE, carga, onResult });

  it("cores primeiro, grade da 1ª depois → 2 e 3 herdam", () => {
    let atual!: ReturnType<typeof useFichaBom>;
    const { unmount } = montarCard(cargaDe([], []), (r) => { atual = r; }); // card novo: BOM vazio
    expect(atual.hidratado).toBe(true);
    for (const [i, v] of ["var-1", "var-2", "var-3"].entries()) act(() => { atual.handlers.updateBlockVariante(idxT1(atual), i, v); });
    expect(atual.tecido1VarianteNumeros).toEqual([1, 2, 3]);
    expect(atual.grades).toEqual([]); // ainda não há linha com quantidade: nada a herdar
    act(() => { atual.handlers.updateGradeTotal(1, 90); }); // agora a 1ª ganha a grade...
    expect(numeros(atual)).toEqual([1, 2, 3]); // ...e as cores 2 e 3 (acrescentadas antes) herdam a cópia
    expect(linha(atual, 2)).toEqual({ variante_numero: 2, grades: linha(atual, 1).grades, grade_total: 90 });
    expect(linha(atual, 3).grade_total).toBe(90);
    unmount();
  });

  it("após trocar o Tecido 1 (apaga a grade) e escolher as cores de novo, herdam ao preencher a 1ª", () => {
    let atual!: ReturnType<typeof useFichaBom>;
    const { unmount } = montarCard(cargaDe([1, 2], [{ variante_numero: 1, grades: { "34|PPP": 10, "36|PP": 20, "38|P": 30, "40|M": 30 }, grade_total: 90 }]), (r) => { atual = r; });
    expect(numeros(atual)).toEqual([1]);
    // troca o artigo do Tecido 1: a UI zera as variantes; com grade preenchida pede confirmação, e confirmar apaga TODA a grade
    act(() => { atual.handlers.updateBlock(idxT1(atual), { artigo_id: "art-2", variantes: Array(10).fill(null) }); });
    expect(atual.confirmGrade).not.toBeNull();
    act(() => { atual.confirmGrade!.onConfirm(); });
    expect(atual.grades).toEqual([]);
    expect(atual.tecido1VarianteNumeros).toEqual([]);
    for (const [i, v] of ["var-7", "var-8"].entries()) act(() => { atual.handlers.updateBlockVariante(idxT1(atual), i, v); });
    expect(atual.tecido1VarianteNumeros).toEqual([1, 2]);
    expect(atual.grades).toEqual([]);
    act(() => { atual.handlers.updateGradeTotal(1, 60); });
    expect(numeros(atual)).toEqual([1, 2]); // a 2ª, escolhida DEPOIS da troca, herda
    expect(linha(atual, 2).grade_total).toBe(60);
    unmount();
  });

  it("cor da carga sem linha continua vazia mesmo depois de preencher outra", () => {
    let atual!: ReturnType<typeof useFichaBom>;
    const { unmount } = montarCard(cargaDe([1, 2, 3], [{ variante_numero: 1, grades: { "34|PPP": 10, "36|PP": 20, "38|P": 30, "40|M": 30 }, grade_total: 90 }]), (r) => { atual = r; });
    act(() => { atual.handlers.updateGradeTotal(1, 45); }); // mexe na linha que existe
    act(() => { atual.handlers.updateGradeTotal(2, 30); }); // e PREENCHE outra cor da carga
    expect(numeros(atual)).toEqual([1, 2]); // a 3 (da carga, sem linha) segue sem linha
    expect(atual.grades.find((g) => g.variante_numero === 3)).toBeUndefined();
    // e uma cor acrescentada agora herda, sem arrastar a 3 junto
    act(() => { atual.handlers.updateBlockVariante(idxT1(atual), 3, "var-4"); });
    expect(numeros(atual)).toEqual([1, 2, 4]);
    unmount();
  });

  it("linha zerada pelo usuário não é recopiada", () => {
    let atual!: ReturnType<typeof useFichaBom>;
    const { unmount } = montarCard(cargaDe([], []), (r) => { atual = r; });
    for (const [i, v] of ["var-1", "var-2", "var-3"].entries()) act(() => { atual.handlers.updateBlockVariante(idxT1(atual), i, v); });
    act(() => { atual.handlers.updateGradeTotal(1, 90); });
    expect(linha(atual, 2).grade_total).toBe(90);
    act(() => { atual.handlers.updateGradeTotal(2, 0); }); // o usuário zera a 2ª
    expect(linha(atual, 2).grade_total).toBe(0);
    expect(Object.values(linha(atual, 2).grades).every((v) => v === 0)).toBe(true); // continua zerada: o efeito não a recopia da 1ª
    expect(linha(atual, 3).grade_total).toBe(90);
    unmount();
  });

  it("remover uma cor renumera as seguintes: as acrescentadas continuam acrescentadas no número novo", () => {
    let atual!: ReturnType<typeof useFichaBom>;
    const { unmount } = montarCard(cargaDe([1], []), (r) => { atual = r; }); // a cor 1 vem da CARGA (sem linha); a 2 e a 3 o usuário acrescenta
    for (const [i, v] of ["var-2", "var-3"].entries()) act(() => { atual.handlers.updateBlockVariante(idxT1(atual), i + 1, v); });
    expect(atual.tecido1VarianteNumeros).toEqual([1, 2, 3]);
    act(() => { atual.handlers.updateBlockVariante(idxT1(atual), 0, null); }); // tira a cor da carga: a antiga 2 vira 1 e a antiga 3 vira 2 (as duas acrescentadas)
    expect(atual.tecido1VarianteNumeros).toEqual([1, 2]);
    act(() => { atual.handlers.updateGradeTotal(2, 90); }); // a grade vai na ÚLTIMA; a cor 1 (antiga 2, acrescentada) herda — só se o conjunto acompanhou a renumeração
    expect(numeros(atual)).toEqual([1, 2]);
    expect(linha(atual, 1).grade_total).toBe(90);
    unmount();
  });
});

// Rodada 3 (Ruling 59) — o `NumberInput` chama `onChange` a CADA TECLA: digitar "90" no total da cor 1 passa por 9 → 90, e célula por célula a linha vai se formando. A cor acrescentada e ainda
// não editada ACOMPANHA a linha-base; editar a própria linha a solta; base que volta a 0 esvazia as seguidoras (não existe base de total 0).
describe("herança que ACOMPANHA a base (Ruling 59, rodada 3)", () => {
  const idxT1 = (b: ReturnType<typeof useFichaBom>) => b.blocks.findIndex((x) => x.tipo === "tecido" && x.numero === 1);
  const numeros = (b: ReturnType<typeof useFichaBom>) => b.grades.map((g) => g.variante_numero);
  /** Card novo com as cores 1, 2 e 3 acrescentadas pelo usuário e nenhuma linha de grade ainda. */
  function cardComTresCores(onResult: (r: ReturnType<typeof useFichaBom>) => void) {
    let atual!: ReturnType<typeof useFichaBom>;
    const m = montar({ tamanhos: GRADE_6, proporcoes: PROP_MARIENE, carga: cargaDe([], []), onResult: (r) => { atual = r; onResult(r); } });
    for (const [i, v] of ["var-1", "var-2", "var-3"].entries()) act(() => { atual.handlers.updateBlockVariante(idxT1(atual), i, v); });
    return { ...m, get bom() { return atual; } };
  }

  it("digitar '90' no total da cor 1 (tecla '9' e depois '0'): as cores 2 e 3 terminam em 90, não em 9", () => {
    let atual!: ReturnType<typeof useFichaBom>;
    const card = cardComTresCores((r) => { atual = r; });
    act(() => { atual.handlers.updateGradeTotal(1, 9); });
    expect([2, 3].map((n) => linha(atual, n).grade_total)).toEqual([9, 9]); // acompanharam a 1ª tecla...
    act(() => { atual.handlers.updateGradeTotal(1, 90); });
    expect([1, 2, 3].map((n) => linha(atual, n).grade_total)).toEqual([90, 90, 90]); // ...e a 2ª: as três iguais
    expect(linha(atual, 2).grades).toEqual(linha(atual, 1).grades);
    expect(linha(atual, 3).grades).toEqual(linha(atual, 1).grades);
    card.unmount();
  });

  it("célula por célula na cor 1: as cores 2 e 3 acompanham a linha final (não só a 1ª célula)", () => {
    let atual!: ReturnType<typeof useFichaBom>;
    const card = cardComTresCores((r) => { atual = r; });
    act(() => { atual.handlers.toggleGradeAuto(false); });
    for (const [t, q] of [["34|PPP", 10], ["36|PP", 20], ["38|P", 30], ["40|M", 31]] as const) act(() => { atual.handlers.updateGradeCell(1, t, q); });
    expect(linha(atual, 1).grade_total).toBe(91);
    for (const n of [2, 3]) {
      expect(linha(atual, n).grades).toEqual(linha(atual, 1).grades);
      expect(linha(atual, n).grade_total).toBe(91);
    }
    card.unmount();
  });

  it("editar a cor 2 depois: ela para de acompanhar e a 3 segue a base", () => {
    let atual!: ReturnType<typeof useFichaBom>;
    const card = cardComTresCores((r) => { atual = r; });
    act(() => { atual.handlers.updateGradeTotal(1, 90); });
    act(() => { atual.handlers.updateGradeTotal(2, 50); }); // a pessoa mexe na própria linha da cor 2
    act(() => { atual.handlers.updateGradeTotal(1, 120); });
    expect([1, 2, 3].map((n) => linha(atual, n).grade_total)).toEqual([120, 50, 120]);
    card.unmount();
  });

  it("base digitada e apagada (0): as cores 2 e 3 voltam a vazias; ao digitar de novo voltam a acompanhar", () => {
    let atual!: ReturnType<typeof useFichaBom>;
    const card = cardComTresCores((r) => { atual = r; });
    act(() => { atual.handlers.updateGradeTotal(1, 90); });
    expect(numeros(atual)).toEqual([1, 2, 3]);
    act(() => { atual.handlers.updateGradeTotal(1, 0); }); // apaga a base
    expect(numeros(atual)).toEqual([1]); // 2 e 3 sem linha (vazias); a 1 é a linha do usuário, zerada
    expect(linha(atual, 1).grade_total).toBe(0);
    act(() => { atual.handlers.updateGradeTotal(1, 60); });
    expect(numeros(atual)).toEqual([1, 2, 3]);
    expect([2, 3].map((n) => linha(atual, n).grade_total)).toEqual([60, 60]);
    card.unmount();
  });

  it("acompanharBase (puro): base = 1ª linha COM quantidade que não é seguidora; sem base as seguidoras somem; idempotente e devolve a MESMA referência sem mudança", () => {
    const l = (n: number, total: number, g: Record<string, number> = { P: total }): GradeRow => ({ variante_numero: n, grades: g, grade_total: total });
    const prev = [l(1, 90, { P: 90 })];
    const a = acompanharBase(prev, [2, 3]);
    expect(a.map((g) => [g.variante_numero, g.grade_total])).toEqual([[1, 90], [2, 90], [3, 90]]);
    expect(acompanharBase(a, [2, 3])).toBe(a); // já iguais à base: nada muda
    expect(acompanharBase(prev, [])).toBe(prev);
    // a base muda → as seguidoras vão atrás; uma linha de total 0 NUNCA é base (sem o fallback `prev[0]`)
    expect(acompanharBase([l(1, 120, { P: 120 }), l(2, 90, { P: 90 })], [2]).find((g) => g.variante_numero === 2)!.grade_total).toBe(120);
    expect(acompanharBase([l(1, 0, { P: 0 })], [2])).toEqual([l(1, 0, { P: 0 })]); // sem base com quantidade: nada nasce
    expect(acompanharBase([l(1, 0, { P: 0 }), l(2, 90, { P: 90 })], [2])).toEqual([l(1, 0, { P: 0 })]); // base voltou a 0: a seguidora some
    // a seguidora nunca é a própria base (mesmo sendo a única com quantidade)
    expect(acompanharBase([l(2, 90, { P: 90 })], [2])).toEqual([]);
  });
});

describe("I3 (Ruling 57) — o Salvar do card invalida a distribuição do plano", () => {
  it("invalidarCachesDaFicha invalida a key da distribuição E as keys do BOM", () => {
    const qc = new QueryClient();
    const chaves = [chaveDistribuicaoPlano("m1"), ...chavesFichaBom("m1")];
    for (const k of chaves) qc.setQueryData(k, { x: 1 });
    for (const k of chaves) expect(qc.getQueryState(k)?.isInvalidated).toBe(false);
    invalidarCachesDaFicha(qc, "m1");
    for (const k of chaves) expect(qc.getQueryState(k)?.isInvalidated).toBe(true);
    // não mexe na distribuição de OUTRO card
    qc.setQueryData(chaveDistribuicaoPlano("m2"), { x: 1 });
    invalidarCachesDaFicha(qc, "m1");
    expect(qc.getQueryState(chaveDistribuicaoPlano("m2"))?.isInvalidated).toBe(false);
  });

  it("a key da query é a MESMA da invalidação e o pós-Salvar (`invalidarBom`) chama a invalidação completa", () => {
    const ler = (p: string) => readFileSync(process.cwd() + "/" + p, "utf8");
    expect(chaveDistribuicaoPlano("m1")).toEqual(["plan-ficha-plan-tecido-dist", "m1"]);
    expect(ler("src/components/planejamento/planejamento-detail/ficha/useFichaDados.ts")).toMatch(/queryKey:\s*chaveDistribuicaoPlano\(modeloId\)/);
    expect(ler("src/components/planejamento/planejamento-detail/ficha/useFichaTecnica.ts")).toMatch(/const invalidarBom = \(\) => invalidarCachesDaFicha\(qc, a\.modeloId\)/);
  });
});

// ── apoio ────────────────────────────────────────────────────────────────────────────────────────
function renderizar(el: ReturnType<typeof createElement>): { container: HTMLElement; unmount: () => void } {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  act(() => { root.render(el); });
  return { container, unmount: () => { act(() => { root.unmount(); }); container.remove(); } };
}

function props(extra: Record<string, unknown> = {}) {
  return {
    tamanhos: ["34|PPP", "36|PP", "38|P"],
    proporcoes: { "34|PPP": 1, "36|PP": 1, "38|P": 1 },
    onChangeProporcao: vi.fn(),
    grades: [{ variante_numero: 1, grades: { "34|PPP": 2, "36|PP": 0, "38|P": 0 }, grade_total: 2 }],
    onChangeGradeTotal: vi.fn(),
    onChangeGradeCell: vi.fn(),
    tecido1Variantes: [{ numero: 1, label: "Marrom" }],
    gradeAuto: false,
    onToggleGradeAuto: vi.fn(),
    ...extra,
  };
}

/** A grade do card de uma cor distribuída por 2 lojas (cada loja pelo MAIOR RESTO do pç dela — `destrincharMaiorResto`, como `distribuicao-produto.ts`: a soma das lojas fecha o pç) e a distribuição gravada no plano. */
function lojasDe(pcA: number, pcB: number) {
  const a = destrincharMaiorResto(pcA, PROP_MARIENE, GRADE_6, "letra");
  const b = destrincharMaiorResto(pcB, PROP_MARIENE, GRADE_6, "letra");
  const soma: Record<string, number> = {};
  for (const t of GRADE_6) soma[t] = (a[t] ?? 0) + (b[t] ?? 0);
  return { soma, distribuicao: { L1: { base: 0, grades: a, manuais: [] as string[], pc: pcA }, L2: { base: 0, grades: b, manuais: [] as string[], pc: pcB } } };
}

/** Os 9 blocos fixos com o Tecido 1 nas variantes dadas (slots 1..N). */
function blocosT1(variantes: string[]) {
  const vazio = hidratarBlocos({ tecidos: [], variantes: [], ocLinks: [], planejados: [] });
  return vazio.map((b) => (b.tipo === "tecido" && b.numero === 1 ? { ...b, artigo_id: "art", variantes: [...variantes, ...Array(10 - variantes.length).fill(null)] } : b));
}
