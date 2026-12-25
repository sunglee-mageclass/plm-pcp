/**
 * corvo T5 — ajustes da revisão (`task-5-review.md`): partes PURAS (sem o hook). Um bloco por achado:
 *   I-1  "Reabra o lacrado" usa a permissão do botão (`fechar_lacrado`), sem passe livre do administrador da loja e sem perguntar à RPC;
 *   I-3  quem não vê o Desenvolvimento também recebe o corvo, mas nada é deduzido de lista vazia (Explosão) nem vira "você pode preencher" (ficha);
 *   M3   carregando / com erro / sem acesso: o corvo não diz "nada falta" nem "Pronto!" (`conferencia`);
 *   M6   a pendência "grade indisponível" não é "você pode preencher";
 *   M9   o texto da tela não usa a palavra "Sheet".
 * Os efeitos do hook (balão, foco, Salvar, RPC) ficam em `corvo-use-corvo-efeitos.test.ts`.
 */
import { describe, expect, it } from "vitest";
import {
  chavesQuemPode, conferenciaDoCorvo, corvoAtivoDe, fonteExplosaoDe, montarEstadoCorvo, type EntradaEstadoCorvo,
} from "@/components/planejamento/planejamento-detail/corvo/useCorvo";
import {
  TEXTO_CONFERINDO, TEXTO_NAO_CONSEGUI_CONFERIR, TEXTO_SEM_ACESSO_EXPLOSAO, TEXTO_SEM_PERMISSAO_LACRADO, falaDoCorvo, fraseItem,
} from "@/lib/corvo/fala";
import { alvoDaCondicao } from "@/lib/corvo/alvos";
import {
  MOTIVO_NADA_A_PREENCHER, MOTIVO_SO_VER_AQUI, PAGINAS_SEM_BYPASS_ADMIN, PAGINA_DA_CONDICAO, SECOES_DA_FICHA, type TravasSheet,
} from "@/lib/corvo/permissao";
import { MOTIVO_LACRADO_SO_LE, ROTULO_PERMISSAO_LACRADO } from "@/lib/lacrado";
import { CONDICAO_BY_KEY } from "@/lib/kanban-condicoes";
import { TEXTO_LANCAR_DATA } from "@/lib/lancar";
import { cfgCorvo, modeloDoCaso } from "../fixtures/corvo-destinos-casos";

import { OBRIG_VAZIA } from "@/lib/obrigatorios/gate";
const PLAN = "criacao_planejamento";
const DEV = "criacao_desenvolvimento";
const FECHAR_LACRADO = "criacao_planejamento:fechar_lacrado";
const LIVRE: TravasSheet = {
  sheetSomenteLeitura: false, planBloqueado: false, devBloqueado: false, compartilhadoBloqueado: false, podeEditarDev: true,
  enviadoCad: false, reprovado: false, custoFechado: false, varejoFechado: false, travaIntegracao: new Set<string>(),
};
const edita = (...paginas: string[]) => (p: string) => paginas.includes(p);
const tudo = () => true;
const nada = () => false;
/** O `canEdit` do `useAuth` para um ADMIN DA LOJA: passa em toda página, MENOS nas sem bypass (o `fechar_lacrado` está entre elas). */
const adminDaLoja = (p: string) => !(PAGINAS_SEM_BYPASS_ADMIN as readonly string[]).includes(p) && !p.startsWith("integracao:");

const KANBAN_BASE: EntradaEstadoCorvo["kanban"] = {
  kanbanCfg: cfgCorvo({ kanban_requisitos: { a: ["categoria_definida"], b: ["estilista_definido"], c: ["colecao_preenchida"], d: ["data_aprovacao"] } }),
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
/** Card na coluna `c` sem requisito nenhum: sobra 1 destino só (`d`), então o corvo não pergunta e o "Pronto!" é possível. */
const KANBAN_EM_C: EntradaEstadoCorvo["kanban"] = {
  ...KANBAN_BASE, kanbanCfg: cfgCorvo({ kanban_requisitos: {} }), statusEfetivo: "c", modeloKanban: modeloDoCaso({ cfg: {}, status: "c" }),
};
const comReqs = (reqs: string[]): EntradaEstadoCorvo["kanban"] => ({ ...KANBAN_BASE, kanbanCfg: cfgCorvo({ kanban_requisitos: { a: reqs } }) });
const rotulo = (k: string) => CONDICAO_BY_KEY.get(k)!.label;

// ═════════════════════════════════════════════ I-1 ═════════════════════════════════════════════
describe("I-1 — 'Reabra o lacrado' usa a permissão do botão Reabrir (fechar/reabrir lacrado), não a do Planejamento", () => {
  const GATE = "Reabra o lacrado e defina o Status do Planejamento.";
  const lacrado = (o: Partial<EntradaEstadoCorvo> = {}) => entrada({ enviada: false, enviarBloqueios: [GATE], lacrado: true, ...o });

  it("quem edita o Planejamento mas NÃO tem a chave do lacrado: 'sem permissão', sem nomes e sem perguntar à RPC", () => {
    const e = montarEstadoCorvo(lacrado({ canEdit: edita(PLAN), quemPode: { __sheet_plan: ["Ana"] } }));
    expect(e.ordem).toHaveLength(1);
    expect(e.ordem[0]).toMatchObject({ label: GATE, situacao: "sem_permissao", quemPode: [], alvo: { tipo: "campo", secao: "info", alvo: "lacrado" } });
    expect(chavesQuemPode(lacrado({ canEdit: edita(PLAN) }))).toEqual([]); // a 380000 não conhece essa permissão: nada de citar quem edita o Planejamento
  });

  it("o texto diz que a pessoa não pode e a quem pedir (administrador do sistema ou quem tem a permissão), e bate com o rótulo do catálogo", () => {
    const e = montarEstadoCorvo(lacrado({ canEdit: edita(PLAN) }));
    expect(fraseItem(e.ordem[0])).toBe(TEXTO_SEM_PERMISSAO_LACRADO);
    expect(TEXTO_SEM_PERMISSAO_LACRADO).toBe(`Você não tem permissão para reabrir o Lacrado. Peça ao administrador do sistema ou a quem tem a permissão “${ROTULO_PERMISSAO_LACRADO}”.`);
    expect(TEXTO_SEM_PERMISSAO_LACRADO).not.toMatch(/administrador da loja|—|–/);
  });

  it("o ADMIN DA LOJA não passa (a chave é uma das sem bypass): também 'sem permissão'", () => {
    const e = montarEstadoCorvo(lacrado({ canEdit: adminDaLoja }));
    expect(e.ordem[0].situacao).toBe("sem_permissao");
    // fora do lacrado o mesmo admin pode o item da Ordem (a permissão do Planejamento passa pelo bypass)
    const normal = montarEstadoCorvo(entrada({ enviada: false, enviarBloqueios: ["Defina o Status"], canEdit: adminDaLoja }));
    expect(normal.ordem[0].situacao).toBe("pode");
  });

  it("com a chave e podendo editar o Planejamento: 'você pode' (o voo leva à célula do Lacrado)", () => {
    const e = montarEstadoCorvo(lacrado({ canEdit: edita(PLAN, FECHAR_LACRADO) }));
    expect(e.ordem[0]).toMatchObject({ situacao: "pode", alvo: { tipo: "campo", secao: "info", alvo: "lacrado" } });
  });

  it("com a chave mas SÓ lendo o Planejamento (o botão fica desabilitado): 'travado' com o motivo do botão, nunca 'você pode preencher'", () => {
    const e = montarEstadoCorvo(lacrado({ canEdit: edita(FECHAR_LACRADO) }));
    expect(e.ordem[0]).toMatchObject({ situacao: "travado", motivo: MOTIVO_LACRADO_SO_LE });
  });

  it("sem lacrado nada muda: a pendência da Ordem segue pela permissão do Planejamento e pela RPC (`__sheet_plan`)", () => {
    const normal = entrada({ enviada: false, enviarBloqueios: ["Defina o Status"], canEdit: nada });
    expect(chavesQuemPode(normal)).toEqual(["__sheet_plan"]);
    expect(montarEstadoCorvo({ ...normal, quemPode: { __sheet_plan: ["Ana"] } }).ordem[0]).toMatchObject({ situacao: "sem_permissao", quemPode: ["Ana"] });
  });

  it("a regra é a do botão: `podeFecharLacrado`, sem a chave copiada no hook (anti-deriva)", async () => {
    const fs = await import("node:fs");
    const fonte = fs.readFileSync(new URL("../../src/components/planejamento/planejamento-detail/corvo/useCorvo.ts", import.meta.url), "utf8");
    const codigo = fonte.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(codigo).toMatch(/podeFecharLacrado\(/);
    expect(codigo).not.toMatch(/fechar_lacrado/);
  });
});

// ═════════════════════════════════════════════ I-3 ═════════════════════════════════════════════
describe("I-3 — `corvoAtivoDe`: quem não vê o Desenvolvimento também recebe o corvo", () => {
  const base = { isEdit: true, modeloId: "m1", semeado: true, fichaVisivel: true, fichaCarregada: true, fichaFalhou: false };
  it("quem VÊ a ficha: espera a ficha carregar (ou falhar, aí o corvo fica e diz que não conseguiu conferir)", () => {
    expect(corvoAtivoDe(base)).toBe(true);
    expect(corvoAtivoDe({ ...base, fichaCarregada: false })).toBe(false);
    expect(corvoAtivoDe({ ...base, fichaCarregada: false, fichaFalhou: true })).toBe(true);
  });
  it("quem NÃO vê a ficha: não espera por ela (ela nunca carrega para essa pessoa)", () => {
    expect(corvoAtivoDe({ ...base, fichaVisivel: false, fichaCarregada: false })).toBe(true);
  });
  it("card novo, sem id ou ainda não semeado: nunca", () => {
    expect(corvoAtivoDe({ ...base, isEdit: false })).toBe(false);
    expect(corvoAtivoDe({ ...base, modeloId: null })).toBe(false);
    expect(corvoAtivoDe({ ...base, semeado: false })).toBe(false);
    expect(corvoAtivoDe({ ...base, semeado: false, fichaVisivel: false })).toBe(false);
  });
});

describe("I-3 — `fonteExplosaoDe`: de onde vem a lista do 'Para enviar à Explosão' e se ela é confiável", () => {
  const base = { enviada: true, enviadoCad: false, fichaVisivel: true, gateOk: true, gateCarregando: false, listaCalculada: true, falhou: false };
  it("lista calculada = 'pronta'; ainda carregando = 'conferindo'; fonte com erro = 'falhou'", () => {
    expect(fonteExplosaoDe(base)).toBe("pronta");
    expect(fonteExplosaoDe({ ...base, listaCalculada: false })).toBe("conferindo");
    expect(fonteExplosaoDe({ ...base, listaCalculada: false, falhou: true })).toBe("falhou");
    expect(fonteExplosaoDe({ ...base, gateCarregando: true })).toBe("conferindo");
  });
  it("sem Ordem enviada, já enviado à Explosão ou etapa que ainda não libera o envio: não se aplica (lista vazia é verdade)", () => {
    expect(fonteExplosaoDe({ ...base, enviada: false })).toBe("nao_se_aplica");
    expect(fonteExplosaoDe({ ...base, enviadoCad: true })).toBe("nao_se_aplica");
    expect(fonteExplosaoDe({ ...base, gateOk: false, listaCalculada: false })).toBe("nao_se_aplica");
  });
  it("quem NÃO vê o Desenvolvimento (etapa já libera o envio): 'sem_acesso', nunca 'pronta' (a lista vazia não prova nada)", () => {
    expect(fonteExplosaoDe({ ...base, fichaVisivel: false, listaCalculada: false })).toBe("sem_acesso");
    expect(fonteExplosaoDe({ ...base, fichaVisivel: false, listaCalculada: true })).toBe("sem_acesso");
    expect(fonteExplosaoDe({ ...base, fichaVisivel: false, gateOk: false })).toBe("nao_se_aplica");
  });
});

describe("I-3 — sem a ficha, o item que mora nela NUNCA sai como 'você pode preencher'", () => {
  const chavesDaFicha = Object.keys(PAGINA_DA_CONDICAO).filter((k) => {
    const a = alvoDaCondicao(k);
    return (a.tipo === "campo" || a.tipo === "secao" || a.tipo === "botao") && a.secao != null && SECOES_DA_FICHA.has(a.secao);
  });

  it("o levantamento acha as chaves da ficha (tecidos, aviamentos, insumos, grade e CAD)", () => {
    expect(chavesDaFicha.sort()).toEqual(["aviamento_definido", "cad_preenchido", "grade_preenchida", "grade_todas_variantes", "insumo_definido", "tecido_com_variante", "tecido_planejado"]);
  });

  for (const k of ["tecido_planejado", "tecido_com_variante", "aviamento_definido", "insumo_definido", "grade_preenchida", "grade_todas_variantes", "cad_preenchido"]) {
    it(`${k}: sem a ficha = 'sem permissão' (mesmo com a permissão na mão); com a ficha = 'pode'`, () => {
      const sem = montarEstadoCorvo(entrada({ kanban: comReqs([k]), fichaVisivel: false, canEdit: tudo, secaoVisivel: (s) => !SECOES_DA_FICHA.has(s) }));
      expect(sem.itensDestino[0], k).toMatchObject({ situacao: "sem_permissao" });
      const com = montarEstadoCorvo(entrada({ kanban: comReqs([k]), fichaVisivel: true, canEdit: tudo }));
      expect(com.itensDestino[0], k).toMatchObject({ situacao: "pode" });
    });
  }

  it("o item sem a ficha pergunta quem pode pela própria chave (a RPC conhece as condições do catálogo)", () => {
    expect(chavesQuemPode(entrada({ kanban: comReqs(["tecido_planejado"]), fichaVisivel: false, canEdit: tudo }))).toEqual(["tecido_planejado"]);
  });

  it("a grade do COMPRADO não mora na ficha: quem edita o Planejamento segue podendo", () => {
    // o comprado tem fluxo e requisitos PRÓPRIOS (`revenda_kanban_*`)
    const cfg = cfgCorvo({ revenda_kanban_colunas: ["entrada", "a", "b", "c", "d"], revenda_kanban_requisitos: { a: ["grade_preenchida"] } });
    const revenda = { ...KANBAN_BASE, kanbanCfg: cfg, modeloKanban: modeloDoCaso({ cfg, status: "entrada" }) };
    const e = montarEstadoCorvo(entrada({ kanban: revenda, isComprado: true, destinoLembrado: "a", fichaVisivel: false, canEdit: edita(PLAN) }));
    expect(e.itensDestino[0]).toMatchObject({ situacao: "pode", alvo: { tipo: "secao", secao: "grade_revenda" } });
  });

  it("o que NÃO é da ficha segue igual sem ela: o campo da Informações Gerais (Planejamento) e o bloqueio da Ordem", () => {
    const e = montarEstadoCorvo(entrada({ kanban: comReqs(["categoria_definida"]), fichaVisivel: false, canEdit: edita(PLAN) }));
    expect(e.itensDestino[0]).toMatchObject({ situacao: "pode" });
    const o = montarEstadoCorvo(entrada({ enviada: false, enviarBloqueios: ["Defina o Status"], fichaVisivel: false, canEdit: edita(PLAN) }));
    expect(o.ordem[0].situacao).toBe("pode");
  });

  it("sem a ficha a lista da Explosão é vazia por falta de fonte, e o corvo NÃO diz 'Pronto!' nem 'nada falta' por causa disso", () => {
    const com = falaDoCorvo(montarEstadoCorvo(entrada({ kanban: KANBAN_EM_C, destinoLembrado: "d", fichaVisivel: true, fonteExplosao: "pronta" })));
    expect(com.pronto).toMatch(/^Pronto!/); // controle: com a ficha e nada faltando, o corvo diz "Pronto!"
    const sem = montarEstadoCorvo(entrada({ kanban: KANBAN_EM_C, destinoLembrado: "d", fichaVisivel: false, fonteExplosao: "sem_acesso" }));
    expect(sem.explosao).toEqual([]);
    expect(sem.conferencia).toBe("parcial");
    const f = falaDoCorvo(sem);
    expect(f.pronto).toBeNull();
    expect(f.balao).toBeNull();
    expect(f.contador).toBe(0);
    expect(f.conferencia).toBe("parcial");
  });

  it("sem a ficha o que tem fonte confiável ainda aparece: faltas vindas do banco entram no contador e no balão", () => {
    const e = montarEstadoCorvo(entrada({ kanban: comReqs(["categoria_definida", "tecido_planejado"]), destinoLembrado: "a", fichaVisivel: false, fonteExplosao: "sem_acesso", canEdit: edita(PLAN) }));
    const f = falaDoCorvo(e);
    expect(f.contador).toBe(2);
    expect(f.balao).toMatch(/^Faltam 2 para /);
    expect(e.itensDestino.map((i) => i.situacao)).toEqual(["pode", "sem_permissao"]);
    expect(f.conferencia).toBe("parcial");
  });
});

// ═════════════════════════════════════════════ Menor 3 ═════════════════════════════════════════════
describe("Menor 3 — `conferenciaDoCorvo`: carregando, com erro ou sem acesso, o corvo não afirma que nada falta", () => {
  const base = { fase: "kanban" as const, condProntas: true, regrasComErro: false, fonteExplosao: "pronta" as const, obrigPronto: true, obrigErro: false };
  it("tudo pronto = 'ok'", () => { expect(conferenciaDoCorvo(base)).toBe("ok"); });
  it("no quadro com as condições ainda carregando = 'conferindo'; com erro nelas = 'falhou'", () => {
    expect(conferenciaDoCorvo({ ...base, condProntas: false })).toBe("conferindo");
    expect(conferenciaDoCorvo({ ...base, condProntas: false, regrasComErro: true })).toBe("falhou");
  });
  it("FORA do quadro as condições nem existem (consulta desligada): nunca 'conferindo' (senão o card da Ordem diria isso para sempre)", () => {
    expect(conferenciaDoCorvo({ ...base, fase: "fora_kanban", condProntas: false })).toBe("ok");
    expect(conferenciaDoCorvo({ ...base, fase: "lancado", condProntas: false })).toBe("ok");
  });
  it("a lista da Explosão carregando / com erro / sem acesso", () => {
    expect(conferenciaDoCorvo({ ...base, fonteExplosao: "conferindo" })).toBe("conferindo");
    expect(conferenciaDoCorvo({ ...base, fonteExplosao: "falhou" })).toBe("falhou");
    expect(conferenciaDoCorvo({ ...base, fonteExplosao: "sem_acesso" })).toBe("parcial");
    expect(conferenciaDoCorvo({ ...base, fonteExplosao: "nao_se_aplica" })).toBe("ok");
  });
  it("erro vence carregando, e carregando vence 'sem acesso'", () => {
    expect(conferenciaDoCorvo({ ...base, condProntas: false, fonteExplosao: "falhou" })).toBe("falhou");
    expect(conferenciaDoCorvo({ ...base, fonteExplosao: "sem_acesso", condProntas: false })).toBe("conferindo");
  });
});

describe("Menor 3 — o estado e a fala levam a conferência (nada de 'Pronto!' nem contador sem conferir)", () => {
  it("no quadro com as condições carregando: 'conferindo', sem destinos, sem balão, sem 'pronto' e contador 0", () => {
    const e = montarEstadoCorvo(entrada({ kanban: { ...KANBAN_BASE, condProntas: false }, lancarBloqueios: [TEXTO_LANCAR_DATA] }));
    expect(e.conferencia).toBe("conferindo");
    const f = falaDoCorvo({ ...e, contadorAnterior: null });
    expect(f).toMatchObject({ contador: 0, balao: null, pronto: null, conferencia: "conferindo" });
    expect(f.blocos.map((b) => b.id)).toEqual(["lancar"]); // o que já se sabe continua na lista
  });

  it("com erro nas condições: 'falhou'", () => {
    const e = montarEstadoCorvo(entrada({ kanban: { ...KANBAN_BASE, condProntas: false, regrasComErro: true } }));
    expect(e.conferencia).toBe("falhou");
    expect(falaDoCorvo(e)).toMatchObject({ contador: 0, balao: null, pronto: null, conferencia: "falhou" });
  });

  it("a Explosão com erro numa fonte: 'falhou' mesmo com as condições carregadas (nenhum 'Pronto!', nenhum balão)", () => {
    const e = montarEstadoCorvo(entrada({ kanban: KANBAN_EM_C, destinoLembrado: "d", fonteExplosao: "falhou" }));
    expect(e.conferencia).toBe("falhou");
    const f = falaDoCorvo(e);
    expect(f).toMatchObject({ contador: 0, balao: null, pronto: null, conferencia: "falhou" });
  });

  it("fora do quadro nada muda: a Ordem fala normalmente", () => {
    const e = montarEstadoCorvo(entrada({ enviada: false, enviarBloqueios: ["Defina o Status"], kanban: { ...KANBAN_BASE, condProntas: false } }));
    expect(e.conferencia).toBe("ok");
    expect(falaDoCorvo(e)).toMatchObject({ contador: 1, conferencia: "ok" });
    expect(falaDoCorvo(e).balao).toMatch(/^Falta 1 para /);
  });

  it("com tudo carregado e nada faltando o corvo continua dizendo 'Pronto!' (a regra nova só vale enquanto não se sabe)", () => {
    const f = falaDoCorvo(montarEstadoCorvo(entrada({ kanban: KANBAN_EM_C, destinoLembrado: "d" })));
    expect(f.conferencia).toBe("ok");
    expect(f.pronto).toMatch(/^Pronto!/);
  });

  it("os textos novos da janela são simples, sem travessão e sem a palavra 'Sheet'", () => {
    for (const t of [TEXTO_CONFERINDO, TEXTO_NAO_CONSEGUI_CONFERIR, TEXTO_SEM_ACESSO_EXPLOSAO]) expect(t).not.toMatch(/—|–|Sheet/);
    expect(TEXTO_CONFERINDO).toMatch(/conferindo/);
    expect(TEXTO_NAO_CONSEGUI_CONFERIR).toMatch(/Não consegui conferir/);
  });
});

// ═════════════════════════════════════════════ Menor 6 ═════════════════════════════════════════════
describe("Menor 6 — a pendência 'grade indisponível' não é 'você pode preencher'", () => {
  const GRADE_OFF = "Grade cor × tamanho indisponível — o módulo Produto Acabado está desligado nesta loja; peça ao administrador.";
  it("o item que o próprio rótulo manda pedir ao administrador sai 'travado' com 'não há o que preencher nesta tela'", () => {
    const e = montarEstadoCorvo(entrada({
      mostraEnviarExplosao: true, pendenciasEnvio: [{ label: GRADE_OFF }, { label: "Nome", secao: "info" }], gradeIndisponivel: GRADE_OFF, canEdit: tudo,
    }));
    expect(e.explosao[0]).toMatchObject({ label: GRADE_OFF, situacao: "travado", motivo: MOTIVO_NADA_A_PREENCHER, alvo: { tipo: "texto" } });
    expect(fraseItem(e.explosao[0])).toBe("não há o que preencher nesta tela");
    expect(e.explosao[1].situacao).toBe("pode"); // as outras pendências seguem como eram
  });
  it("e não vai à RPC (não há quem preencha)", () => {
    expect(chavesQuemPode(entrada({ kanban: KANBAN_EM_C, destinoLembrado: "d", mostraEnviarExplosao: true, pendenciasEnvio: [{ label: GRADE_OFF }], gradeIndisponivel: GRADE_OFF, canEdit: nada }))).toEqual([]);
  });
  it("sem `gradeIndisponivel` na entrada o item segue o caminho de sempre", () => {
    const e = montarEstadoCorvo(entrada({ mostraEnviarExplosao: true, pendenciasEnvio: [{ label: GRADE_OFF }], canEdit: tudo }));
    expect(e.explosao[0].situacao).toBe("pode");
  });
});

// ═════════════════════════════════════════════ Menor 9 ═════════════════════════════════════════════
describe("Menor 9 — a palavra 'Sheet' não aparece em nenhum texto que o usuário lê", () => {
  it("o motivo 'só consegue ver' diz 'nesta tela'", () => {
    expect(MOTIVO_SO_VER_AQUI).toBe("nesta tela você só consegue ver este item");
  });

  it("nenhum texto de tela do corvo (fora de comentários) tem 'Sheet' solto", async () => {
    const fs = await import("node:fs");
    const raiz = new URL("../../", import.meta.url);
    const arquivos = [
      "src/lib/corvo/fala.ts", "src/lib/corvo/permissao.ts", "src/lib/corvo/alvos.ts", "src/lib/corvo/destinos.ts",
      "src/components/planejamento/planejamento-detail/corvo/useCorvo.ts", "src/components/planejamento/planejamento-detail/corvo/CorvoJanela.tsx",
      "src/components/planejamento/planejamento-detail/corvo/CorvoMascote.tsx", "src/components/planejamento/planejamento-detail/corvo/useVooDoCorvo.ts",
    ];
    for (const rel of arquivos) {
      const codigo = fs.readFileSync(new URL(rel, raiz), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/ .*$/gm, "");
      expect(codigo, rel).not.toMatch(/\bSheet\b/);
    }
  });
});

void rotulo; void DEV;
