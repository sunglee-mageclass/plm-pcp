/**
 * corvo T5 — `useCorvo.ts` (PURO, sem o hook): `montarEstadoCorvo` (o estado do card para o corvo), `chavesQuemPode` (o que se pergunta à RPC),
 * `refChegouAgora` (a transição da REF) e `avancarGatilho` (QUANDO o corvo fala: ao abrir e depois de um Salvar, nunca num re-render comum).
 * O hook em si só liga isto às prefs/RPC/janela; a ligação ao Sheet é provada por `corvo-alvos-fonte.test.ts` (leitura de fonte).
 */
import { describe, expect, it } from "vitest";
import {
  ASSENTAR_APOS_LEITURA_MS, ASSENTAR_MS, GATILHO_INICIAL, avancarGatilho, chavesQuemPode, destinoEscolhidoDe, montarEstadoCorvo, refChegouAgora,
  type EntradaEstadoCorvo, type EntradaGatilho, type EstadoGatilho,
} from "@/components/planejamento/planejamento-detail/corvo/useCorvo";
import type { PendenciaEnvio } from "@/components/planejamento/planejamento-detail/ficha/envio-explosao";
import { falaDoCorvo, fraseItem } from "@/lib/corvo/fala";
import { MOTIVO_SO_VER_AQUI, type TravasSheet } from "@/lib/corvo/permissao";
import { CONDICAO_BY_KEY } from "@/lib/kanban-condicoes";
import { TEXTO_LANCAR_CQ, TEXTO_LANCAR_DATA, TEXTO_LANCAR_MO, TEXTO_LANCAR_MO_REABRE } from "@/lib/lancar";
import { TEXTO_GATE_ORDEM } from "@/lib/status-planejamento";
import { textoGradeLacrada } from "@/lib/lacrado";
import { destinosDoCorvo } from "@/lib/corvo/destinos";
import { cfgCorvo, modeloDoCaso } from "../fixtures/corvo-destinos-casos";

import { OBRIG_VAZIA } from "@/lib/obrigatorios/gate";
const PLAN = "criacao_planejamento";
const DEV = "criacao_desenvolvimento";

const LIVRE: TravasSheet = {
  sheetSomenteLeitura: false, planBloqueado: false, devBloqueado: false, compartilhadoBloqueado: false, podeEditarDev: true,
  enviadoCad: false, reprovado: false, custoFechado: false, varejoFechado: false, travaIntegracao: new Set<string>(),
};
const travas = (o: Partial<TravasSheet> = {}): TravasSheet => ({ ...LIVRE, ...o });
const edita = (...paginas: string[]) => (p: string) => paginas.includes(p);
const tudo = () => true;
const nada = () => false;

// Board do desenho (entrada · a · b · stand_by · c · reprovado · d) com 4 condições REAIS do catálogo no lugar de x/y/z/w
const X = "categoria_definida";
const Y = "estilista_definido";
const Z = "colecao_preenchida";
const W = "data_aprovacao";
const REQS_REAIS: Record<string, string[]> = { a: [X], b: [Y], c: [Z], d: [W] };
const rotulo = (k: string) => CONDICAO_BY_KEY.get(k)!.label;

const KANBAN_BASE: EntradaEstadoCorvo["kanban"] = {
  kanbanCfg: cfgCorvo({ kanban_requisitos: REQS_REAIS }),
  cond: {},
  condProntas: true,
  modeloKanban: modeloDoCaso({ cfg: {}, status: "entrada" }),
  statusEfetivo: "entrada",
  derivacao: null,
  refNaEtapa: false,
  transicoes: {},
  statusPlanejamento: null, obrig: OBRIG_VAZIA, obrigPronto: true, obrigErro: false,
};

function entrada(o: Partial<EntradaEstadoCorvo> = {}): EntradaEstadoCorvo {
  return {
    isEdit: true, enviada: true, lancado: false, kanban: KANBAN_BASE, isComprado: false, destinoLembrado: null, pendenciasEnvio: [],
    enviarBloqueios: [], lancarBloqueios: [], mostraEnviarExplosao: false, canEdit: tudo, canView: tudo, otb: true, travas: LIVRE,
    quemPode: {}, silenciado: false, refJaGravada: false, contadorAnterior: null, ...o,
  };
}

describe("montarEstadoCorvo — a fase", () => {
  it("fora do kanban (ordem não enviada): bloco 'ordem' com o texto do gate → __sheet_plan, campo status_planejamento da seção info; destinos null", () => {
    const e = montarEstadoCorvo(entrada({ enviada: false, enviarBloqueios: [TEXTO_GATE_ORDEM] }));
    expect(e.fase).toBe("fora_kanban");
    expect(e.destinos).toBeNull();
    expect(e.itensDestino).toEqual([]);
    expect(e.acaoDestino).toBeNull();
    expect(e.ordem).toHaveLength(1);
    expect(e.ordem[0]).toMatchObject({
      label: TEXTO_GATE_ORDEM, situacao: "pode", motivo: null, quemPode: [],
      alvo: { tipo: "campo", secao: "info", alvo: "status_planejamento" },
    });
  });

  it("fora do kanban: a 'ordem' só existe fora do quadro e a Explosão não aparece mesmo com `mostraEnviarExplosao`", () => {
    const fora = montarEstadoCorvo(entrada({ enviada: false, enviarBloqueios: [TEXTO_GATE_ORDEM], mostraEnviarExplosao: true, pendenciasEnvio: [{ label: "Nome", secao: "info" }] }));
    expect(fora.explosao).toEqual([]);
    const dentro = montarEstadoCorvo(entrada({ enviarBloqueios: [TEXTO_GATE_ORDEM] }));
    expect(dentro.ordem).toEqual([]); // depois de enviar a Ordem o texto do gate não diz mais nada
  });

  it("lançado: fase 'lancado', nada de destino nem de itens", () => {
    const e = montarEstadoCorvo(entrada({
      lancado: true, enviarBloqueios: [TEXTO_GATE_ORDEM], lancarBloqueios: [TEXTO_LANCAR_DATA], mostraEnviarExplosao: true, pendenciasEnvio: [{ label: "Nome", secao: "info" }],
    }));
    expect(e.fase).toBe("lancado");
    expect(e.destinos).toBeNull();
    expect([e.ordem, e.explosao, e.lancar, e.itensDestino]).toEqual([[], [], [], []]);
    expect(falaDoCorvo(e)).toEqual({ contador: 0, balao: null, precisaEscolher: false, blocos: [], pronto: null });
  });

  it("no kanban mas as condições ainda não carregaram (`condProntas` false): sem destinos (o corvo não adivinha)", () => {
    const e = montarEstadoCorvo(entrada({ kanban: { ...KANBAN_BASE, condProntas: false } }));
    expect(e.fase).toBe("kanban");
    expect(e.destinos).toBeNull();
    expect(e.itensDestino).toEqual([]);
  });
});

describe("montarEstadoCorvo — os itens do destino (a conta é a do quadro)", () => {
  it("itens do ★ com situação pode/travado/sem_permissao conforme `canEdit` e as travas; o ★ é seguir[0]", () => {
    const e = montarEstadoCorvo(entrada({ quemPode: { [X]: ["Gleice"] } }));
    expect(e.destinos?.seguir[0].key).toBe("a");
    expect(e.destinoEscolhido).toBeNull(); // 4 em `seguir`: ainda não escolheu
    expect(e.itensDestino.map((i) => i.label)).toEqual([rotulo(X)]);
    expect(e.itensDestino[0]).toMatchObject({ situacao: "pode", motivo: null, alvo: { tipo: "campo", secao: "info", alvo: X } });
    // sem a permissão de Planejamento NEM de Desenvolvimento: sem_permissao + os nomes da RPC
    const sem = montarEstadoCorvo(entrada({ canEdit: nada, quemPode: { [X]: ["Gleice"] } }));
    expect(sem.itensDestino[0]).toMatchObject({ situacao: "sem_permissao", motivo: null, quemPode: ["Gleice"] });
  });

  it("S-1: `quemPodeRespondidas` diz de quais chaves a consulta JÁ respondeu; o item sem permissão de chave ainda não respondida não afirma 'ninguém pode'", () => {
    const CURTA = "Você não tem permissão para esse campo.";
    // a consulta ainda não respondeu nada (carregando ou deu erro): a frase curta
    const aindaNao = montarEstadoCorvo(entrada({ canEdit: nada, quemPodeRespondidas: [] }));
    expect(aindaNao.itensDestino[0]).toMatchObject({ situacao: "sem_permissao", quemPode: [], quemPodeIncerto: true });
    expect(fraseItem(aindaNao.itensDestino[0])).toBe(CURTA);
    // respondeu OUTRAS chaves (os nomes de antes ficam, mas esta é nova): ainda incerto
    expect(montarEstadoCorvo(entrada({ canEdit: nada, quemPodeRespondidas: ["__sheet_dev"] })).itensDestino[0].quemPodeIncerto).toBe(true);
    // respondeu ESTA chave com a lista vazia: vazio de verdade, as frases de sempre
    const vazio = montarEstadoCorvo(entrada({ canEdit: nada, quemPodeRespondidas: [X] }));
    expect(vazio.itensDestino[0].quemPodeIncerto).toBeUndefined();
    expect(fraseItem(vazio.itensDestino[0])).toBe("Você não tem permissão para esse campo. Peça a um administrador da loja.");
    // omitido = tudo respondido (quem monta o estado sem consulta não muda)
    expect(montarEstadoCorvo(entrada({ canEdit: nada })).itensDestino[0].quemPodeIncerto).toBeUndefined();
    // só o item SEM permissão carrega a marca
    expect(montarEstadoCorvo(entrada({ quemPodeRespondidas: [] })).itensDestino[0].quemPodeIncerto).toBeUndefined();
  });

  it("S-1: o preço de venda sem resposta ainda diz só a frase curta; respondido e vazio, a do administrador do sistema", () => {
    const k = { ...KANBAN_BASE, kanbanCfg: cfgCorvo({ kanban_requisitos: { a: ["preco_venda_preenchido"] } }) };
    const antes = montarEstadoCorvo(entrada({ kanban: k, canEdit: edita(PLAN), quemPodeRespondidas: [] }));
    expect(fraseItem(antes.itensDestino[0])).toBe("Você não tem permissão para esse campo.");
    const depois = montarEstadoCorvo(entrada({ kanban: k, canEdit: edita(PLAN), quemPodeRespondidas: ["preco_venda_preenchido"] }));
    expect(fraseItem(depois.itensDestino[0])).toBe("Você não tem permissão para esse campo. Só o administrador do sistema pode liberar esse acesso.");
  });

  it("enviadoCad trava `data_aprovacao` com o motivo da tela (a trava vem de `itemEditavelAgora`)", () => {
    const k = { ...KANBAN_BASE, statusEfetivo: "c", modeloKanban: modeloDoCaso({ cfg: {}, status: "c" }), cond: { [X]: true, [Y]: true, [Z]: true } };
    const e = montarEstadoCorvo(entrada({ kanban: k, travas: travas({ enviadoCad: true, devBloqueado: true }) }));
    const d = e.itensDestino.find((i) => i.label === rotulo(W))!;
    expect(d).toMatchObject({ situacao: "travado", motivo: "travado porque o card já foi enviado à Explosão" });
  });

  it("[RF-4] `destinoLembrado` que NÃO é mais um destino da lista é ignorado; com 1 destino só em `seguir` ele é o escolhido", () => {
    const d = montarEstadoCorvo(entrada({ destinoLembrado: "coluna_que_sumiu" }));
    expect(d.destinoEscolhido).toBeNull();
    const k = { ...KANBAN_BASE, statusEfetivo: "c", modeloKanban: modeloDoCaso({ cfg: {}, status: "c" }), cond: { [X]: true, [Y]: true, [Z]: true } };
    const unico = montarEstadoCorvo(entrada({ kanban: k, destinoLembrado: "coluna_que_sumiu" }));
    expect(unico.destinos?.seguir.map((x) => x.key)).toEqual(["d"]);
    expect(unico.destinoEscolhido).toBe("d");
  });

  it("destino lembrado válido (de `seguir` ou `manuais`) vence; os itens são os do escolhido", () => {
    const a = montarEstadoCorvo(entrada({ destinoLembrado: "b" }));
    expect(a.destinoEscolhido).toBe("b");
    expect(a.itensDestino.map((i) => i.label)).toEqual([rotulo(X), rotulo(Y)]);
    const m = montarEstadoCorvo(entrada({ destinoLembrado: "stand_by" }));
    expect(m.destinoEscolhido).toBe("stand_by");
    expect(m.acaoDestino).not.toBeNull();
  });

  it("`destinoEscolhidoDe`: sem destinos = null; 1 em seguir = ele; 2+ sem lembrado = null (pergunta)", () => {
    expect(destinoEscolhidoDe(null, "a")).toBeNull();
    const e = montarEstadoCorvo(entrada());
    expect(destinoEscolhidoDe(e.destinos, null)).toBeNull();
    expect(destinoEscolhidoDe(e.destinos, "d")).toBe("d");
    expect(destinoEscolhidoDe(e.destinos, "zzz")).toBeNull();
  });

  it("a grade do comprado vai para a seção `grade_revenda` (o do interno, `grade`)", () => {
    const reqs = { a: ["grade_preenchida"] };
    const k = { ...KANBAN_BASE, kanbanCfg: cfgCorvo({ kanban_requisitos: reqs }) };
    expect(montarEstadoCorvo(entrada({ kanban: k })).itensDestino[0].alvo).toMatchObject({ tipo: "secao", secao: "grade" });
    expect(montarEstadoCorvo(entrada({ kanban: k, isComprado: true })).itensDestino[0].alvo).toMatchObject({ tipo: "secao", secao: "grade_revenda" });
  });
});

describe("montarEstadoCorvo — Enviar à Explosão (as pendências do Sheet)", () => {
  const pend: PendenciaEnvio[] = [
    { label: "REF", secao: "codigos" },
    { label: "Nome", secao: "info" },
    { label: "ao menos 1 tecido com variante", secao: "tecidos" },
    { label: "grade preenchida", secao: "grade" },
    { label: "Data Desenho Técnico", secao: "desenvolvimento" },
    { label: "Módulo desligado, fale com o administrador" }, // sem seção: texto puro
  ];
  const base = { mostraEnviarExplosao: true, pendenciasEnvio: pend };

  it("cada pendência vira um item com a SEÇÃO dela (a REF, com o próprio campo; sem seção = texto); as chaves do React são únicas", () => {
    const e = montarEstadoCorvo(entrada(base));
    expect(e.explosao.map((i) => i.label)).toEqual(pend.map((p) => p.label));
    expect(e.explosao.map((i) => i.alvo)).toEqual([
      { tipo: "campo", secao: "codigos", alvo: "ref" }, // a REF tem o próprio campo marcado

      { tipo: "secao", secao: "info", alvo: "" },
      { tipo: "secao", secao: "tecidos", alvo: "" },
      { tipo: "secao", secao: "grade", alvo: "" },
      { tipo: "secao", secao: "desenvolvimento", alvo: "" },
      { tipo: "texto" },
    ]);
    const keys = e.explosao.map((i) => i.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("a REF usa a permissão do Desenvolvimento (`__sheet_dev`) e a trava própria `ref` (Reprovado trava só ela)", () => {
    const e = montarEstadoCorvo(entrada({ ...base, canEdit: edita(PLAN), quemPode: { __sheet_dev: ["Gleice"] } }));
    const ref = e.explosao[0];
    expect(ref).toMatchObject({ situacao: "sem_permissao", quemPode: ["Gleice"] });
    expect(fraseItem(ref)).toBe("Você não tem permissão para esse campo, mas Gleice tem, pede para a Gleice!");
    // Nome/Estilista/Categoria = compartilhado (Planejamento OU Desenvolvimento): quem edita o Planejamento pode
    expect(e.explosao[1]).toMatchObject({ situacao: "pode" });
    // Reprovado trava a REF (e só ela)
    const rep = montarEstadoCorvo(entrada({ ...base, travas: travas({ reprovado: true }) }));
    expect(rep.explosao[0]).toMatchObject({ situacao: "travado", motivo: "travado porque o card está Reprovado" });
    expect(rep.explosao.slice(1).every((i) => i.situacao === "pode")).toBe(true);
  });

  it("o custo fechado trava tecido e grade (chave do catálogo na trava); o lacre trava SÓ a grade, com o texto da tela", () => {
    const fechado = montarEstadoCorvo(entrada({ ...base, travas: travas({ custoFechado: true }) }));
    expect(fechado.explosao.map((i) => i.situacao)).toEqual(["pode", "pode", "travado", "travado", "pode", "pode"]);
    const lacre = textoGradeLacrada({ porNome: "Ana" });
    const l = montarEstadoCorvo(entrada({ ...base, travas: travas({ motivoGradeLacrada: lacre }) }));
    expect(l.explosao.map((i) => i.situacao)).toEqual(["pode", "pode", "pode", "travado", "pode", "pode"]);
    expect(l.explosao[3].motivo).toBe(lacre);
  });

  it("a grade do comprado-REVENDA é compartilhada: quem só edita o Planejamento pode; no importado, só o Desenvolvimento", () => {
    const revenda = { ...KANBAN_BASE, modeloKanban: modeloDoCaso({ cfg: {}, status: "entrada", origem: "revenda" }) };
    const importado = { ...KANBAN_BASE, modeloKanban: modeloDoCaso({ cfg: {}, status: "entrada", origem: "importado" }) };
    const so = [{ label: "grade preenchida", secao: "grade_revenda" as const }];
    const r = montarEstadoCorvo(entrada({ kanban: revenda, isComprado: true, canEdit: edita(PLAN), mostraEnviarExplosao: true, pendenciasEnvio: so }));
    expect(r.explosao[0].situacao).toBe("pode");
    const im = montarEstadoCorvo(entrada({ kanban: importado, isComprado: true, canEdit: edita(PLAN), mostraEnviarExplosao: true, pendenciasEnvio: so }));
    expect(im.explosao[0].situacao).toBe("sem_permissao");
  });

  it("requisito que a loja somou (só o rótulo, sem seção) usa a chave do catálogo na permissão; sem `mostraEnviarExplosao` não há bloco", () => {
    const e = montarEstadoCorvo(entrada({ mostraEnviarExplosao: true, pendenciasEnvio: [{ label: rotulo("cq_liberado") }], canEdit: nada, quemPode: { cq_liberado: ["Paulo"] } }));
    expect(e.explosao[0]).toMatchObject({ label: rotulo("cq_liberado"), situacao: "sem_permissao", quemPode: ["Paulo"], alvo: { tipo: "texto" } });
    expect(montarEstadoCorvo(entrada({ mostraEnviarExplosao: false, pendenciasEnvio: pend })).explosao).toEqual([]);
  });
});

describe("montarEstadoCorvo — Lançar", () => {
  it("TEXTO_LANCAR_CQ → cq_liberado (outra tela: Expedição); _MO e _MO_REABRE → servico_aprovado (botão de Preço); _DATA → data_lancamento_real_preenchida (campo)", () => {
    const e = montarEstadoCorvo(entrada({ lancarBloqueios: [TEXTO_LANCAR_CQ, TEXTO_LANCAR_MO, TEXTO_LANCAR_MO_REABRE, TEXTO_LANCAR_DATA] }));
    expect(e.lancar.map((i) => i.label)).toEqual([TEXTO_LANCAR_CQ, TEXTO_LANCAR_MO, TEXTO_LANCAR_MO_REABRE, TEXTO_LANCAR_DATA]);
    expect(e.lancar[0].alvo).toMatchObject({ tipo: "outra_tela", tela: "Expedição" });
    expect(e.lancar[1].alvo).toMatchObject({ tipo: "botao", secao: "preco", alvo: "servico_aprovado" });
    expect(e.lancar[2].alvo).toMatchObject({ tipo: "botao", secao: "preco", alvo: "servico_aprovado" });
    expect(e.lancar[3].alvo).toMatchObject({ tipo: "campo", secao: "lancamento", alvo: "data_lancamento_real_preenchida" });
    const keys = e.lancar.map((i) => i.key);
    expect(new Set(keys).size).toBe(keys.length); // MO e MO_REABRE têm a mesma chave de catálogo, não a mesma chave do React
  });

  it("texto que o corvo não conhece cai no botão Lançar (nunca quebra)", () => {
    const e = montarEstadoCorvo(entrada({ lancarBloqueios: ["Algo novo que o Sheet passou a exigir"] }));
    expect(e.lancar[0].alvo).toMatchObject({ tipo: "botao", secao: "lancamento", alvo: "lancado" });
  });
});

describe("montarEstadoCorvo — a frase certa para cada situação (contrato h e o caso sem motivo)", () => {
  it("editavel:false + motivo:null com permissão OK (Sheet só-leitura para quem tem a chave): 'travado' com a frase própria, nunca 'sem permissão'", () => {
    // aprovar M.O.: a chave `producao_servico_aprovacao` + ver o Planejamento; o Sheet está só-leitura para esta pessoa
    const e = montarEstadoCorvo(entrada({
      lancarBloqueios: [TEXTO_LANCAR_MO], canEdit: edita("producao_servico_aprovacao"), canView: edita(PLAN), travas: travas({ sheetSomenteLeitura: true }),
    }));
    expect(e.lancar[0]).toMatchObject({ situacao: "travado", motivo: MOTIVO_SO_VER_AQUI });
    expect(fraseItem(e.lancar[0])).toBe("nesta tela você só consegue ver este item");
  });

  it("preço de venda sem ninguém com a permissão: NÃO manda pedir ao administrador da loja (ele não passa nesta chave)", () => {
    const k = { ...KANBAN_BASE, kanbanCfg: cfgCorvo({ kanban_requisitos: { a: ["preco_venda_preenchido"] } }) };
    const e = montarEstadoCorvo(entrada({ kanban: k, canEdit: edita(PLAN) })); // tem o Planejamento, não tem a chave de preço
    expect(e.itensDestino[0]).toMatchObject({ situacao: "sem_permissao", semAdminDaLoja: true, quemPode: [] });
    expect(fraseItem(e.itensDestino[0])).toBe("Você não tem permissão para esse campo. Só o administrador do sistema pode liberar esse acesso.");
    // uma chave comum segue com a frase de sempre
    const comum = montarEstadoCorvo(entrada({ canEdit: nada }));
    expect(comum.itensDestino[0].semAdminDaLoja).toBe(false);
    expect(fraseItem(comum.itensDestino[0])).toBe("Você não tem permissão para esse campo. Peça a um administrador da loja.");
  });

  it("a Coleção sem OTB é texto livre do Planejamento: quem só edita o Desenvolvimento não pode", () => {
    const k = { ...KANBAN_BASE, kanbanCfg: cfgCorvo({ kanban_requisitos: { a: ["colecao_preenchida"] } }) };
    expect(montarEstadoCorvo(entrada({ kanban: k, canEdit: edita(DEV), otb: false })).itensDestino[0].situacao).toBe("sem_permissao");
    expect(montarEstadoCorvo(entrada({ kanban: k, canEdit: edita(DEV), otb: true })).itensDestino[0].situacao).toBe("pode");
  });
});

describe("montarEstadoCorvo — seção que não existe neste card e lacrado", () => {
  it("alvo numa seção ESCONDIDA vira texto (nada para voar); seção visível segue; outra_tela e texto não mudam", () => {
    const k = { ...KANBAN_BASE, kanbanCfg: cfgCorvo({ kanban_requisitos: { a: ["peca_teste_aprovada", "cq_liberado", X] } }) };
    const escondePecaTeste = (s: string) => s !== "peca_teste";
    const e = montarEstadoCorvo(entrada({ kanban: k, secaoVisivel: escondeStr(escondePecaTeste) }));
    const por = (k2: string) => e.itensDestino.find((i) => i.label === rotulo(k2))!;
    expect(por("peca_teste_aprovada").alvo).toEqual({ tipo: "texto" });
    expect(por("cq_liberado").alvo).toMatchObject({ tipo: "outra_tela" });
    expect(por(X).alvo).toMatchObject({ tipo: "campo", secao: "info" });
    // sem o filtro (omitido), tudo visível: a seção da Peça Teste segue como alvo
    expect(montarEstadoCorvo(entrada({ kanban: k })).itensDestino.find((i) => i.label === rotulo("peca_teste_aprovada"))!.alvo).toMatchObject({ tipo: "secao", secao: "peca_teste" });
    // vale também para a pendência da Explosão (a seção `grade_revenda` some com o módulo da família desligado)
    const ex = montarEstadoCorvo(entrada({ mostraEnviarExplosao: true, pendenciasEnvio: [{ label: "grade preenchida", secao: "grade_revenda" }], secaoVisivel: () => false }));
    expect(ex.explosao[0].alvo).toEqual({ tipo: "texto" });
  });

  it("card lacrado: a grade fica TRAVADA com o texto da tela (os 2 itens de grade), o resto não", () => {
    const lacre = textoGradeLacrada({ porNome: "Ana" });
    const k = { ...KANBAN_BASE, kanbanCfg: cfgCorvo({ kanban_requisitos: { a: ["grade_preenchida", "grade_todas_variantes", X] } }) };
    const e = montarEstadoCorvo(entrada({ kanban: k, travas: travas({ motivoGradeLacrada: lacre }) }));
    const m = new Map(e.itensDestino.map((i) => [i.label, i]));
    for (const g of ["grade_preenchida", "grade_todas_variantes"]) expect(m.get(rotulo(g)), g).toMatchObject({ situacao: "travado", motivo: lacre });
    expect(m.get(rotulo(X))!.situacao).toBe("pode");
  });

  it("card lacrado fora do quadro: a pendência da Ordem aponta para a célula do Lacrado (o Status é uma caixa de leitura, sem controle)", () => {
    const e = montarEstadoCorvo(entrada({ enviada: false, enviarBloqueios: ["texto do gate do lacrado"], lacrado: true }));
    expect(e.ordem[0].alvo).toEqual({ tipo: "campo", secao: "info", alvo: "lacrado" });
    const naoLacrado = montarEstadoCorvo(entrada({ enviada: false, enviarBloqueios: [TEXTO_GATE_ORDEM] }));
    expect(naoLacrado.ordem[0].alvo).toEqual({ tipo: "campo", secao: "info", alvo: "status_planejamento" });
  });
});

/** (a prova usa o nome da seção como texto, o tipo vem de `SecaoSheetKey`) */
function escondeStr(f: (s: string) => boolean) { return (s: import("@/components/planejamento/planejamento-detail/ficha/selos-secoes").SecaoSheetKey) => f(s); }

describe("chavesQuemPode — só os itens SEM permissão vão para a RPC", () => {
  it("nenhum item sem permissão: lista vazia (a RPC nem é chamada)", () => {
    expect(chavesQuemPode(entrada({ enviada: false, enviarBloqueios: [TEXTO_GATE_ORDEM], lancarBloqueios: [TEXTO_LANCAR_DATA] }))).toEqual([]);
  });

  it("a pendência pergunta pela PSEUDO-chave (a RPC só responde catálogo ainda pendente no servidor e as `__sheet_*`); sem repetir", () => {
    const pend: PendenciaEnvio[] = [{ label: "REF", secao: "codigos" }, { label: "ao menos 1 tecido com variante", secao: "tecidos" }, { label: "grade preenchida", secao: "grade" }, { label: "Data Desenho Técnico", secao: "desenvolvimento" }];
    expect(chavesQuemPode(entrada({ mostraEnviarExplosao: true, pendenciasEnvio: pend, canEdit: edita(PLAN) }))).toEqual(["__sheet_dev"]);
    // a grade da revenda é compartilhada: a RPC é perguntada pela pseudo-chave compartilhada
    const revenda = { ...KANBAN_BASE, modeloKanban: modeloDoCaso({ cfg: {}, status: "entrada", origem: "revenda" }) };
    expect(chavesQuemPode(entrada({ kanban: revenda, isComprado: true, mostraEnviarExplosao: true, pendenciasEnvio: [{ label: "grade preenchida", secao: "grade_revenda" }], canEdit: nada }))).toEqual(["__sheet_compartilhado"]);
  });

  it("item do destino e do Lançar perguntam pela PRÓPRIA chave do catálogo; a Ordem, por `__sheet_plan`", () => {
    const fora = chavesQuemPode(entrada({ enviada: false, enviarBloqueios: [TEXTO_GATE_ORDEM], lancarBloqueios: [TEXTO_LANCAR_CQ], canEdit: nada }));
    expect(fora).toEqual(["__sheet_plan", "cq_liberado"]);
    expect(chavesQuemPode(entrada({ canEdit: nada }))).toEqual([X]); // o ★ = a{categoria_definida}
  });
});

describe("refChegouAgora — a REF é TRANSIÇÃO, não estado", () => {
  it("só false → true com a REF ainda não gravada", () => {
    expect(refChegouAgora(false, true, false)).toBe(true);
    expect(refChegouAgora(null, true, false)).toBe(false); // abrir um card que JÁ está na etapa da REF não avisa
    expect(refChegouAgora(true, true, false)).toBe(false);
    expect(refChegouAgora(false, false, false)).toBe(false);
    expect(refChegouAgora(true, false, false)).toBe(false);
    expect(refChegouAgora(false, true, true)).toBe(false); // REF já escrita: nada a avisar
  });

  it("o estado leva `refNaHora` só na transição e com a REF vazia; a fala vira 'Agora é hora de escrever a REF.' quando mais nada falta", () => {
    const k = { ...KANBAN_BASE, statusEfetivo: "d", modeloKanban: modeloDoCaso({ cfg: {}, status: "d" }), refNaEtapa: true };
    const sem = montarEstadoCorvo(entrada({ kanban: k, refNaHora: false }));
    expect(sem.refNaHora).toBe(false);
    const com = montarEstadoCorvo(entrada({ kanban: k, refNaHora: true }));
    expect(com.refNaHora).toBe(true);
    expect(falaDoCorvo({ ...com, contadorAnterior: 0 }).balao).toBe("Agora é hora de escrever a REF.");
    expect(montarEstadoCorvo(entrada({ kanban: k, refNaHora: true, refJaGravada: true })).refNaHora).toBe(false);
  });
});

describe("avancarGatilho — QUANDO o corvo fala (ao abrir e depois de um Salvar; nunca num re-render comum)", () => {
  const e = (o: Partial<EntradaGatilho> = {}): EntradaGatilho => ({ modeloId: "m1", pronto: true, salvouEm: 0, buscando: false, assentou: false, ...o });
  const passo = (s: EstadoGatilho, o: Partial<EntradaGatilho> = {}) => avancarGatilho(s, e(o));

  it("fala 1× quando o card fica pronto; os re-renders seguintes não falam", () => {
    const a = passo(GATILHO_INICIAL);
    expect(a.falar).toBe(true);
    const b = passo(a.prox);
    expect(b.falar).toBe(false);
    expect(passo(b.prox).falar).toBe(false);
  });

  it("não fala enquanto não está pronto (antes do seed, ficha ou condições) — e fala quando fica", () => {
    const a = passo(GATILHO_INICIAL, { pronto: false });
    expect(a.falar).toBe(false);
    expect(passo(a.prox, { pronto: false }).falar).toBe(false);
    expect(passo(a.prox, { pronto: true }).falar).toBe(true);
  });

  it("ao abrir, espera a releitura das condições terminar (não fala em cima do dado velho do cache)", () => {
    const a = passo(GATILHO_INICIAL, { buscando: true });
    expect(a.falar).toBe(false);
    expect(passo(a.prox, { buscando: false }).falar).toBe(true);
  });

  it("depois de um Salvar: espera a releitura (`buscando`) e fala quando ela termina", () => {
    const aberto = passo(GATILHO_INICIAL).prox;
    const salvou = passo(aberto, { salvouEm: 1, buscando: true }); // o Salvar invalidou `plan-kanban-cond` ANTES de subir o contador
    expect(salvou.falar).toBe(false);
    expect(salvou.esperarMs).toBeNull();
    const meio = passo(salvou.prox, { salvouEm: 1, buscando: true });
    expect(meio.falar).toBe(false);
    const fim = passo(meio.prox, { salvouEm: 1, buscando: false });
    expect(fim.falar).toBe(false); // a leitura acabou, mas outra pode vir logo atrás: assenta antes de falar
    expect(fim.esperarMs).toBe(ASSENTAR_APOS_LEITURA_MS);
    const assentou = passo(fim.prox, { salvouEm: 1, assentou: true });
    expect(assentou.falar).toBe(true);
    expect(passo(assentou.prox, { salvouEm: 1 }).falar).toBe(false); // e só uma vez
  });

  it("depois de um Salvar também espera o card e a ficha serem relidos (`relendo`), não só as condições", () => {
    const aberto = passo(GATILHO_INICIAL).prox;
    const salvou = passo(aberto, { salvouEm: 1, relendo: true });
    expect(salvou.falar).toBe(false);
    expect(salvou.esperarMs).toBeNull();
    const condicoes = passo(salvou.prox, { salvouEm: 1, relendo: true, buscando: true });
    expect(condicoes.falar).toBe(false);
    const solto = passo(condicoes.prox, { salvouEm: 1, relendo: false, buscando: false });
    expect(solto.falar).toBe(false);
    expect(solto.esperarMs).toBe(ASSENTAR_APOS_LEITURA_MS);
    // uma leitura nova no meio da espera: não fala e não marca relógio (o hook troca o relógio quando a entrada muda)
    const denovo = passo(solto.prox, { salvouEm: 1, relendo: true });
    expect(denovo.falar).toBe(false);
    expect(denovo.esperarMs).toBeNull();
    const fim = passo(denovo.prox, { salvouEm: 1, relendo: false });
    expect(fim.esperarMs).toBe(ASSENTAR_APOS_LEITURA_MS);
    expect(passo(fim.prox, { salvouEm: 1, assentou: true }).falar).toBe(true);
  });

  it("ao ABRIR o card só as condições seguram a fala (`relendo` não): a leitura do card/ficha não atrasa a abertura", () => {
    expect(passo(GATILHO_INICIAL, { relendo: true }).falar).toBe(true);
  });

  it("Salvar sem ver a releitura (ela terminou antes do render): agenda ASSENTAR_MS e fala quando o relógio dispara", () => {
    const aberto = passo(GATILHO_INICIAL).prox;
    const salvou = passo(aberto, { salvouEm: 1, buscando: false });
    expect(salvou.falar).toBe(false);
    expect(salvou.esperarMs).toBe(ASSENTAR_MS);
    expect(passo(salvou.prox, { salvouEm: 1 }).falar).toBe(false); // re-render no meio: continua esperando
    const dispara = passo(salvou.prox, { salvouEm: 1, assentou: true });
    expect(dispara.falar).toBe(true);
    expect(dispara.esperarMs).toBeNull();
  });

  it("dois Salvares seguidos falam UMA vez só depois do último (o mesmo contador)", () => {
    const aberto = passo(GATILHO_INICIAL).prox;
    const s1 = passo(aberto, { salvouEm: 1, buscando: true });
    const s2 = passo(s1.prox, { salvouEm: 2, buscando: true });
    expect(s2.falar).toBe(false);
    const fim = passo(s2.prox, { salvouEm: 2, buscando: false });
    expect(fim.falar).toBe(false);
    expect(fim.esperarMs).toBe(ASSENTAR_APOS_LEITURA_MS);
    const assentou = passo(fim.prox, { salvouEm: 2, assentou: true });
    expect(assentou.falar).toBe(true);
    expect(passo(assentou.prox, { salvouEm: 2 }).falar).toBe(false);
  });

  it("Salvar antes de o card ficar pronto: uma fala só, quando ficar pronto", () => {
    const a = passo(GATILHO_INICIAL, { pronto: false });
    const salvou = passo(a.prox, { pronto: false, salvouEm: 1 });
    expect(salvou.falar).toBe(false);
    const pronto = passo(salvou.prox, { pronto: true, salvouEm: 1, buscando: false });
    expect(pronto.falar).toBe(true);
    expect(passo(pronto.prox, { salvouEm: 1 }).falar).toBe(false);
  });

  it("outro card (`modeloId` mudou): recomeça — fala de novo ao ficar pronto, sem tomar o contador antigo por um Salvar", () => {
    const a = passo(GATILHO_INICIAL, { salvouEm: 5 });
    expect(a.falar).toBe(true);
    const outro = passo(a.prox, { modeloId: "m2", salvouEm: 5 });
    expect(outro.falar).toBe(true);
    expect(passo(outro.prox, { modeloId: "m2", salvouEm: 5 }).falar).toBe(false);
  });

  it("o `salvouEm` inicial (diferente de zero) não conta como um Salvar", () => {
    const a = passo(GATILHO_INICIAL, { salvouEm: 3 });
    expect(a.prox.pendente).toBe(false);
    expect(passo(a.prox, { salvouEm: 3 }).falar).toBe(false);
  });
});

// Parte B: os destinos do corvo seguem o "pode ir para" (`kanban_transicoes`) da Config da Loja, que o `useFichaKanban` agora entrega em `transicoes`.
describe("montarEstadoCorvo — destinos e o 'pode ir para' da Config da Loja (Parte B)", () => {
  const noA = (transicoes: Record<string, string[]>) => ({
    ...KANBAN_BASE, statusEfetivo: "a", modeloKanban: modeloDoCaso({ cfg: {}, status: "a" }), transicoes,
  });
  const chaves = (e: ReturnType<typeof montarEstadoCorvo>) => [...(e.destinos?.seguir ?? []), ...(e.destinos?.manuais ?? [])].map((d) => d.key);

  it("`transicoes: {}` dá o MESMO resultado de quando a lista não existe (regra padrão do quadro)", () => {
    const comVazio = montarEstadoCorvo(entrada({ kanban: noA({}) }));
    const base = noA({});
    const { transicoes: _fora, ...semAChave } = base;
    const direto = destinosDoCorvo({ modelo: semAChave.modeloKanban, cfg: semAChave.kanbanCfg, cond: semAChave.cond, statusEfetivo: "a" });
    expect(comVazio.destinos).toEqual(direto);
    expect(chaves(comVazio).length).toBeGreaterThan(1); // a regra padrão oferece mais de uma coluna (senão o teste não prova nada)
  });

  it("`{a:[c]}` com o card em `a`: `seguir` é só `c` (o único) e `manuais` fica vazio", () => {
    const e = montarEstadoCorvo(entrada({ kanban: noA({ a: ["c"] }) }));
    expect(e.destinos?.seguir.map((d) => d.key)).toEqual(["c"]);
    expect(e.destinos?.manuais).toEqual([]);
    expect(e.destinoEscolhido).toBe("c"); // 1 só em `seguir`: o corvo não pergunta
  });

  it("[RF-2] `destinoLembrado: b` com `{a:[c]}`: `b` saiu da lista da loja, então NÃO é o escolhido", () => {
    const e = montarEstadoCorvo(entrada({ kanban: noA({ a: ["c"] }), destinoLembrado: "b" }));
    expect(chaves(e)).not.toContain("b");
    expect(e.destinoEscolhido).not.toBe("b");
    expect(e.destinoEscolhido).toBe("c");
    expect(destinoEscolhidoDe(e.destinos, "b")).toBe("c");
  });

  it("lista válida, mas sem destino que sobre (só a entrada): `seguir` vazio, sem 'pronto' e sem balão 'Pronto!'", () => {
    const e = montarEstadoCorvo(entrada({ kanban: noA({ a: ["entrada"] }) }));
    expect(e.destinos?.seguir).toEqual([]);
    expect(e.destinos?.manuais).toEqual([]);
    expect(e.destinoEscolhido).toBeNull();
    const f = falaDoCorvo(e);
    expect(f.pronto).toBeNull();
    expect(f.balao ?? "").not.toMatch(/Pronto!/);
    expect(f.precisaEscolher).toBe(false);
  });
});
