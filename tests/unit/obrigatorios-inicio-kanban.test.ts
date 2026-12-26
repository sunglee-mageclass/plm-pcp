// @vitest-environment happy-dom
// Campos obrigatórios (Deploy E, ajuste pedido na prévia 25/dez) — Task 13: o ponto de partida padrão por kanban (`inicio` dentro de `tenant_config.obrig_colunas`, migration 999500).
//  • a parte pura (`config-tela.ts`): `normalizarObrigColunas` e o payload de `serializarColuna` (só vai `inicio` quando existe), `definirInicioObrig` (UM por fluxo; desligar OMITE a chave),
//    `estadoInicioDaColuna` (Reprovado e coluna fora do fluxo sem botão; "incluída" depois do ponto de partida), os resumos da Auditoria e do banner de conflito;
//  • o botão da coluna (`ObrigInicioToggle`) e a Auditoria legível de quem não vê custo (o `inicio` NÃO faz o mapa sumir).
// A régua do banco (coluna própria vence o `inicio`, órfã não cai para ele, comprado) roda na fixture compartilhada: tests/unit/obrigatorios-regra.test.ts e tests/integration/obrig-inicio-paridade.test.ts.
import { describe, it, expect, vi } from "vitest";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { serializarColuna } from "@/lib/config-loja-colab";
import { TEXTO_VALOR_OCULTO, valLegivel } from "@/lib/audit-legivel";
import { mensagemErro } from "@/lib/erro-mensagem";
import { ObrigInicioToggle } from "@/components/admin/ObrigInicioToggle";
import { elementoDoPath, pathDoElemento } from "@/lib/colab/colab-field-path";
import { readFileSync } from "node:fs";
import {
  TEXTO_BOTAO_INICIO, TEXTO_COLUNA_INCLUIDA, TEXTO_INICIO_LIGADO, TEXTO_INICIO_REPROVADO, avisosInicio, definirColunaObrig, definirInicioObrig, estadoInicioDaColuna, linhasObrig, normalizarObrigColunas, textoSeguirKanban, resumirObrigColunas, resumirObrigColunasDiferenca,
  type ColunaBoard, type ObrigColunasMapa,
} from "@/lib/obrigatorios/config-tela";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const FLUXO = ["desenho", "modelagem", "pilotagem", "reprovado", "aprovado"];
const BOARD: ColunaBoard[] = FLUXO.map((k) => ({ key: k, label: k.charAt(0).toUpperCase() + k.slice(1) }));
const VAZIO: ObrigColunasMapa = { proprio: {}, comprado: {} };

describe("normalizarObrigColunas / serializarColuna — o `inicio` só vai no payload quando existe", () => {
  it("sem ponto de partida: o mapa é o MESMO de antes (nenhuma chave `inicio`, nem vazia)", () => {
    expect(normalizarObrigColunas({ proprio: { ncm_preenchido: "a" }, comprado: {} })).toEqual({ proprio: { ncm_preenchido: "a" }, comprado: {} });
    expect("inicio" in normalizarObrigColunas({ proprio: {}, comprado: {}, inicio: {} })).toBe(false);
    expect("inicio" in (serializarColuna("obrig_colunas", VAZIO) as object)).toBe(false);
  });
  it("com ponto de partida: só os fluxos que têm, texto não vazio; chave estranha e valor ruim ficam de fora", () => {
    expect(normalizarObrigColunas({ inicio: { proprio: "modelagem" } }).inicio).toEqual({ proprio: "modelagem" });
    expect(normalizarObrigColunas({ inicio: { proprio: "a", comprado: "b" } }).inicio).toEqual({ proprio: "a", comprado: "b" });
    expect(normalizarObrigColunas({ inicio: { proprio: "  ", comprado: 7, outro: "x" } }).inicio).toBeUndefined();
    for (const lixo of [null, [], "x", 3]) expect(normalizarObrigColunas({ inicio: lixo }).inicio, JSON.stringify(lixo)).toBeUndefined();
  });
  it("o payload leva o `inicio` e o mapa que a tela mostra é o mesmo que o servidor devolveria", () => {
    const mapa = definirInicioObrig(VAZIO, "proprio", "modelagem");
    expect(serializarColuna("obrig_colunas", mapa)).toEqual({ proprio: {}, comprado: {}, inicio: { proprio: "modelagem" } });
  });
});

describe("definirInicioObrig — UM ponto de partida por fluxo", () => {
  it("liga no fluxo pedido sem tocar o outro fluxo, as colunas próprias nem o mapa recebido", () => {
    const mapa: ObrigColunasMapa = { proprio: { ncm_preenchido: "aprovado" }, comprado: { ncm_preenchido: "aprovado" } };
    const novo = definirInicioObrig(mapa, "proprio", "modelagem");
    expect(novo.inicio).toEqual({ proprio: "modelagem" });
    expect(novo.proprio).toBe(mapa.proprio);
    expect(novo.comprado).toBe(mapa.comprado);
    expect(mapa.inicio).toBeUndefined();
  });
  it("ligar OUTRA coluna do mesmo fluxo troca a anterior (nunca ficam duas); o outro fluxo segue", () => {
    let m = definirInicioObrig(VAZIO, "proprio", "desenho");
    m = definirInicioObrig(m, "comprado", "aprovado");
    m = definirInicioObrig(m, "proprio", "pilotagem");
    expect(m.inicio).toEqual({ proprio: "pilotagem", comprado: "aprovado" });
    expect(Object.keys(m.inicio!).length).toBe(2);
  });
  it("desligar OMITE a chave do fluxo (o banco recusa null e texto vazio) e, sem fluxo nenhum, tira o `inicio` do mapa", () => {
    const ligado = definirInicioObrig(definirInicioObrig(VAZIO, "proprio", "desenho"), "comprado", "aprovado");
    const sem1 = definirInicioObrig(ligado, "proprio", null);
    expect(sem1.inicio).toEqual({ comprado: "aprovado" });
    expect("proprio" in sem1.inicio!).toBe(false);
    const sem2 = definirInicioObrig(sem1, "comprado", "");
    expect("inicio" in sem2).toBe(false);
    expect(JSON.stringify(serializarColuna("obrig_colunas", sem2))).not.toContain("null");
  });
  it("fluxo inválido: o mesmo mapa", () => {
    expect(definirInicioObrig(VAZIO, "outro" as any, "a")).toBe(VAZIO);
  });
  it("a coluna PRÓPRIA de um campo e o `inicio` são independentes: escolher uma não mexe na outra", () => {
    const m = definirInicioObrig({ proprio: { ncm_preenchido: "desenho" }, comprado: {} }, "proprio", "modelagem");
    expect(definirColunaObrig(m, "proprio", "ncm_preenchido", null).inicio).toEqual({ proprio: "modelagem" }); // voltar a "Seguir o kanban" não apaga o ponto de partida
    expect(definirColunaObrig(m, "proprio", "peso_preenchido", "pilotagem").inicio).toEqual({ proprio: "modelagem" });
  });
});

describe("estadoInicioDaColuna — o que a linha de cada coluna mostra", () => {
  it("Reprovado e coluna que não está no fluxo NÃO têm o botão (com ou sem ponto de partida)", () => {
    for (const ini of [null, "modelagem"]) {
      expect(estadoInicioDaColuna(ini, "reprovado", FLUXO)).toBe("sem_botao");
      expect(estadoInicioDaColuna(ini, " Reprovado ", FLUXO)).toBe("sem_botao");
      expect(estadoInicioDaColuna(ini, "coluna_de_fora", FLUXO)).toBe("sem_botao");
    }
  });
  it("sem ponto de partida: todas as colunas do fluxo oferecem o botão desligado e nenhuma é 'incluída'", () => {
    for (const k of ["desenho", "modelagem", "pilotagem", "aprovado"]) expect(estadoInicioDaColuna(null, k, FLUXO), k).toBe("desligado");
    expect(estadoInicioDaColuna(undefined, "desenho", FLUXO)).toBe("desligado");
  });
  it("com ponto de partida: a coluna dele está 'ligado', as DEPOIS dele no fluxo 'incluida', as antes 'desligado'", () => {
    expect(estadoInicioDaColuna("modelagem", "desenho", FLUXO)).toBe("desligado");
    expect(estadoInicioDaColuna("modelagem", "modelagem", FLUXO)).toBe("ligado");
    expect(estadoInicioDaColuna("modelagem", "pilotagem", FLUXO)).toBe("incluida");
    expect(estadoInicioDaColuna("modelagem", "aprovado", FLUXO)).toBe("incluida"); // depois do Reprovado também
    expect(estadoInicioDaColuna("  Modelagem ", "modelagem", FLUXO)).toBe("ligado"); // mesma normalização do banco
  });
  it("ponto de partida que sumiu do fluxo: ninguém aparece ligado nem 'incluída' (o banco não exige nada por ele)", () => {
    for (const k of ["desenho", "modelagem", "aprovado"]) expect(estadoInicioDaColuna("coluna_que_sumiu", k, FLUXO), k).toBe("desligado");
  });
  it("Reprovado gravado por fora como ponto de partida: a tela espelha o banco, que EXIGE nas colunas depois dele ('incluída'); antes dele 'desligado'; o Reprovado segue sem botão", () => {
    // FLUXO = desenho, modelagem, pilotagem, reprovado, aprovado
    for (const k of ["desenho", "modelagem", "pilotagem"]) expect(estadoInicioDaColuna("reprovado", k, FLUXO), k).toBe("desligado");
    expect(estadoInicioDaColuna("reprovado", "aprovado", FLUXO)).toBe("incluida");
    expect(estadoInicioDaColuna(" Reprovado ", "aprovado", FLUXO)).toBe("incluida"); // mesma normalização do banco
    expect(estadoInicioDaColuna("reprovado", "reprovado", FLUXO)).toBe("sem_botao");
    // Reprovado que NÃO está no fluxo (o fluxo dos comprados pode não ter): nada é exigido por ele
    expect(estadoInicioDaColuna("reprovado", "aprovado", ["desenho", "aprovado"])).toBe("desligado");
  });
});

describe("ObrigInicioToggle — o botão da coluna", () => {
  function monta(estado: Parameters<typeof ObrigInicioToggle>[0]["estado"], extra: Record<string, unknown> = {}) {
    const onToggle = vi.fn();
    const el = document.createElement("div");
    document.body.appendChild(el);
    const raiz = createRoot(el);
    act(() => { raiz.render(h(ObrigInicioToggle as any, { label: "Modelagem", estado, onToggle, ...extra })); });
    return { el, onToggle, fim: () => { act(() => raiz.unmount()); el.remove(); } };
  }
  it("sem_botao: não desenha nada", () => {
    const t = monta("sem_botao");
    expect(t.el.innerHTML).toBe("");
    t.fim();
  });
  it("desligado: o botão traz escrito 'Exigir campos obrigatórios a partir daqui'; aria-pressed=false; clicar LIGA nesta coluna", () => {
    const t = monta("desligado");
    const b = t.el.querySelector("button")!;
    expect(b.textContent).toBe(TEXTO_BOTAO_INICIO); // o texto EXATO, não o rótulo curto "Obrigatórios"
    expect(b.getAttribute("aria-pressed")).toBe("false");
    expect(b.getAttribute("aria-label")).toBe(`${TEXTO_BOTAO_INICIO} em "Modelagem"`); // o estado é do aria-pressed: o nome não o repete
    expect(t.el.textContent).not.toContain(TEXTO_COLUNA_INCLUIDA);
    expect(t.el.textContent).not.toContain(TEXTO_INICIO_LIGADO);
    act(() => { b.click(); });
    expect(t.onToggle).toHaveBeenCalledWith(true);
    t.fim();
  });
  it("o texto aparece a partir de 768px (`md`, o mesmo corte do 44px dos irmãos REF e Explosão) e vai em sr-only abaixo disso: nunca `sm`, que vazaria da caixa entre 640 e 767px", () => {
    const t = monta("desligado");
    const b = t.el.querySelector("button")!;
    const texto = b.querySelector("span")!;
    expect(texto.className).toContain("max-md:sr-only");
    expect(texto.className).not.toContain("max-sm:sr-only");
    expect(b.className).toContain("max-md:w-11");
    t.fim();
  });
  it("ligado: aria-pressed=true; o ESTADO aparece em texto ('Ligado — a partir daqui'), não só na cor do preenchimento; clicar DESLIGA", () => {
    const t = monta("ligado");
    const b = t.el.querySelector("button")!;
    expect(b.getAttribute("aria-pressed")).toBe("true");
    expect(b.getAttribute("aria-label")).toBe(`${TEXTO_BOTAO_INICIO} em "Modelagem"`); // sem "(ligado)": o leitor de tela não anuncia o estado 2 vezes
    expect(TEXTO_INICIO_LIGADO).toBe("Ligado — a partir daqui");
    const estado = Array.from(t.el.querySelectorAll("span")).find((x) => x.textContent === TEXTO_INICIO_LIGADO);
    expect(estado, "texto de estado ao lado do botão").toBeDefined();
    expect(estado!.className, "visível em qualquer largura (inclusive no celular, onde o botão é só o ícone)").not.toContain("sr-only");
    expect(t.el.textContent).not.toContain(TEXTO_COLUNA_INCLUIDA);
    act(() => { b.click(); });
    expect(t.onToggle).toHaveBeenCalledWith(false);
    t.fim();
  });
  it("incluida: mostra 'incluída' e o botão segue disponível (para mover o ponto de partida para esta coluna)", () => {
    const t = monta("incluida");
    expect(t.el.textContent).toContain(TEXTO_COLUNA_INCLUIDA);
    expect(t.el.textContent).not.toContain(TEXTO_INICIO_LIGADO);
    act(() => { t.el.querySelector("button")!.click(); });
    expect(t.onToggle).toHaveBeenCalledWith(true);
    t.fim();
  });
  it("I-2 anel de presença: o botão leva o caminho da SUA lista (nunca `cfg:obrig_colunas`, que é do card), e o foco nele acende o bloco da lista, não o 1º botão nem o card", () => {
    const a = monta("ligado", { colabPath: "cfg:obrig_inicio_proprio" });
    const b = monta("incluida", { colabPath: "cfg:obrig_inicio_proprio" });
    const botaoA = a.el.querySelector("button")!;
    expect(botaoA.getAttribute("data-colab-path")).toBe("cfg:obrig_inicio_proprio");
    expect(pathDoElemento(botaoA, a.el)).toBe("cfg:obrig_inicio_proprio"); // é o que a colega anuncia ao focar
    // a página: os botões das 2 listas vêm ANTES do card "Campos obrigatórios" no DOM
    const pagina = document.createElement("div");
    const lista = document.createElement("div");
    lista.setAttribute("data-colab-path", "cfg:status_kanban");
    lista.append(a.el, b.el);
    const card = document.createElement("div");
    card.setAttribute("data-colab-path", "cfg:obrig_colunas");
    pagina.append(lista, card);
    expect(elementoDoPath("cfg:obrig_colunas", pagina), "o anel do card continua no card").toBe(card);
    // o mapeamento do foco (fonte da página): cada caminho do botão → o bloco da sua lista
    const src = readFileSync(process.cwd() + "/src/routes/_authenticated/admin/configuracoes.tsx", "utf8");
    const i = src.indexOf("const BLOCO_DO_FOCO: Record<string, string> = {");
    const mapa = src.slice(i, src.indexOf("\n};", i));
    expect(mapa).toContain('"cfg:obrig_inicio_proprio": "cfg:status_kanban"');
    expect(mapa).toContain('"cfg:obrig_inicio_comprado": "cfg:revenda_kanban_colunas"');
    expect(src).toContain('colabPath="cfg:obrig_inicio_proprio"');
    expect(src).toContain('colabPath="cfg:obrig_inicio_comprado"');
    expect(src).not.toMatch(/<ObrigInicioToggle[^>]*cfg:obrig_colunas/);
    a.fim();
    b.fim();
  });
  it("página ainda sem carregar: o botão fica desabilitado e não chama a página", () => {
    const t = monta("desligado", { disabled: true });
    const b = t.el.querySelector("button")!;
    expect(b.disabled).toBe(true);
    act(() => { b.click(); });
    expect(t.onToggle).not.toHaveBeenCalled();
    t.fim();
  });
});

describe("Auditoria e banner de conflito dizem o ponto de partida", () => {
  it("resumirObrigColunas: sem ponto de partida o texto é o de antes; com ele, 'Exigir a partir de: <coluna> (cards fabricados)' e '(produtos comprados)'", () => {
    expect(resumirObrigColunas({ proprio: { ncm_preenchido: "aprovado" }, comprado: {} })).toBe("Próprios: NCM → Aprovado · Comprados: nenhum");
    expect(resumirObrigColunas({ proprio: {}, comprado: {}, inicio: { proprio: "em_ajuste" } })).toBe("Próprios: nenhum · Comprados: nenhum · Exigir a partir de: Em ajuste (cards fabricados)");
    expect(resumirObrigColunas({ proprio: {}, comprado: {}, inicio: { proprio: "a", comprado: "b" } }, (k) => k.toUpperCase())).toBe(
      "Próprios: nenhum · Comprados: nenhum · Exigir a partir de: A (cards fabricados) · Exigir a partir de: B (produtos comprados)",
    );
  });
  it("ligar só o botão (sem mexer em campo) NÃO sai igual no 'de' e no 'para' da Auditoria", () => {
    expect(resumirObrigColunas(VAZIO)).not.toBe(resumirObrigColunas({ proprio: {}, comprado: {}, inicio: { proprio: "modelagem" } }));
  });
  it("banner de conflito: só o que difere; o lado sem ponto de partida diz 'nenhuma coluna'; campo sem coluna própria diz 'segue o kanban'", () => {
    const meu = { proprio: {}, comprado: {}, inicio: { proprio: "modelagem" } };
    expect(resumirObrigColunasDiferenca(meu, VAZIO)).toBe("Exigir a partir de: Modelagem (cards fabricados)");
    expect(resumirObrigColunasDiferenca(VAZIO, meu)).toBe("Exigir a partir de: nenhuma coluna (cards fabricados)");
    expect(resumirObrigColunasDiferenca(meu, { ...meu, inicio: { proprio: "modelagem", comprado: "x" } }, (k) => k)).toBe("Exigir a partir de: nenhuma coluna (produtos comprados)");
    expect(resumirObrigColunasDiferenca(meu, meu)).toBeUndefined();
  });
  it("quem NÃO vê custo: o banco esconde os preço_* de dentro do mapa e o `inicio` NÃO faz o mapa inteiro sumir — aparece legível, junto das entradas visíveis", () => {
    const marca = { de: null, para: null, oculto: true };
    const mapa = { proprio: { ncm_preenchido: "aprovado", preco_venda_preenchido: marca }, comprado: {}, inicio: { proprio: "em_ajuste", comprado: "aprovado" } };
    const t = valLegivel("obrig_colunas", mapa, {});
    expect(t).toContain("NCM → Aprovado");
    expect(t).toContain(`Preço para venda → ${TEXTO_VALOR_OCULTO}`);
    expect(t).toContain("Exigir a partir de: Em ajuste (cards fabricados)");
    expect(t).toContain("Exigir a partir de: Aprovado (produtos comprados)");
    expect(t).not.toBe(TEXTO_VALOR_OCULTO);
    // sem nenhuma entrada escondida o resumo comum cuida (e também diz o ponto de partida)
    expect(valLegivel("obrig_colunas", { proprio: {}, comprado: {}, inicio: { proprio: "em_ajuste" } }, {})).toBe("Próprios: nenhum · Comprados: nenhum · Exigir a partir de: Em ajuste (cards fabricados)");
  });
  it("falha fechado: marca escondida em QUALQUER outro lugar do mapa (inclusive dentro do `inicio`) ainda esconde o campo todo", () => {
    const marca = { de: null, para: null, oculto: true };
    expect(valLegivel("obrig_colunas", { proprio: { preco_venda_preenchido: marca }, comprado: {}, inicio: { proprio: marca } }, {})).toBe(TEXTO_VALOR_OCULTO);
  });
});

describe("linhasObrig com `inicio`", () => {
  const args = { permitidos: ["ncm_preenchido", "molde_preenchido"], fluxoProprio: BOARD, fluxoComprado: BOARD.filter((c) => c.key !== "desenho") };
  it("o seletor de cada fluxo traz o ponto de partida DAQUELE fluxo, com o rótulo do quadro; o campo com coluna própria segue mostrando a sua", () => {
    const l = linhasObrig({ ...args, colunas: { proprio: { molde_preenchido: "aprovado" }, comprado: {}, inicio: { proprio: "modelagem", comprado: "pilotagem" } } });
    const ncm = l.find((x) => x.key === "ncm_preenchido")!;
    expect(ncm.proprio).toEqual({ gravada: null, estado: "segue_kanban", inicio: { coluna: "modelagem", rotulo: "Modelagem", estado: "ok" } });
    expect((ncm.comprado as any).inicio).toEqual({ coluna: "pilotagem", rotulo: "Pilotagem", estado: "ok" });
    expect(l.find((x) => x.key === "molde_preenchido")!.proprio).toMatchObject({ gravada: "aprovado", estado: "ok" });
  });
  it("ponto de partida fora do quadro = órfão; Reprovado = reprovado; montar as linhas nunca muda o mapa", () => {
    const colunas = { proprio: {}, comprado: {}, inicio: { proprio: "sumiu", comprado: "reprovado" } };
    const copia = JSON.parse(JSON.stringify(colunas));
    const l = linhasObrig({ ...args, colunas });
    const ncm = l.find((x) => x.key === "ncm_preenchido")!;
    expect(ncm.proprio.inicio.estado).toBe("orfa");
    expect((ncm.comprado as any).inicio.estado).toBe("reprovado");
    expect(colunas).toEqual(copia);
  });
});

describe("Reprovado gravado por fora como ponto de partida: os textos dizem o que o banco faz (EXIGE depois dele)", () => {
  const args = { permitidos: ["ncm_preenchido"], fluxoProprio: BOARD, fluxoComprado: null }; // loja sem comprados: só o fluxo próprio avisa
  const colunas = { proprio: {}, comprado: {}, inicio: { proprio: "reprovado" } };
  it("o item 'Seguir o kanban' do seletor diz 'a partir de Reprovado' (não 'Reprovado não vale')", () => {
    const ncm = linhasObrig({ ...args, colunas }).find((x) => x.key === "ncm_preenchido")!;
    expect(ncm.proprio.inicio).toEqual({ coluna: "reprovado", rotulo: "Reprovado", estado: "reprovado" });
    expect(textoSeguirKanban(ncm.proprio.inicio)).toBe("Seguir o kanban (a partir de Reprovado)");
    expect(textoSeguirKanban(ncm.proprio.inicio)).not.toContain("não vale");
  });
  it("o aviso do card (um por fluxo) avisa que os campos JÁ são exigidos depois do Reprovado e como mudar; nunca diz que 'ninguém fica travado'", () => {
    const avisos = avisosInicio(linhasObrig({ ...args, colunas }));
    expect(avisos).toEqual([{ fluxo: "proprio", texto: `Cards fabricados: ${TEXTO_INICIO_REPROVADO}` }]);
    expect(TEXTO_INICIO_REPROVADO).toContain("já são exigidos nas colunas DEPOIS dela");
    expect(TEXTO_INICIO_REPROVADO).toContain(TEXTO_BOTAO_INICIO);
    expect(TEXTO_INICIO_REPROVADO).not.toContain("não pode ser a coluna de partida");
  });
});

describe("erro-mensagem — a recusa nova do banco", () => {
  it("`obrigatorios_config_invalida: inicio` (P0001) vira o texto de configuração inválida, sem repetir o texto cru", () => {
    const e = { code: "P0001", message: "obrigatorios_config_invalida: inicio" };
    expect(mensagemErro(e)).toBe("A configuração dos campos obrigatórios está inválida. Recarregue a página e tente de novo.");
  });
});
