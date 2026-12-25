// @vitest-environment happy-dom
// E1 · delta da SOBRA (16/dez, desenho §13) — D5: o Sheet do Planejamento com a sobra pela proporção:
//  · o total DIGITADO fica (74 em 1-2-3-3 = 8/16/24/24, grade_total 74) e a cor mostra o ESTADO (sobra / confirmada / não se encaixa / não fecha);
//  · a confirmação do servidor (`marca`) só vale com total, tamanhos E proporção iguais à base lida (74 → 75 com a marca de 74 NÃO é "confirmada");
//  · o diálogo no Salvar (`portaoDaSobra`, `handleSave`/`salvarAntes`): Confirmar aplica os totais editados e manda `confirma_sobra: true` SÓ nas confirmadas; Cancelar não grava nada;
//  · o payload: `confirma_sobra` booleano em TODA linha do interno (BOM e CAD), `grade_total` = o digitado e as marcas (`sobra_confirmada_*`, `grade_total_*`) NUNCA vão;
//  · Ruling 78: plural calculado ("1 peça que sobra" / "N peças que sobram") e as entidades `Grade` / `Plan. Tecido` no filtro da Auditoria.
// O hook roda de verdade (mesmo harness do planejamento-grade-unica.test.ts: a proporção é estado do harness, a carga hidrata como numa abertura de card).
import { describe, it, expect, vi } from "vitest";
import { createElement, useState, act } from "react";
import { readFileSync } from "node:fs";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useFichaBom } from "@/components/planejamento/planejamento-detail/ficha/useFichaBom";
import type { FichaDados } from "@/components/planejamento/planejamento-detail/ficha/useFichaDados";
import {
  assinaturaBom, assinaturaSobra, bomSujoNaCaptura, confirmadasVigentes, coresComSobraPendente, estadoDaCorDaLinha, estadoDaDistribuicao, itensSobraDoCard, marcaDaLinha, montarGradesPayload, proporcaoMudouComMarca, snapshotBom,
} from "@/components/planejamento/planejamento-detail/ficha/ficha-calc";
import { gravarBomCompletoDuplicado, montarBomPayload } from "@/components/planejamento/planejamento-detail/ficha/persistir-bom";
import { montarCadPayload } from "@/components/planejamento/planejamento-detail/ficha/ficha-cad";
import { CanceladoPeloUsuario, portaoDaSobra, type ResultadoSobra } from "@/components/planejamento/planejamento-detail/save-ficha";
import { TEXTO_DISTRIBUICAO_PENDENTE, usePlanejamentoSave } from "@/components/planejamento/planejamento-detail/usePlanejamentoSave";
import { AvisoDistribuicao } from "@/components/planejamento/planejamento-detail/ficha/secoes/BomSecoes";
import { emptyDraft } from "@/components/planejamento/modelo-shared";
import { textoEstado, type ItemSobra } from "@/lib/grade-sobra";
import { destrincharGrade, destrincharMaiorResto } from "@/lib/grade-proporcao";
import { textoSobraNaoConfirmada } from "@/lib/erro-mensagem";
import { fotoPrincipal } from "@/lib/foto-principal";
import { GRADE_6 } from "../fixtures/grade-unica-casos";
import { AREAS_POR_TABELA } from "../fixtures/audit-campos-sensiveis";
import { OPCOES_AREA } from "@/lib/auditoria/areas";
import { OPCOES_VERBO_FILTRO } from "@/lib/auditoria/verbos";
import { ACAO_META } from "@/lib/audit-legivel";

const { rpcMock } = vi.hoisted(() => ({ rpcMock: vi.fn(() => Promise.resolve({ data: null, error: null })) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ select: () => ({ in: () => Promise.resolve({ data: [], error: null }) }) }), rpc: rpcMock },
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
// O Salvar de verdade grava por `salvar_card_planejamento`: o mock conta as chamadas (Cancelar = NENHUMA).
const { salvarCardPlanejamentoMock } = vi.hoisted(() => ({ salvarCardPlanejamentoMock: vi.fn() }));
vi.mock("@/components/planejamento/planejamento-detail/ficha/persistir-bom", async (orig) => ({
  ...(await orig<typeof import("@/components/planejamento/planejamento-detail/ficha/persistir-bom")>()),
  salvarCardPlanejamento: salvarCardPlanejamentoMock,
}));

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const PROP = { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 };
const GRADE_74 = { "34|PPP": 8, "36|PP": 16, "38|P": 24, "40|M": 24, "42|G": 0, "44|GG": 0 }; // a conta nova de 74 (§13.1): sobram 2
const GRADE_74_ANTIGA = { "34|PPP": 8, "36|PP": 16, "38|P": 25, "40|M": 25, "42|G": 0, "44|GG": 0 }; // a conta de antes (maior resto): Σ = 74
const FULANA = "11111111-1111-4111-8111-111111111111";
const QUANDO = "2026-12-15T15:00:00.000Z";

type Linha = { variante_numero: number; grades: Record<string, number>; grade_total: number } & Record<string, unknown>;
/** A linha que o servidor devolve para a cor `n` com a sobra CONFIRMADA (as 4 marcas). */
const linhaConfirmada = (n = 1, extra: Record<string, unknown> = {}): Linha => ({
  variante_numero: n, grades: GRADE_74, grade_total: 74,
  sobra_confirmada_por: FULANA, sobra_confirmada_em: QUANDO, grade_total_por: FULANA, grade_total_em: QUANDO, ...extra,
});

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

/** Monta `useFichaBom` de verdade com a CARGA do card (hidrata) — `grades` = o que o servidor devolve (com as marcas, se houver). */
function montar(params: {
  proporcoes?: Record<string, number>; proporcoesBase?: Record<string, number> | null; cores?: number[]; grades?: Linha[]; gradeExterna?: boolean;
  distribuicaoT1?: Record<string, unknown>; distribuicaoPronta?: boolean; onResult: (r: ReturnType<typeof useFichaBom>) => void;
}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const cores = params.cores ?? [1];
  const dados = {
    ...dadosMinimos(GRADE_6),
    ...(params.distribuicaoT1 ? { distribuicaoT1: params.distribuicaoT1 } : {}),
    distribuicaoPronta: params.distribuicaoPronta ?? true,
    tecidosData: {
      tecidos: [{ id: "mt1", tipo: "tecido", numero: 1, artigo_id: null, consumo: 1, loss_percent: 0, custo_previsto: 0 }],
      variantes: cores.map((o) => ({ modelo_tecido_id: "mt1", variante_tecido_id: `var-${o}`, ordem: o, multiplicador: 1, complementa_variante_ids: null, variantes_tecido: { artigo_id: null } })),
    },
    ocLinksData: [], aviamentosData: [], etiquetasData: [], gradesData: params.grades ?? [], cadData: null,
  } as unknown as FichaDados;
  function Harness() {
    const [prop, setProp] = useState<Record<string, number>>(params.proporcoes ?? PROP);
    const bom = useFichaBom({
      modeloId: "m1", habilitada: true, dados, tecidosPlanejados: [], proporcoes: prop,
      proporcoesBase: "proporcoesBase" in params ? params.proporcoesBase : undefined,
      setDraftTracked: ((fn: (d: any) => any) => { setProp((fn({ proporcoes: prop }) as any).proporcoes); }) as any,
      tamanhoTipo: "letra", gradeExterna: params.gradeExterna,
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

const linha = (bom: ReturnType<typeof useFichaBom>, n = 1) => bom.grades.find((g) => g.variante_numero === n)!;
const nomeDe = (id: string | null) => (id === FULANA ? "Fulana" : null);
const fmtData = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** Monta `usePlanejamentoSave` de verdade com uma ficha de mentira: `sobraPendente` devolve o item e `capturar` PARA o Salvar logo ali (registrando o que recebeu). */
function montarSalvar(itens: ItemSobra[], distribuicaoPendente = false) {
  salvarCardPlanejamentoMock.mockReset();
  const ficha: any = {
    podeGravarColunasDev: true, podeVerCustos: false,
    conflitoBomRef: { current: false }, verificandoBomRef: { current: false }, colecoesTouchadasRef: { current: true },
    setConflitoBom: vi.fn(), marcarSaveEmVoo: vi.fn(), bomMudouNoServidor: vi.fn(), invalidarBom: vi.fn(),
    bomPendenteDeGravar: () => true, bomPrefillPendente: () => false, nomeDaCor: () => "Azul", etapas: {}, distribuicaoPendente: () => distribuicaoPendente,
    sobraPendente: vi.fn(() => itens), aplicarTotaisSobra: vi.fn(), assinaturaSobra: vi.fn(() => "foto-da-linha"),
    capturar: vi.fn(() => { throw new Error("A captura parou aqui (teste)."); }),
  };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  qc.setQueryData(["modelo", "m1"], { id: "m1", enviado_cad: false });
  const draft = { ...emptyDraft(), nome: "Vestido Mariene", ref: "VE123", croqui_url: "croqui.jpg", fotos_modelo: ["foto1.jpg"] };
  const ref = <T,>(v: T) => ({ current: v });
  let api!: ReturnType<typeof usePlanejamentoSave>;
  function Harness() {
    api = usePlanejamentoSave({
      modeloId: "m1", isEdit: true, isRevenda: false, paOn: false, piOn: false, podeEditarPreco: false, podeEditarPrecoAtacado: false, podeVerCustos: false, podeEditarMO: false,
      podeEditarDev: true, podeEditarPlanejamento: true, refEditavel: false, categorias: [],
      draft, setDraft: vi.fn(), draftLiveRef: ref(draft), touchedRef: ref(new Set<string>()), baseRef: ref({ draft }), revRef: ref(1), retryRef: ref(false), savingRef: ref(false),
      conflitosRef: ref([]), setConflitos: vi.fn(), setUltimoMerge: vi.fn(), setEnviada: vi.fn(), setLancado: vi.fn(),
      moLinhasRef: ref([]), moBaseRef: ref([]), setMoLinhasBase: vi.fn(),
      gradeRevenda: {}, setGradeRevenda: vi.fn(), gradeRevendaDirty: false, gradeRevendaBaseRef: ref(""), gradeRevendaRevRef: ref(null), buildLinhasGradeRevenda: () => [],
      gradeCompradoPeloBom: false, qc, onSaved: vi.fn(), ficha, resetDraftBaseline: vi.fn(),
    } as any);
    return null;
  }
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  act(() => { root.render(createElement(QueryClientProvider, { client: qc }, createElement(Harness))); });
  return { ficha, get api() { return api; }, unmount: () => { act(() => { root.unmount(); }); container.remove(); } };
}
const itemDoDialogo: ItemSobra = { chave: "1", fotoPath: "foto1.jpg", nome: "Vestido Mariene", sku: "VE123", cor: "Azul", proporcoes: PROP, tamanhos: GRADE_6, tipo: "letra", total: 74 };

describe("a conta nova no Sheet (§13.1) — o total DIGITADO fica e a sobra aparece", () => {
  it("digitar 74 em 1-2-3-3 → 8/16/24/24 com total 74 e estado sobra 2", () => {
    let atual!: ReturnType<typeof useFichaBom>;
    const { unmount } = montar({ onResult: (r) => { atual = r; } });
    act(() => { atual.handlers.updateGradeTotal(1, 74); });
    expect(linha(atual).grades).toEqual(GRADE_74);
    expect(linha(atual).grade_total).toBe(74); // o digitado, não a soma (72)
    expect(atual.estadoDaCor(1)).toEqual({ tipo: "sobra", sobra: 2 });
    expect(textoEstado(atual.estadoDaCor(1), nomeDe, fmtData)).toBe("Sobram 2 peças pela proporção nesse total");
    expect(atual.coresComSobra()).toEqual([1]); // pede confirmação no Salvar
    unmount();
  });

  it("total que fecha na proporção (90 em 1-2-3-3) → 10/20/30/30, estado ok e nenhuma pendência", () => {
    let atual!: ReturnType<typeof useFichaBom>;
    const { unmount } = montar({ onResult: (r) => { atual = r; } });
    act(() => { atual.handlers.updateGradeTotal(1, 90); });
    expect(linha(atual).grade_total).toBe(90);
    expect(atual.estadoDaCor(1)).toEqual({ tipo: "ok" });
    expect(atual.coresComSobra()).toEqual([]);
    unmount();
  });

  it("linha carregada 74/8-16-24-24 com marca → confirmada, sem pendência", () => {
    let atual!: ReturnType<typeof useFichaBom>;
    const { unmount } = montar({ grades: [linhaConfirmada()], proporcoesBase: PROP, onResult: (r) => { atual = r; } });
    expect(atual.estadoDaCor(1)).toEqual({ tipo: "confirmada", sobra: 2, por: FULANA, em: QUANDO });
    expect(textoEstado(atual.estadoDaCor(1), nomeDe, fmtData)).toBe("Confirmado por Fulana em 15/12/2026 · sobram 2");
    expect(atual.coresComSobra()).toEqual([]);
    // as marcas NÃO entram no estado da tela (GradeRow) nem no "não salvo"
    expect(Object.keys(linha(atual)).sort()).toEqual(["grade_total", "grades", "variante_numero"]);
    unmount();
  });

  it("linha 'conta antiga' 74 = 8/16/25/25 (Σ = T) carregada → nao_encaixa com o nome; não pendente", () => {
    let atual!: ReturnType<typeof useFichaBom>;
    const { unmount } = montar({ grades: [{ variante_numero: 1, grades: GRADE_74_ANTIGA, grade_total: 74, grade_total_por: FULANA, grade_total_em: QUANDO }], onResult: (r) => { atual = r; } });
    expect(atual.estadoDaCor(1)).toEqual({ tipo: "nao_encaixa", sobra: 2, por: FULANA });
    expect(textoEstado(atual.estadoDaCor(1), nomeDe, fmtData)).toBe("Fulana, esta cor está com total que não se encaixa na proporção, sobrando 2 peças.");
    expect(textoEstado({ tipo: "nao_encaixa", sobra: 1, por: null }, nomeDe, fmtData)).toBe("Esta cor está com total que não se encaixa na proporção, sobrando 1 peça.");
    expect(atual.coresComSobra()).toEqual([]); // o âmbar das linhas que o sistema já tinha repartido NUNCA abre diálogo (Review Focus 1)
    unmount();
  });

  it("mudar a proporção com auto → total mantido, tamanhos pela nova, sobra → pendente (a confirmação cai: os tamanhos mudaram)", () => {
    let atual!: ReturnType<typeof useFichaBom>;
    const { unmount } = montar({ grades: [linhaConfirmada()], proporcoesBase: PROP, onResult: (r) => { atual = r; } });
    act(() => { atual.handlers.updateProporcao("42|G", 2); }); // 1-2-3-3-2 → Σ 11: 6/12/18/18/12 (Σ 66) e sobram 8
    expect(linha(atual).grade_total).toBe(74);
    expect(linha(atual).grades).toEqual(destrincharGrade(74, { ...PROP, "42|G": 2 }, GRADE_6, "letra"));
    expect(atual.estadoDaCor(1)).toEqual({ tipo: "sobra", sobra: 8 });
    expect(atual.coresComSobra()).toEqual([1]);
    unmount();
  });

  it("marca + proporção trocada com auto desligado → nao_fecha", () => {
    let atual!: ReturnType<typeof useFichaBom>;
    const { unmount } = montar({ grades: [linhaConfirmada()], proporcoesBase: PROP, onResult: (r) => { atual = r; } });
    act(() => { atual.handlers.toggleGradeAuto(false); });
    act(() => { atual.handlers.updateProporcao("34|PPP", 3); }); // 3-2-3-3: os tamanhos 8/16/24/24 não são mais a conta nova
    expect(linha(atual).grades).toEqual(GRADE_74); // auto desligado: a grade fica como está
    expect(atual.estadoDaCor(1)).toEqual({ tipo: "nao_fecha", soma: 72 });
    expect(textoEstado(atual.estadoDaCor(1), nomeDe, fmtData)).toBe("não fecha");
    expect(atual.coresComSobra()).toEqual([]); // "não fecha" não é a sobra aceita: o servidor recusa (grade_nao_fecha) e a tela já avisa
    unmount();
  });
});

describe("Debugger C-009/C-015: proporção mudada com o automático desligado e cor com sobra CONFIRMADA — o BOM vai junto para o servidor recusar", () => {
  const PROP_1111 = { "34|PPP": 1, "36|PP": 1, "38|P": 1, "40|M": 1, "42|G": 0, "44|GG": 0 };
  const marcaNoServidor = linhaConfirmada() as any;
  const ler = (p: string) => readFileSync(process.cwd() + "/" + p, "utf8");

  it("os passos do verificacao-C009: 74 confirmado em 1-2-3-3 → desliga o automático → proporção 1-1-1-1: as células NÃO mexem (o snapshot do BOM é o mesmo = 'não sujo'), mas a ficha fica tocada e o BOM tem de ir", () => {
    let atual!: ReturnType<typeof useFichaBom>;
    const { unmount } = montar({ grades: [linhaConfirmada()], proporcoesBase: PROP, onResult: (r) => { atual = r; } });
    act(() => { atual.handlers.toggleGradeAuto(false); });
    const antes = snapshotBom(atual.estadoRef.current);
    expect(atual.colecoesTouchadasRef.current).toBe(false); // nada tocado ainda: desligar o automático não toca a grade
    act(() => { atual.handlers.updateProporcao("36|PP", 1); });
    act(() => { atual.handlers.updateProporcao("38|P", 1); });
    act(() => { atual.handlers.updateProporcao("40|M", 1); });
    expect(linha(atual).grades).toEqual(GRADE_74); // auto desligado: a grade fica como está (8/16/24/24, total 74)
    expect(linha(atual).grade_total).toBe(74);
    expect(atual.estadoDaCor(1)).toEqual({ tipo: "nao_fecha", soma: 72 }); // o vermelho que a tela já mostra
    const depois = snapshotBom(atual.estadoRef.current);
    expect(depois).toBe(antes); // a proporção está fora do snapshot do BOM
    expect(bomSujoNaCaptura(atual.colecoesTouchadasRef.current, depois, antes)).toBe(false); // por isso o `gravar` antigo era false e o Salvar ia com `_bom: null`
    expect(atual.colecoesTouchadasRef.current).toBe(true); // o conserto: a proporção mudada conta como mudança da ficha
    // …e a condição que força o BOM junto é verdadeira com a proporção NOVA contra a base do servidor
    expect(proporcaoMudouComMarca({ proporcoes: PROP_1111, proporcoesBase: PROP, tamanhos: GRADE_6, marcas: [linhaConfirmada() as any] })).toBe(true);
    unmount();
  });

  it("com o automático LIGADO nada muda: a proporção refaz os tamanhos (o BOM já ia) e o diálogo pede de novo; sem a marca antiga na tela", () => {
    let atual!: ReturnType<typeof useFichaBom>;
    const { unmount } = montar({ grades: [linhaConfirmada()], proporcoesBase: PROP, onResult: (r) => { atual = r; } });
    act(() => { atual.handlers.updateProporcao("42|G", 2); });
    expect(atual.colecoesTouchadasRef.current).toBe(true);
    expect(linha(atual).grades).toEqual(destrincharGrade(74, { ...PROP, "42|G": 2 }, GRADE_6, "letra"));
    expect(atual.coresComSobra()).toEqual([1]);
    unmount();
  });

  it("mudar a proporção com o automático desligado e NADA confirmado (sem marca): ainda marca tocado, e a condição do BOM junto é falsa (total = soma não depende da proporção)", () => {
    let atual!: ReturnType<typeof useFichaBom>;
    const semMarca: Linha = { variante_numero: 1, grades: { ...GRADE_74, "38|P": 25, "40|M": 25 }, grade_total: 74 };
    const { unmount } = montar({ grades: [semMarca], proporcoesBase: PROP, onResult: (r) => { atual = r; } });
    act(() => { atual.handlers.toggleGradeAuto(false); });
    act(() => { atual.handlers.updateProporcao("34|PPP", 3); });
    expect(atual.colecoesTouchadasRef.current).toBe(true);
    expect(proporcaoMudouComMarca({ proporcoes: { ...PROP, "34|PPP": 3 }, proporcoesBase: PROP, tamanhos: GRADE_6, marcas: [semMarca as any] })).toBe(false);
    unmount();
  });

  it("card COMPRADO (grade externa): a proporção com o automático desligado NÃO marca tocado (a grade dele é outra; o BOM dele só grava pela grade)", () => {
    let atual!: ReturnType<typeof useFichaBom>;
    const { unmount } = montar({ grades: [linhaConfirmada()], proporcoesBase: PROP, gradeExterna: true, onResult: (r) => { atual = r; } });
    act(() => { atual.handlers.toggleGradeAuto(false); });
    act(() => { atual.handlers.updateProporcao("34|PPP", 3); });
    expect(atual.colecoesTouchadasRef.current).toBe(false);
    unmount();
  });

  it("proporcaoMudouComMarca (puro): só com proporção DIFERENTE da base E marca no servidor; base desconhecida, mesma proporção (inclusive reduzida escrita igual) ou lista sem marca = false", () => {
    const base = { proporcoes: PROP, proporcoesBase: PROP, tamanhos: GRADE_6, marcas: [marcaNoServidor] };
    expect(proporcaoMudouComMarca({ ...base, proporcoes: PROP_1111 })).toBe(true);
    expect(proporcaoMudouComMarca(base)).toBe(false); // igual à base
    expect(proporcaoMudouComMarca({ ...base, proporcoes: { ...PROP, "42|G": 0 } })).toBe(false); // 0 explícito = ausente
    expect(proporcaoMudouComMarca({ ...base, proporcoes: PROP_1111, proporcoesBase: null })).toBe(false); // a proporção do servidor não é conhecida: não decide
    expect(proporcaoMudouComMarca({ ...base, proporcoes: PROP_1111, proporcoesBase: undefined })).toBe(false);
    expect(proporcaoMudouComMarca({ ...base, proporcoes: PROP_1111, marcas: [] })).toBe(false);
    expect(proporcaoMudouComMarca({ ...base, proporcoes: PROP_1111, marcas: undefined })).toBe(false);
    expect(proporcaoMudouComMarca({ ...base, proporcoes: PROP_1111, marcas: [{ ...(marcaNoServidor as any), sobra_confirmada_em: null }] })).toBe(false); // linha sem marca
    // uma das 2 cores com marca basta
    expect(proporcaoMudouComMarca({ ...base, proporcoes: PROP_1111, marcas: [{ ...(marcaNoServidor as any), sobra_confirmada_em: null }, marcaNoServidor] })).toBe(true);
  });

  it("fiação: o `gravar` do `capturar` soma `gravaPelaProporcao` (só card interno, com a proporção do retry/rascunho contra a base) e o BOM só vai com `podeEditar`", () => {
    const fonte = ler("src/components/planejamento/planejamento-detail/ficha/useFichaTecnica.ts");
    expect(fonte).toMatch(/const gravaPelaProporcao = !compradoRef\.current\s*&& proporcaoMudouComMarca\(\{ proporcoes: opts\?\.proporcoes \?\? a\.proporcoes, proporcoesBase: a\.proporcoesBase, tamanhos: dados\.tamanhos, marcas: dados\.gradesData \}\);/);
    expect(fonte).toMatch(/const gravar = podeEditarRef\.current\s*&& \(\(bomSujo \|\| bom\.prefillPendenteRef\.current\) \|\| gravaPelaGrade \|\| gravaPelaProporcao\);/);
    // o `_bom` do payload só vai com `gravar` (persistir-bom): é por ISSO que o `gravar` tem de ser verdadeiro
    expect(ler("src/components/planejamento/planejamento-detail/ficha/persistir-bom.ts")).toContain("_bom: i.bom.gravar ? montarBomPayload(i.bom) : null,");
  });
});

describe("a marca do servidor só vale com total, tamanhos E proporção iguais à base", () => {
  it("74 → 75 com a marca de 74 NÃO sai 'confirmada' (mesmos tamanhos 8/16/24/24): vira 'sobra' de 3; voltar ao 74 volta ao confirmado", () => {
    let atual!: ReturnType<typeof useFichaBom>;
    const { unmount } = montar({ grades: [linhaConfirmada()], proporcoesBase: PROP, onResult: (r) => { atual = r; } });
    act(() => { atual.handlers.updateGradeTotal(1, 75); });
    expect(linha(atual).grades).toEqual(GRADE_74); // a conta nova de 75 dá os MESMOS tamanhos
    expect(atual.estadoDaCor(1)).toEqual({ tipo: "sobra", sobra: 3 });
    expect(atual.coresComSobra()).toEqual([1]);
    act(() => { atual.handlers.updateGradeTotal(1, 74); });
    expect(atual.estadoDaCor(1).tipo).toBe("confirmada"); // linha igual à base de novo
    expect(atual.coresComSobra()).toEqual([]);
    unmount();
  });

  it("mesma linha, proporção diferente da do servidor (2-4-6-6 × 1-2-3-3: mesma proporção reduzida) → a confirmação NÃO vale; com a proporção da base igual, vale", () => {
    const dobrada = { "34|PPP": 2, "36|PP": 4, "38|P": 6, "40|M": 6, "42|G": 0, "44|GG": 0 };
    let a!: ReturnType<typeof useFichaBom>;
    const m1 = montar({ proporcoes: dobrada, proporcoesBase: PROP, grades: [linhaConfirmada()], onResult: (r) => { a = r; } });
    expect(a.estadoDaCor(1)).toEqual({ tipo: "sobra", sobra: 2 }); // total e tamanhos iguais, proporção trocada: marca null
    m1.unmount();
    let b!: ReturnType<typeof useFichaBom>;
    const m2 = montar({ proporcoes: dobrada, proporcoesBase: dobrada, grades: [linhaConfirmada()], onResult: (r) => { b = r; } });
    expect(b.estadoDaCor(1).tipo).toBe("confirmada");
    m2.unmount();
  });

  it("marcaDaLinha (puro): sem marca gravada = null; total ou tamanhos diferentes = null; proporção não conhecida só confere total + tamanhos", () => {
    const base = linhaConfirmada() as any;
    const l = { variante_numero: 1, grades: GRADE_74, grade_total: 74 };
    const i = { linha: l, base, proporcoes: PROP, tamanhos: GRADE_6 };
    expect(marcaDaLinha(i)).toEqual({ por: FULANA, em: QUANDO });
    expect(marcaDaLinha({ ...i, base: { ...base, sobra_confirmada_em: null } })).toBeNull();
    expect(marcaDaLinha({ ...i, base: undefined })).toBeNull();
    expect(marcaDaLinha({ ...i, linha: { ...l, grade_total: 75 } })).toBeNull();
    expect(marcaDaLinha({ ...i, linha: { ...l, grades: { ...GRADE_74, "34|PPP": 9 } } })).toBeNull();
    expect(marcaDaLinha({ ...i, proporcoesBase: PROP })).not.toBeNull();
    expect(marcaDaLinha({ ...i, proporcoesBase: { ...PROP, "34|PPP": 2 } })).toBeNull();
  });
});

describe("cor distribuída por loja: o maior resto, sem sobra (Ruling 50 / §13.1)", () => {
  it("digitar 74 em 1-2-3-3 → 8/16/25/25 (Σ = 74), sem sobra, confirma_sobra false aceito", () => {
    const dist = { L1: { base: 0, grades: destrincharMaiorResto(74, PROP, GRADE_6, "letra"), manuais: [] as string[], pc: 74 } };
    let atual!: ReturnType<typeof useFichaBom>;
    const { unmount } = montar({ distribuicaoT1: { "var-1": dist }, onResult: (r) => { atual = r; } });
    act(() => { atual.handlers.updateGradeTotal(1, 74); });
    expect(linha(atual).grades).toEqual(GRADE_74_ANTIGA);
    expect(linha(atual).grade_total).toBe(74);
    expect(atual.estadoDaCor(1)).toEqual({ tipo: "ok" }); // distribuída nunca pede confirmação
    expect(atual.coresComSobra()).toEqual([]);
    // o servidor recebe `confirma_sobra: false` e aceita (total = Σ)
    expect(montarGradesPayload(atual.estadoRef.current.grades, new Set()).map((g) => g.confirma_sobra)).toEqual([false]);
    // mudar a proporção também segue o maior resto na cor distribuída
    act(() => { atual.handlers.updateProporcao("42|G", 2); });
    expect(somaDe(linha(atual).grades)).toBe(74);
    expect(linha(atual).grades).toEqual(destrincharMaiorResto(74, { ...PROP, "42|G": 2 }, GRADE_6, "letra"));
    unmount();
  });
});

const somaDe = (g: Record<string, number>) => Object.values(g).reduce((s, v) => s + v, 0);

describe("o payload: confirma_sobra só nas confirmadas, grade_total = o digitado, marcas nunca", () => {
  function doisCards() {
    let atual!: ReturnType<typeof useFichaBom>;
    const m = montar({ cores: [1, 2], grades: [linhaConfirmada(1), linhaConfirmada(2, { grade_total: 90, grades: { "34|PPP": 10, "36|PP": 20, "38|P": 30, "40|M": 30, "42|G": 0, "44|GG": 0 } })], onResult: (r) => { atual = r; } });
    return { m, get bom() { return atual; } };
  }

  it("BOM e CAD: true só nas confirmadas; demais false; chaves = só as 4; nenhuma marca", () => {
    const c = doisCards();
    act(() => { c.bom.handlers.updateGradeTotal(1, 74); }); // igual à base: segue confirmada (mas aqui a pessoa a confirma de novo, como no diálogo)
    act(() => { c.bom.handlers.updateGradeTotal(2, 83); }); // 83 em 1-2-3-3 → sobra 2, não confirmada no diálogo
    const grades = c.bom.estadoRef.current.grades;
    const confirmadas = new Set([1]);
    const bom = { estado: c.bom.estadoRef.current, gradesPayload: null, sobraConfirmadas: confirmadas } as any;
    const g = montarBomPayload(bom).grades as any[];
    expect(g.map((x) => [x.variante_numero, x.grade_total, x.confirma_sobra])).toEqual([[1, 74, true], [2, 83, false]]);
    for (const x of g) expect(Object.keys(x).sort()).toEqual(["confirma_sobra", "grade_total", "grades", "variante_numero"]);
    expect(JSON.stringify(g)).not.toMatch(/sobra_confirmada_|grade_total_por|grade_total_em/);
    const cad = montarCadPayload({ cad: [], grades, aviamentos: [], etiquetas: [], proporcoes: PROP, sobraConfirmadas: confirmadas })._grades;
    expect(cad.map((x) => [x.variante_numero, x.grade_total, x.confirma_sobra])).toEqual([[1, 74, true], [2, 83, false]]);
    c.m.unmount();
  });

  it("sem a lista de confirmadas (comprado, comparações): a chave NÃO vai; com a lista vazia, TODA linha leva false (nunca sobra calada)", () => {
    const l = [{ variante_numero: 1, grades: GRADE_74, grade_total: 74 }];
    expect(Object.keys(montarGradesPayload(l)[0]).sort()).toEqual(["grade_total", "grades", "variante_numero"]);
    expect(montarGradesPayload(l, new Set())[0].confirma_sobra).toBe(false);
    // a assinatura do "não salvo" (R5) NÃO enxerga confirma_sobra nem marca
    const estado = { blocks: [], aviamentos: [], etiquetas: [], grades: l };
    expect(assinaturaBom(estado as any)).toBe(assinaturaBom({ ...estado, grades: [{ ...l[0], sobra_confirmada_em: QUANDO } as any] } as any));
  });

  it("a confirmação só vale para a linha que foi confirmada: depois de editar o total/proporção, o payload volta a false", () => {
    const c = doisCards();
    act(() => { c.bom.handlers.updateGradeTotal(1, 76); }); // sobra 4 (confirmada no diálogo nesta linha)
    const foto = new Map([[1, assinaturaSobra(linha(c.bom, 1), PROP, GRADE_6)!]]);
    expect([...confirmadasVigentes(c.bom.estadoRef.current.grades, foto, PROP, GRADE_6)]).toEqual([1]);
    act(() => { c.bom.handlers.updateGradeTotal(1, 77); }); // a tecla digitada em voo mexeu na linha
    expect([...confirmadasVigentes(c.bom.estadoRef.current.grades, foto, PROP, GRADE_6)]).toEqual([]);
    // a proporção mudou (merge do retry do P0409): a foto não vale mais
    act(() => { c.bom.handlers.updateGradeTotal(1, 76); });
    expect([...confirmadasVigentes(c.bom.estadoRef.current.grades, foto, PROP, GRADE_6)]).toEqual([1]);
    expect([...confirmadasVigentes(c.bom.estadoRef.current.grades, foto, { ...PROP, "42|G": 1 }, GRADE_6)]).toEqual([]);
    expect([...confirmadasVigentes(c.bom.estadoRef.current.grades, undefined, PROP, GRADE_6)]).toEqual([]);
    c.m.unmount();
  });
});

describe("Duplicar (S2, Ruling 64): quem duplica vira o 'Confirmado por' das cores cuja ORIGEM tem a sobra confirmada", () => {
  it("confirma_sobra: true só nas cores com marca na origem; as demais false; nenhuma marca no payload", async () => {
    rpcMock.mockClear();
    const origem = {
      blocks: [], aviamentos: [], etiquetas: [], observacoes_tecnicas: "", custos_adicionais: [], proporcoes: PROP, obsBlocoLinhas: [],
      grades: [{ variante_numero: 1, grades: GRADE_74, grade_total: 74 }, { variante_numero: 2, grades: GRADE_74_ANTIGA, grade_total: 74 }],
      gradesComSobraConfirmada: [1],
    } as any;
    await gravarBomCompletoDuplicado("novo-id", origem);
    const [nome, args] = rpcMock.mock.calls[0] as unknown as [string, any];
    expect(nome).toBe("salvar_card_planejamento_inicial"); // Task 9 (campos obrigatórios), item B: a cópia grava pela porta de criação
    expect(args._bom.grades.map((g: any) => [g.variante_numero, g.grade_total, g.confirma_sobra])).toEqual([[1, 74, true], [2, 74, false]]);
    expect(JSON.stringify(args)).not.toMatch(/sobra_confirmada_|grade_total_por|grade_total_em/);
  });

  it("a leitura da origem (`buscarModeloParaCopia`) pede só `sobra_confirmada_em` e devolve os NÚMEROS das cores confirmadas (as marcas não viajam)", () => {
    const fonte = readFileSync(process.cwd() + "/src/components/desenvolvimento/importar/useModeloParaCopia.ts", "utf8");
    expect(fonte).toContain('.select("variante_numero, grades, grade_total, sobra_confirmada_em")');
    expect(fonte).toContain("gradesComSobraConfirmada:");
  });
});

describe("o diálogo no Salvar: total editado vai ao estado e ao payload; Cancelar não grava", () => {
  it("total editado no diálogo vai ao estado e ao payload (aplicarTotaisSobra é SÍNCRONO no espelho que o Salvar lê)", () => {
    let atual!: ReturnType<typeof useFichaBom>;
    const { unmount } = montar({ onResult: (r) => { atual = r; } });
    act(() => { atual.handlers.updateGradeTotal(1, 74); });
    // a pessoa troca 74 por 83 no diálogo e confirma: o `capturar` lê `estadoRef` NA MESMA hora (antes do próximo render)
    let visto: any;
    act(() => {
      atual.aplicarTotaisSobra({ 1: 83 });
      visto = atual.estadoRef.current.grades.find((g) => g.variante_numero === 1);
    });
    expect(visto.grade_total).toBe(83);
    expect(visto.grades).toEqual(destrincharGrade(83, PROP, GRADE_6, "letra")); // 9/18/27/27 (k = 9), sobram 2
    expect(linha(atual).grade_total).toBe(83); // e a tela
    const payload = montarBomPayload({ estado: atual.estadoRef.current, gradesPayload: null, sobraConfirmadas: new Set([1]) } as any).grades as any[];
    expect(payload[0]).toMatchObject({ variante_numero: 1, grade_total: 83, confirma_sobra: true });
    expect(atual.estadoDaCor(1)).toEqual({ tipo: "sobra", sobra: 2 }); // a confirmação vive no servidor depois do Salvar, não na tela
    unmount();
  });

  it("portaoDaSobra: sem nada a perguntar segue na hora; Confirmar aplica UMA vez; Cancelar rejeita CanceladoPeloUsuario e NÃO aplica", async () => {
    const item: ItemSobra = { chave: "1", fotoPath: null, nome: "Vestido", sku: "VE1", cor: "Azul", proporcoes: PROP, tamanhos: GRADE_6, tipo: "letra", total: 74 };
    const perguntar = vi.fn();
    const aplicar = vi.fn();
    await portaoDaSobra({ pendentes: () => [], perguntar, aplicar });
    expect(perguntar).not.toHaveBeenCalled();
    expect(aplicar).not.toHaveBeenCalled();

    const r: ResultadoSobra = { totais: { "1": 83 }, confirmadas: ["1"] };
    await portaoDaSobra({ pendentes: () => [item], perguntar: perguntar.mockResolvedValueOnce(r), aplicar });
    expect(perguntar).toHaveBeenCalledWith([item]);
    expect(aplicar).toHaveBeenCalledTimes(1);
    expect(aplicar).toHaveBeenCalledWith(r);

    aplicar.mockClear();
    const erro = await portaoDaSobra({ pendentes: () => [item], perguntar: vi.fn().mockRejectedValueOnce(new CanceladoPeloUsuario()), aplicar }).catch((e) => e);
    expect(erro).toBeInstanceOf(CanceladoPeloUsuario);
    expect(erro.salvarFalhou).toBe(true); // o Enviar à Explosão só aborta, sem toast de erro
    expect(aplicar).not.toHaveBeenCalled();
  });


  it("Cancelar não chama salvarCardPlanejamento (nem captura): o diálogo abre no handleSave e o Cancelar não deixa nada para trás", async () => {
    const s = montarSalvar([itemDoDialogo]);
    act(() => { s.api.handleSave(); });
    expect(s.api.dialogoSobra.itens).toEqual([itemDoDialogo]); // o diálogo abriu ANTES de qualquer Salvar
    expect(s.ficha.capturar).not.toHaveBeenCalled();
    await act(async () => { s.api.dialogoSobra.cancelar(); });
    expect(s.api.dialogoSobra.itens).toBeNull();
    expect(s.ficha.aplicarTotaisSobra).not.toHaveBeenCalled();
    expect(s.ficha.capturar).not.toHaveBeenCalled();
    expect(salvarCardPlanejamentoMock).not.toHaveBeenCalled();
    expect(s.api.save.isPending).toBe(false);
    s.unmount();
  });

  it("Cancelar no salvarAntes (Enviar à Explosão) rejeita CanceladoPeloUsuario com salvarFalhou e nada é salvo", async () => {
    const s = montarSalvar([itemDoDialogo]);
    let resultado!: Promise<any>;
    act(() => { resultado = s.api.salvarAntes().catch((e) => e); }); // o catch já preso (a rejeição não pode ficar sem tratador)
    expect(s.api.dialogoSobra.itens).not.toBeNull();
    await act(async () => { s.api.dialogoSobra.cancelar(); });
    const erro = await resultado;
    expect(erro).toBeInstanceOf(CanceladoPeloUsuario);
    expect(erro.salvarFalhou).toBe(true);
    expect(s.ficha.capturar).not.toHaveBeenCalled();
    expect(salvarCardPlanejamentoMock).not.toHaveBeenCalled();
    s.unmount();
  });

  it("Confirmar: aplica os totais editados, guarda a foto da linha e SÓ ENTÃO captura — com as confirmadas na mão e a foto/nome/REF do card no diálogo", async () => {
    const s = montarSalvar([itemDoDialogo]);
    act(() => { s.api.handleSave(); });
    // o que o diálogo recebeu do card: foto pela hierarquia do dono (modelo > croqui…), nome e REF
    expect(s.ficha.sobraPendente).toHaveBeenCalledWith({ fotoPath: "foto1.jpg", nome: "Vestido Mariene", ref: "VE123" }, expect.any(Map));
    await act(async () => { s.api.dialogoSobra.confirmar({ totais: { "1": 83 }, confirmadas: ["1"] }); });
    expect(s.ficha.aplicarTotaisSobra).toHaveBeenCalledWith({ 1: 83 });
    expect(s.ficha.assinaturaSobra).toHaveBeenCalledWith(1);
    await vi.waitFor(() => expect(s.ficha.capturar).toHaveBeenCalledTimes(1));
    const opts = s.ficha.capturar.mock.calls[0][1];
    expect(opts.sobraConfirmadas).toEqual(new Map([[1, "foto-da-linha"]])); // `confirma_sobra: true` só na cor confirmada (a captura confere a foto)
    expect(s.api.dialogoSobra.itens).toBeNull();
    s.unmount();
  });

  it("sem cor em sobra o Salvar segue na hora (síncrono) e o diálogo nem abre", async () => {
    const s = montarSalvar([]);
    act(() => { s.api.handleSave(); });
    expect(s.api.dialogoSobra.itens).toBeNull();
    await vi.waitFor(() => expect(s.ficha.capturar).toHaveBeenCalledTimes(1));
    s.unmount();
  });
});

// ── Ruling 85 / P-57 — a janela da DISTRIBUIÇÃO por loja não carregada ─────────────────────────────────────────────────────────────────────────────────────────
describe("distribuição por loja ainda não carregada: o Salvar espera e a cor distribuída nunca vira sobra confirmada", () => {
  it("estadoDaDistribuicao (P-57): carregando → pendente; 1ª carga com erro → erro + 'Tentando…' na releitura; chegou uma vez → pronta, e refetch que falha DEPOIS mantém o último dado", () => {
    expect(estadoDaDistribuicao({ data: undefined, isError: false, isFetching: true })).toEqual({ pronta: false, erro: false, tentando: false }); // 1ª carga em curso
    expect(estadoDaDistribuicao({ data: undefined, isError: true, isFetching: false, errorUpdateCount: 1 })).toEqual({ pronta: false, erro: true, tentando: false }); // errou (depois do retry)
    // "Tentar de novo": o RQ zera `isError` ao começar a releitura de query sem dado — o `errorUpdateCount` guarda que já errou
    expect(estadoDaDistribuicao({ data: undefined, isError: false, isFetching: true, errorUpdateCount: 1 })).toEqual({ pronta: false, erro: true, tentando: true });
    expect(estadoDaDistribuicao({ data: {}, isError: false, isFetching: false })).toEqual({ pronta: true, erro: false, tentando: false });
    // sem nenhuma cor distribuída o plano devolve `{}` (DEFINIDO): pronta, não pendente
    expect(estadoDaDistribuicao({ data: {}, isError: true, isFetching: false, errorUpdateCount: 2 })).toEqual({ pronta: true, erro: false, tentando: false }); // refetch com erro DEPOIS de carregado: mantém o último dado bom
  });

  it("coresComSobraPendente com a distribuição NÃO pronta: nada se pergunta (a cor distribuída viraria 'sobra confirmada'); pronta volta a perguntar, e distribuída nunca", () => {
    const grades = [{ variante_numero: 1, grades: GRADE_74, grade_total: 74 }];
    expect(coresComSobraPendente(grades, [], PROP, GRADE_6, "letra", { distribuicaoPronta: false })).toEqual([]);
    expect(coresComSobraPendente(grades, [], PROP, GRADE_6, "letra", { distribuicaoPronta: true })).toEqual([1]);
    expect(coresComSobraPendente(grades, [], PROP, GRADE_6, "letra", { distribuicaoPronta: true, distribuidas: new Set([1]) })).toEqual([]);
  });

  it("o hook: com a distribuição não pronta `coresComSobra()` é [] (mesmo com a linha na forma da sobra); ao chegar, a cor sem distribuição volta a pedir confirmação", () => {
    let a!: ReturnType<typeof useFichaBom>;
    const m1 = montar({ distribuicaoPronta: false, grades: [{ variante_numero: 1, grades: GRADE_74, grade_total: 74 }], onResult: (r) => { a = r; } });
    expect(a.coresComSobra()).toEqual([]);
    m1.unmount();
    let b!: ReturnType<typeof useFichaBom>;
    const m2 = montar({ distribuicaoPronta: true, grades: [{ variante_numero: 1, grades: GRADE_74, grade_total: 74 }], onResult: (r) => { b = r; } });
    expect(b.coresComSobra()).toEqual([1]);
    m2.unmount();
  });

  it("Salvar travado antes da distribuição chegar: handleSave não abre diálogo nem captura; salvarAntes (Enviar à Explosão) recusa com o texto PT; nada é gravado", async () => {
    const s = montarSalvar([itemDoDialogo], true);
    act(() => { s.api.handleSave(); });
    expect(s.api.dialogoSobra.itens).toBeNull();
    expect(s.ficha.sobraPendente).not.toHaveBeenCalled();
    expect(s.ficha.capturar).not.toHaveBeenCalled();
    expect(s.api.save.isPending).toBe(false);
    const erro = await s.api.salvarAntes().catch((e) => e);
    expect(erro).toBeInstanceOf(Error);
    expect(erro.message).toBe(TEXTO_DISTRIBUICAO_PENDENTE);
    expect(s.ficha.capturar).not.toHaveBeenCalled();
    expect(salvarCardPlanejamentoMock).not.toHaveBeenCalled();
    s.unmount();
  });

  it("o aviso: erro → 'Não foi possível carregar os dados.' + 'Tentar de novo' (clica = tenta); durante a releitura 'Tentando…' desabilitado; carregando só avisa; carregada não mostra nada", () => {
    const tentar = vi.fn();
    const render = (d: any) => { const c = document.createElement("div"); document.body.appendChild(c); const root = createRoot(c); act(() => { root.render(createElement(AvisoDistribuicao, { d })); }); return { c, fim: () => { act(() => root.unmount()); c.remove(); } }; };
    const erro = render({ pendente: true, erro: true, tentando: false, tentarDeNovo: tentar });
    expect(erro.c.textContent).toContain("Não foi possível carregar os dados.");
    const botao = erro.c.querySelector("button") as HTMLButtonElement;
    expect(botao.textContent).toBe("Tentar de novo");
    act(() => { botao.click(); });
    expect(tentar).toHaveBeenCalledTimes(1);
    erro.fim();
    const tentando = render({ pendente: true, erro: true, tentando: true, tentarDeNovo: tentar });
    const b2 = tentando.c.querySelector("button") as HTMLButtonElement;
    expect(b2.textContent).toBe("Tentando…");
    expect(b2.disabled).toBe(true);
    tentando.fim();
    const carregando = render({ pendente: true, erro: false, tentando: false, tentarDeNovo: tentar });
    expect(carregando.c.querySelector("[data-testid='aviso-distribuicao-carregando']")).not.toBeNull();
    expect(carregando.c.querySelector("button")).toBeNull();
    carregando.fim();
    const pronta = render({ pendente: false, erro: false, tentando: false, tentarDeNovo: tentar });
    expect(pronta.c.textContent).toBe("");
    pronta.fim();
  });

  it("fiação: o botão Salvar, o 'por dentro' do Enviar e a seção Grade respeitam `ficha.distribuicao.pendente`; a query mantém `retry: 1` e o pronto vem de `estadoDaDistribuicao`", () => {
    const ler = (p: string) => readFileSync(process.cwd() + "/" + p, "utf8");
    const pd = ler("src/components/planejamento/PlanejamentoDetail.tsx");
    expect(pd).toMatch(/aria-label="Salvar"[^>]*\|\| ficha\.distribuicao\.pendente\}/);
    expect(pd).toContain("ficha.distribuicao.pendente ? (ficha.distribuicao.erro");
    expect(ler("src/components/planejamento/planejamento-detail/ficha/secoes/BomSecoes.tsx")).toContain("<fieldset disabled={ficha.distribuicao.pendente}");
    const dados = ler("src/components/planejamento/planejamento-detail/ficha/useFichaDados.ts");
    expect(dados).toContain("estadoDaDistribuicao(qPlanDist)");
    expect(dados).toMatch(/queryKey: chaveDistribuicaoPlano\(modeloId\),\s*enabled: on,\s*retry: 1/);
    expect(ler("src/components/planejamento/planejamento-detail/ficha/useFichaTecnica.ts")).toContain("const distribuicaoPendente = habilitada && !a.isComprado && !dados.distribuicaoPronta;");
  });

  it("revisão final (pré-deploy): o aviso da distribuição — e o 'Tentar de novo' dele — mora FORA do `fieldset` de somente leitura do grupo A (quem só edita a Peça Teste tem o grupo A desabilitado e `pointer-events-none`, mas precisa tentar de novo)", () => {
    const ler = (p: string) => readFileSync(process.cwd() + "/" + p, "utf8");
    const pd = ler("src/components/planejamento/PlanejamentoDetail.tsx");
    const bom = ler("src/components/planejamento/planejamento-detail/ficha/secoes/BomSecoes.tsx");
    expect(bom).not.toContain("<AvisoDistribuicao d={ficha.distribuicao} />"); // dentro das seções (grupo A) o botão herdava o `disabled`
    expect(pd).toContain('import { BomSecoes, AvisoDistribuicao } from "@/components/planejamento/planejamento-detail/ficha/secoes/BomSecoes";');
    expect(pd.split("<AvisoDistribuicao d={ficha.distribuicao} />").length - 1).toBe(1);
    const i = pd.indexOf("<AvisoDistribuicao d={ficha.distribuicao} />");
    // dentro do corpo (depois do fieldset do 1º Salvar do card novo) e ANTES do grupo A (`sheet-grupo-antes-peca-teste`) — nunca dentro de um fieldset de somente leitura
    expect(i).toBeGreaterThan(pd.indexOf("<fieldset disabled={salvandoNovo}"));
    expect(i).toBeLessThan(pd.indexOf('data-testid="sheet-grupo-antes-peca-teste"'));
    expect(pd.slice(pd.indexOf("<fieldset disabled={salvandoNovo}"), i)).not.toContain("<fieldset disabled={perm.sheetSomenteLeitura}");
    expect(pd.slice(i - 400, i)).toContain("fichaVisivel &&");
  });
});

// ── §13.4: o CAD/Explosão leem os TAMANHOS ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
describe("CAD do Sheet (§13.4): aviamento e insumo sem tamanho pela SOMA DOS TAMANHOS (72), nunca pelo total digitado (74)", () => {
  const grades = [{ variante_numero: 1, grades: GRADE_74, grade_total: 74 }]; // 74 digitado, tamanhos 8/16/24/24 (Σ 72)
  const aviamentos = [{ aviamento_id: "av1", variante_aviamento_id: null, consumo: 2, loss_percent: 0, custo_previsto: 0 }];
  const etiquetas = [
    { etiqueta_id: "e1", cor_id: null, consumo: 1, loss_percent: 0, custo_previsto: 0 }, // sem tamanho: a grade toda
    { etiqueta_id: "e2", cor_id: null, consumo: 1, loss_percent: 0, custo_previsto: 0 }, // vinculado ao 38|P
  ];

  it("74 em 1-2-3-3 → aviamento × 72 (enviar e separar) e insumo sem tamanho × 72; o vinculado a um tamanho segue as peças daquele tamanho", () => {
    const p = montarCadPayload({ cad: [], grades, aviamentos, etiquetas, proporcoes: PROP, tamanhoPorEtiqueta: { e1: null, e2: "38|P" }, sobraConfirmadas: new Set([1]) });
    expect(p._aviamentos[0].quantidade_enviar).toBe(144); // 2 × 72 (era 148 = 2 × 74)
    expect(p._aviamentos[0].quantidade_separar).toBe(144);
    expect(p._etiquetas.map((e) => [e.etiqueta_id, e.quantidade_planejada, e.quantidade_enviar])).toEqual([["e1", 72, 72], ["e2", 24, 24]]);
    // a grade do CAD leva o total DIGITADO (o gravador único guarda 74 no card) e a confirmação
    expect(p._grades[0]).toMatchObject({ variante_numero: 1, grade_total: 74, confirma_sobra: true });
  });

  it("card sem sobra (total = soma): nada muda (90 = 10/20/30/30); com 2 linhas soma os tamanhos de cada uma", () => {
    const g90 = { "34|PPP": 10, "36|PP": 20, "38|P": 30, "40|M": 30, "42|G": 0, "44|GG": 0 };
    const p = montarCadPayload({ cad: [], grades: [{ variante_numero: 1, grades: g90, grade_total: 90 }, { variante_numero: 2, grades: GRADE_74, grade_total: 74 }], aviamentos, etiquetas: [etiquetas[0]], proporcoes: PROP, tamanhoPorEtiqueta: { e1: null } });
    expect(p._aviamentos[0].quantidade_enviar).toBe(324); // 2 × (90 + 72)
    expect(p._etiquetas[0].quantidade_planejada).toBe(162);
  });
});

describe("itensSobraDoCard / foto do dono / pendência pura", () => {
  it("itensSobraDoCard: chave = número da cor, nome da cor (ou 'Cor N'), SKU = REF do card (vazio = null), total digitado", () => {
    const grades = [{ variante_numero: 1, grades: GRADE_74, grade_total: 74 }, { variante_numero: 3, grades: GRADE_74, grade_total: 80 }];
    const itens = itensSobraDoCard({
      numeros: [1, 3], grades, proporcoes: PROP, tamanhos: GRADE_6, tipo: "letra", nomeDaCor: (n) => (n === 1 ? "Linho · Azul" : null),
      card: { fotoPath: "x.jpg", nome: "Vestido", ref: " VE1 " },
    });
    expect(itens.map((i) => [i.chave, i.cor, i.sku, i.total, i.fotoPath, i.nome])).toEqual([["1", "Linho · Azul", "VE1", 74, "x.jpg", "Vestido"], ["3", "Cor 3", "VE1", 80, "x.jpg", "Vestido"]]);
    expect(itensSobraDoCard({ numeros: [1], grades, proporcoes: PROP, tamanhos: GRADE_6, tipo: null, nomeDaCor: () => null, card: { fotoPath: null, nome: "", ref: "" } })[0].sku).toBeNull();
  });

  it("a foto do diálogo segue a hierarquia do dono: modelo > croqui > desenho técnico > referência", () => {
    expect(fotoPrincipal({ fotos_modelo: ["m.jpg"], croqui_url: "c.jpg", desenho_tecnico_url: "d.jpg", fotos_referencia: ["r.jpg"] })).toBe("m.jpg");
    expect(fotoPrincipal({ fotos_modelo: [], croqui_url: "c.jpg", desenho_tecnico_url: "d.jpg", fotos_referencia: ["r.jpg"] })).toBe("c.jpg");
    expect(fotoPrincipal({ fotos_modelo: [], croqui_url: "", desenho_tecnico_url: "d.jpg", fotos_referencia: ["r.jpg"] })).toBe("d.jpg");
    expect(fotoPrincipal({ fotos_modelo: [], croqui_url: "", desenho_tecnico_url: "", fotos_referencia: ["r.jpg"] })).toBe("r.jpg");
  });

  it("coresComSobraPendente (puro): só o estado 'sobra' pede confirmação — a repartida pelo sistema (âmbar) e a distribuída por loja não", () => {
    const grades = [
      { variante_numero: 1, grades: GRADE_74, grade_total: 74 }, // sobra, sem marca
      { variante_numero: 2, grades: GRADE_74_ANTIGA, grade_total: 74 }, // conta antiga: Σ = total
      { variante_numero: 3, grades: GRADE_74, grade_total: 74 }, // confirmada (a base tem a marca)
      { variante_numero: 4, grades: GRADE_74, grade_total: 74 }, // distribuída por loja
    ];
    const base = [{ variante_numero: 3, grades: GRADE_74, grade_total: 74, sobra_confirmada_em: QUANDO, sobra_confirmada_por: FULANA }];
    expect(coresComSobraPendente(grades, base, PROP, GRADE_6, "letra", { distribuidas: new Set([4]) })).toEqual([1]);
    expect(coresComSobraPendente(grades, base, PROP, GRADE_6, "letra")).toEqual([1, 4]);
    expect(estadoDaCorDaLinha({ linha: undefined, base: undefined, proporcoes: PROP, tamanhos: GRADE_6, tamanhoTipo: "letra", distribuicao: undefined, distribuicaoPronta: true })).toEqual({ tipo: "ok" });
  });
});

describe("Ruling 78 — plural calculado e as entidades da Auditoria", () => {
  it("textoSobraNaoConfirmada: '1 peça que sobra' / 'N peças que sobram' (nada de peça(s))", () => {
    expect(textoSobraNaoConfirmada("Azul", 1)).toBe("A cor Azul tem 1 peça que sobra pela proporção e precisa ser confirmada antes de salvar.");
    expect(textoSobraNaoConfirmada("Azul", 2)).toBe("A cor Azul tem 2 peças que sobram pela proporção e precisa ser confirmada antes de salvar.");
  });

  // Task 8 (tela nova da Auditoria): o filtro por TEXTO de entidade (lista `ENTIDADES`) e o filtro por ação crua (`<SelectItem value="confirmar_sobra">`) deixaram de existir —
  // a tela filtra por ÁREA (pela tabela) e por AÇÃO em 34 verbos. O que este teste protegia continua valendo: a linha 'Confirmou sobra' (entidade 'Grade' no card, 'Plan. Tecido' na vaga)
  // é ACHÁVEL filtrando e tem rótulo. Agora: a tabela de cada uma cai na área Planejamento e a ação crua entra no verbo 'editou' (o vocabulário de verbos é fechado).
  it("a linha 'Confirmou sobra' é achável pelo filtro de Área (Grade e Plan. Tecido caem em Planejamento) e a ação tem rótulo", () => {
    const ler = (p: string) => readFileSync(process.cwd() + "/" + p, "utf8");
    const mig = ler("supabase/migrations/20261231176000_e1_sobra_gravar.sql");
    expect(mig).toContain("_e1_audit_sobra(v_tenant, 'plan_tecido_variantes', 'Plan. Tecido'");
    expect(mig).toContain("_e1_audit_sobra(v_tenant, 'modelo_grades', 'Grade'");
    expect(AREAS_POR_TABELA.modelo_grades).toBe("planejamento"); // 'Grade' (card)
    const sqlArea = ler("supabase/migrations/20261231650000_auditoria_leitura.sql");
    expect(sqlArea).toContain("starts_with(_tabela, 'plan_tecido')"); // 'Plan. Tecido' (vaga sem card): `plan_tecido_variantes` → planejamento
    expect(OPCOES_AREA.map((o) => o.value)).toContain("planejamento");
    expect(sqlArea).toContain("acao fora do vocabulario (regerar_skus_loja, confirmar_sobra"); // a ação crua vira o verbo 'editou'
    expect(OPCOES_VERBO_FILTRO.map((o) => o.value)).toContain("editou");
    expect(ACAO_META.confirmar_sobra).toEqual({ label: "Confirmou sobra", tone: "info" });
  });
});

describe("fiação do Salvar (handleSave e salvarAntes passam pelo portão ANTES de capturar/gravar)", () => {
  const ler = (p: string) => readFileSync(process.cwd() + "/" + p, "utf8");
  const fonte = ler("src/components/planejamento/planejamento-detail/usePlanejamentoSave.ts");

  it("handleSave: o portão da sobra vem antes do `save.mutate`; salvarAntes: antes do `save.mutateAsync`", () => {
    const h = fonte.slice(fonte.indexOf("const handleSave = () => {"), fonte.indexOf("const salvarAntes = async"));
    expect(h.indexOf("sobraPendente()")).toBeGreaterThan(-1);
    expect(h.indexOf("portaoDaSobra(")).toBeGreaterThan(h.indexOf("sobraPendente()"));
    expect(h.indexOf("iniciar()")).toBeGreaterThan(-1);
    const a = fonte.slice(fonte.indexOf("const salvarAntes = async"));
    expect(a.indexOf("portaoDaSobra(")).toBeGreaterThan(-1);
    expect(a.indexOf("save.mutateAsync")).toBeGreaterThan(a.indexOf("portaoDaSobra("));
  });

  it("`salvarCardPlanejamento` só é chamado de dentro do mutationFn (nunca do handleSave/salvarAntes): Cancelar não tem como gravar", () => {
    // Deploy E, Task 9B-fix: são 2 chamadas (a normal e a volta do 9B-1, núcleo sem `_preco`), as DUAS dentro do mutationFn: entre o
    // `mutationFn: async` e o `const handleSave`. O que o pino protege é "nenhuma chamada fora do mutationFn", não a contagem.
    const inicioMut = fonte.indexOf("mutationFn: async");
    const fimMut = fonte.indexOf("const handleSave = () => {");
    const chamadas = [...fonte.matchAll(/await salvarCardPlanejamento\(/g)].map((m) => m.index ?? -1);
    expect(chamadas.length).toBeGreaterThanOrEqual(1);
    expect(inicioMut).toBeGreaterThan(-1);
    for (const i of chamadas) { expect(i).toBeGreaterThan(inicioMut); expect(i).toBeLessThan(fimMut); }
    const h = fonte.slice(fimMut);
    expect(h).not.toContain("salvarCardPlanejamento(");
  });

  it("o diálogo é montado pelo PlanejamentoDetail com o estado do hook; o Cancelar rejeita com o erro que o Enviar à Explosão já trata (salvarFalhou)", () => {
    const pd = ler("src/components/planejamento/PlanejamentoDetail.tsx");
    expect(pd).toMatch(/<ConfirmarSobraDialog itens=\{dialogoSobra\.itens\} onConfirmar=\{dialogoSobra\.confirmar\} onCancelar=\{dialogoSobra\.cancelar\}/);
    expect(pd).toContain("proporcoesBase: baseRef.current?.draft.proporcoes");
    expect(ler("src/components/planejamento/planejamento-detail/useEnviarExplosao.ts")).toContain("if (e?.salvarFalhou)");
  });
});
