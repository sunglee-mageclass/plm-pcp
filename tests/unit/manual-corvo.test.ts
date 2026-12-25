// Manual × Corvo (Fases 1 e 2, dez/2026). O texto do Manual descreve o que o corvo e a Config da Loja FAZEM de verdade (conferido no código):
//  · o mascote do card aberto (no computador, na área escura ao lado do card; no celular, no alto do card): fala ao abrir e depois do Salvar, a janela "Precisa de ajuda?", o clique num item, a pergunta de destino,
//    a frase de quem pode no lugar de quem não tem permissão, Silenciar / Voltar a falar, quando ele não aparece, o que muda para quem só consulta;
//  · ele SÓ ORIENTA: não salva nada no card, não move o card e não trava campo nem botão (só guarda 2 preferências do usuário);
//  · a lista "Depois desta coluna, pode ir para:" da Config da Loja (Status do Kanban e Fluxo de Revenda): nenhuma marcada = como antes, marque também as saídas à mão,
//    não trava o arraste, comprados têm lista própria, quem salvou fica na Auditoria, e o que acontece ao REMOVER ou RENOMEAR uma coluna (provado pelas funções puras do código).
// Quem lê o Manual é a equipe da loja: português simples, frases curtas, sem travessão, sem termo de programação.
// Padrão de `manual-lacrado-trava-grade.test.ts`. Planos: docs/superpowers/plans/2026-12-17-corvo-fase-1.md (T6) e 2026-12-18-corvo-fase-2.md (T6).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { conteudoDaTela } from "@/lib/manual/tipos-conteudo";
import type { Bloco } from "@/components/shared/manual/tipos";
import {
  TEXTO_CONFERINDO, TEXTO_ESCOLHER, TEXTO_NAO_CONSEGUI_CONFERIR, TEXTO_PERGUNTA, TEXTO_SEM_ACESSO_EXPLOSAO, TEXTO_SEM_PERMISSAO_LACRADO, TEXTO_SILENCIAR,
  TEXTO_TROCAR_DESTINO, TEXTO_VOLTAR_FALAR, fraseItem, type ItemFala,
  PREFIXO_OBRIGATORIO, TITULO_SAIR_DA_ETAPA,
} from "@/lib/corvo/fala";
import { MOTIVO_NADA_A_PREENCHER } from "@/lib/corvo/permissao";
import { removerColunaDasTransicoes, transicoesDoModelo } from "@/lib/corvo/transicoes";
import { rotuloColuna } from "@/lib/config-loja-colab";
import { resolveStatusKey } from "@/lib/kanban-status";

const PLAN = "criacao_planejamento";
const DEV = "criacao_desenvolvimento";

/** Os blocos de texto viram linhas (parágrafo, itens de lista/passos). */
const linhas = (blocos: Bloco[] = []): string[] =>
  blocos.flatMap((b) => (b.tipo === "p" ? [b.texto] : b.tipo === "lista" || b.tipo === "passos" ? b.itens : []));

const secao = (pageKey: string, id: string) => conteudoDaTela(pageKey).find((s) => s.id === id);
const verbete = (pageKey: string, secaoId: string, campo: string) => {
  const v = secao(pageKey, secaoId)?.campos?.find((c) => c.campo === campo);
  expect(v, `${pageKey} › ${secaoId} › ${campo}`).toBeTruthy();
  return v!;
};
const txtVerbete = (pageKey: string, secaoId: string, campo: string) => {
  const v = verbete(pageKey, secaoId, campo);
  return [v.rotulo, v.quando ?? "", ...linhas(v.ajuda)].join("\n");
};
/** Tudo da seção do corvo (título, abertura e verbetes); vazio se a seção não existe (os testes que dependem dela falham antes, pelo `expect`). */
const txtCorvo = () => {
  const s = secao(PLAN, "corvo");
  expect(s, "seção 'corvo' de criacao_planejamento").toBeTruthy();
  return [s!.titulo, ...linhas(s!.intro), ...(s!.campos ?? []).flatMap((c) => [c.rotulo, c.quando ?? "", ...linhas(c.ajuda)])].join("\n");
};

/** Nada de termo de programação (a equipe da loja não os conhece). */
const JARGAO = /gatilho|trigger|RPC|migration|jsonb|deploy|banco de dados|booleano|payload|query|\bAPI\b|\bSheet\b|kanban_|tenant|\bhook\b|\bcache\b/i;
const TRAVESSAO = /[—–]/;
const MAX_PALAVRAS_POR_FRASE = 32;
const frases = (texto: string) => texto.split(/\n|(?<=[.?!][”"]?)\s+/).map((f) => f.trim()).filter(Boolean);

/** Os verbetes do "pode ir para" (Config da Loja) moram na parte das fases do kanban das 2 telas que mostram o quadro. */
const TELAS_FASES: Array<[string, string]> = [[PLAN, "Planejamento"], [DEV, "Desenvolvimento"]];

describe("Manual: o corvo (card aberto do Planejamento)", () => {
  it("a seção 'corvo' vem logo depois de 'fases-kanban', com o título combinado", () => {
    const ids = conteudoDaTela(PLAN).map((s) => s.id);
    expect(ids).toContain("corvo");
    expect(ids.indexOf("corvo")).toBe(ids.indexOf("fases-kanban") + 1);
    expect(secao(PLAN, "corvo")!.titulo).toBe("O corvo: o que falta para o card seguir");
  });

  it("explica: fala ao abrir e depois do Salvar, a janela 'Precisa de ajuda?', a pergunta de destino, 'pede para', Silenciar, Explosão, Ordem de Criação e Lançar (e a mesma conta do quadro)", () => {
    const t = txtCorvo();
    for (const re of [/Precisa de ajuda\?/, /Silenciar/, /pede para/, /ao abrir/, /Salvar/, /para qual coluna/i, /Explosão/, /Ordem de Criação/, /Lançar/, /mesma conta do quadro/]) {
      expect(t).toMatch(re);
    }
  });

  it("usa as MESMAS frases da tela (anti-drift com `@/lib/corvo/fala`)", () => {
    const t = txtCorvo();
    for (const f of [TEXTO_PERGUNTA, TEXTO_ESCOLHER, TEXTO_SILENCIAR, TEXTO_VOLTAR_FALAR, TEXTO_TROCAR_DESTINO]) expect(t).toContain(f);
    // as frases da janela que moram no componente (`CorvoJanela.tsx`): se a tela mudar, o Manual muda junto
    const janela = readFileSync("src/components/planejamento/planejamento-detail/corvo/CorvoJanela.tsx", "utf8");
    for (const f of ["Agora não", "Seguir para", "Mover à mão", "Nenhuma coluna está liberada como destino a partir daqui."]) {
      expect(janela).toContain(f);
      expect(t).toContain(f);
    }
  });

  it("diz onde ele fica: no computador, na área escura ao lado do card, embaixo; no celular, no alto do card, abaixo da foto; com o número do que falta", () => {
    const t = txtVerbete(PLAN, "corvo", "onde");
    // computador: a área escura que sobra à esquerda do card aberto (o corvo não cobre campo nenhum)
    expect(t).toMatch(/No computador, o corvo fica na área escura/);
    expect(t).toMatch(/ao lado do card, embaixo/);
    expect(t).toMatch(/não cobre nenhum campo/);
    expect(t).toMatch(/não sai do lugar quando você rola o card/);
    // celular: a ficha ocupa a tela toda, sem área escura: o corvo fica no alto do card, abaixo da foto
    expect(t).toMatch(/No celular, o card ocupa a tela toda/);
    expect(t).toMatch(/no alto do card, abaixo da foto do produto/);
    // o lugar de antes (dentro do card, no canto) não vale mais
    expect(t).not.toMatch(/canto inferior esquerdo/);
    expect(t).not.toMatch(/acima dos botões/);
    expect(t).toMatch(/número/);
    expect(t).toMatch(/Sem número, nada falta para esse passo/); // o Lançar pode ter itens sem aparecer no número
  });

  it("campos obrigatórios (Task 10C): cita o prefixo e o título do bloco do código (anti-drift com `fala.ts`) e diz que o corvo mostra o campo obrigatório que falta para sair da coluna", () => {
    const t = txtCorvo();
    expect(t).toContain(PREFIXO_OBRIGATORIO);
    expect(t).toContain(TITULO_SAIR_DA_ETAPA);
    const o = txtVerbete(PLAN, "corvo", "obrigatorios");
    expect(o).toMatch(/Quando a loja exige um campo a partir de uma coluna/);
    expect(o).toMatch(/Toque no item e ele leva até o campo/);
    expect(o).toMatch(/quem impede o card de avançar é a regra dos campos obrigatórios/);
    expect(o).toMatch(/o campo obrigatório que falta para sair da coluna/);
    expect(o).toMatch(/Fornecedor é uma exceção/);
    // o corvo conferindo: sem a leitura dos obrigatórios ele não diz "Pronto!"
    expect(txtVerbete(PLAN, "corvo", "conferindo")).toMatch(/campos obrigatórios da loja: sem ela, o corvo não diz “Pronto!”/);
  });

  it("diz o que ele fala sozinho: 1× ao abrir, de novo depois do Salvar só se o número mudou, nunca enquanto digita, nunca abre a janela sozinho", () => {
    const v = verbete(PLAN, "corvo", "fala");
    expect(v.quando).toMatch(/ao abrir/);
    expect(v.quando).toMatch(/Salvar/);
    const t = txtVerbete(PLAN, "corvo", "fala");
    expect(t).toMatch(/Ao abrir o card, o corvo mostra um balão curto/);
    expect(t).toMatch(/Se falta algo, ele diz o que é/);
    expect(t).toMatch(/Se nada falta para a coluna escolhida, o balão diz “Pronto!/); // o código também fala "Pronto!" ao abrir (contador anterior vazio)
    expect(t).toMatch(/6 segundos/);
    expect(t).toMatch(/só se o número .* mudou/);
    expect(t).toMatch(/enquanto você digita/);
    expect(t).toMatch(/nunca abre a janela sozinho/i);
    expect(t).toMatch(/Pronto!/);
    expect(t).toMatch(/Agora é hora de escrever a REF\./);
    expect(t).toMatch(/Toque em mim e me diga para onde vai!/);
  });

  it("diz o que a janela lista (os 4 blocos, o link 'abrir' das outras telas) e o clique num item (abre a seção, rola, circula o campo)", () => {
    const j = txtVerbete(PLAN, "corvo", "janela");
    for (const bloco of ["Para enviar a Ordem de Criação", "Para enviar à Explosão", "Para ir para", "Para lançar"]) expect(j).toContain(bloco);
    expect(j).toMatch(/abrir/);
    expect(j).toMatch(/Agora não/);
    const i = txtVerbete(PLAN, "corvo", "item");
    expect(i).toMatch(/abre a seção/);
    expect(i).toMatch(/anel âmbar/);
    expect(i).toMatch(/3 segundos/);
    expect(i).toMatch(/seção que este card não tem/);
  });

  it("descreve o destino: a pergunta, as 2 listas, a estrela, 'trocar destino', a lista da Config da Loja e o aviso de 'nenhuma coluna liberada'", () => {
    const t = txtVerbete(PLAN, "corvo", "destinos");
    expect(t).toContain(TEXTO_ESCOLHER);
    expect(t).toMatch(/estrela/);
    expect(t).toMatch(/falta 1/);
    expect(t).toMatch(/pronto/);
    expect(t).toMatch(/mesma coluna/);
    expect(t).toContain(TEXTO_TROCAR_DESTINO);
    expect(t).toMatch(/pode ir para/);
    expect(t).toMatch(/Config da Loja/);
    expect(t).toMatch(/Se o card está numa coluna sem requisito, oferece todas as outras, também as de trás \(menos a primeira coluna do quadro, quando ela não tem requisito\)\./);
    expect(t).toMatch(/Para limitar, o administrador marca só as colunas que valem/);
    expect(t).toContain("Nenhuma coluna está liberada como destino a partir daqui.");
  });

  it("quem pode no lugar de quem não tem permissão: as frases são as MESMAS de `fraseItem`", () => {
    const t = txtVerbete(PLAN, "corvo", "permissao");
    const item = (quemPode: string[], extra: Partial<ItemFala> = {}): ItemFala => ({
      key: "k", label: "Campo", alvo: { tipo: "texto" }, situacao: "sem_permissao", motivo: null, quemPode, ...extra,
    });
    expect(t).toContain(fraseItem(item(["Ana"])));
    expect(t).toContain(fraseItem(item(["Ana", "Marina"])));
    expect(t).toContain("pede para uma delas!"); // a frase de 3 nomes termina assim
    expect(t).toContain(fraseItem(item([])));
    expect(t).toContain(fraseItem(item([], { semAdminDaLoja: true })));
    // enquanto a consulta de "quem pode" não respondeu (ou falhou) a frase é a curta, e o Manual diz isso com a MESMA frase de `fraseItem`
    const curta = fraseItem(item([], { quemPodeIncerto: true }));
    expect(curta).toBe("Você não tem permissão para esse campo.");
    expect(t).toContain(`Enquanto o corvo ainda está descobrindo quem pode, ou se não conseguiu descobrir, ele diz só: “${curta}”`);
    // campo travado por outro motivo: a tela diz o motivo (não fala de permissão)
    expect(t).toContain(fraseItem({ ...item([]), situacao: "travado", motivo: "travado porque o custo está fechado" }));
    expect(t).toMatch(/travado porque o card já foi enviado à Explosão/);
  });

  it("[ajustes da revisão] reabrir o lacrado: nem o administrador da loja libera por si, e a frase é a MESMA da tela", () => {
    const t = txtVerbete(PLAN, "corvo", "permissao");
    // o Manual conta a frase sem citá-la inteira (ela já traz aspas): o "a quem pedir" tem de ser o mesmo da tela
    const aQuemPedir = TEXTO_SEM_PERMISSAO_LACRADO.split("Peça ")[1];
    expect(aQuemPedir).toMatch(/^ao administrador do sistema ou a quem tem/);
    expect(t).toContain(`deve pedir ${aQuemPedir}`);
    expect(t).toMatch(/reabrir um produto lacrado, nem o administrador da loja libera por si/);
    // aviso que só informa (ex.: grade desligada na loja): a frase é a da tela
    expect(t).toContain(MOTIVO_NADA_A_PREENCHER);
  });

  it("[ajustes da revisão] depois do Salvar ele espera o card atualizar; ao sair do campo o balão traz a conta de AGORA", () => {
    const t = txtVerbete(PLAN, "corvo", "fala");
    expect(t).toMatch(/Depois de cada Salvar, ele espera o card terminar de atualizar/);
    expect(t).toMatch(/Quando você sai do campo, o balão volta com a conta de agora/);
  });

  it("[ajustes da revisão] conferindo ou sem conseguir conferir: calado, sem número e sem 'nada falta'; as frases são as MESMAS da janela", () => {
    const t = txtVerbete(PLAN, "corvo", "conferindo");
    expect(t).toContain(TEXTO_CONFERINDO);
    expect(t).toContain(TEXTO_NAO_CONSEGUI_CONFERIR);
    expect(t).toMatch(/não mostra número/);
    expect(t).toMatch(/não diz que nada falta/);
    expect(txtVerbete(PLAN, "corvo", "onde")).toMatch(/conferindo/);
  });

  it("[ajustes da revisão] quem não vê o Desenvolvimento também tem o corvo, só com o que ele consegue conferir (a Explosão fica de fora)", () => {
    const t = txtVerbete(PLAN, "corvo", "sem_desenvolvimento");
    expect(t).toMatch(/não vê o Desenvolvimento/);
    expect(t).toMatch(/também tem o corvo/);
    expect(t).toContain(TEXTO_SEM_ACESSO_EXPLOSAO);
    expect(t).toMatch(/Ordem de Criação/);
    expect(t).toMatch(/nunca diz “Pronto!”/);
    expect(txtVerbete(PLAN, "corvo", "so_consulta")).toMatch(/não vê o Desenvolvimento/); // o verbete de quem só consulta aponta para o outro
  });

  it("Silenciar vale para todos os cards, só para a pessoa, o corvo fica apagado com o número, e 'Voltar a falar' religa", () => {
    const t = txtVerbete(PLAN, "corvo", "silenciar");
    expect(t).toContain(TEXTO_SILENCIAR);
    expect(t).toContain(TEXTO_VOLTAR_FALAR);
    expect(t).toMatch(/todos os cards/);
    expect(t).toMatch(/só para você/);
    expect(t).toMatch(/apagado/);
    expect(t).toMatch(/número/);
    expect(t).toMatch(/Ele continua no mesmo lugar, apagado, com o número/); // o lugar mudou (área escura / alto do card): não é mais "no canto"
    expect(t).not.toMatch(/no canto/);
  });

  it("diz quando ele NÃO aparece: card novo (Novo Modelo), card lançado, card ainda carregando, outras telas", () => {
    const t = txtVerbete(PLAN, "corvo", "nao_aparece");
    expect(t).toMatch(/Novo Modelo/);
    expect(t).toMatch(/lançado/);
    expect(t).toMatch(/carregando/);
    expect(t).toMatch(/outras telas/);
  });

  it("diz o que muda para quem só consulta: abre, lê, silencia e vai até o campo, mas o campo continua bloqueado", () => {
    const t = txtVerbete(PLAN, "corvo", "so_consulta");
    expect(t).toMatch(/só consulta/);
    expect(t).toMatch(/Silenciar/);
    expect(t).toMatch(/bloqueado/);
    expect(t).toMatch(/quem pode/);
  });

  it("deixa claro que ele só orienta: não salva nada no card, não move o card e não trava campo nem botão; guarda só 2 preferências da pessoa", () => {
    const t = txtVerbete(PLAN, "corvo", "so_orienta");
    expect(t).toMatch(/só orienta/);
    expect(t).toMatch(/não salva nada no card/);
    expect(t).toMatch(/não move o card/);
    expect(t).toMatch(/não trava campo nem botão/);
    // as frases do Lacrado proíbem o texto exato "não trava nada" em qualquer tela do Manual (`manual-lacrado-trava-grade`): o corvo diz o mesmo com outras palavras
    expect(txtCorvo()).not.toMatch(/não trava nada/);
    expect(t).toMatch(/duas preferências/);
    // nunca promete trava: o corvo não "trava", "bloqueia" nem "impede" coisa alguma
    expect(txtCorvo()).not.toMatch(/\b(o corvo|ele) (trava|bloqueia|impede)\b/i);
  });
});

describe("Manual: 'pode ir para' (Config da Loja › Status do Kanban) na parte das fases do kanban", () => {
  for (const [pageKey, nome] of TELAS_FASES) {
    it(`${nome}: a parte das fases ganha 1 frase nova sobre o 'pode ir para' (e a frase antiga fica como estava)`, () => {
      const s = secao(pageKey, "fases-kanban")!;
      expect(s.componente).toBe("requisitos-fases");
      expect(s.intro).toHaveLength(2);
      expect(linhas(s.intro)[0]).toMatch(/^As fases que a sua loja usa e o que cada uma exige/);
      const nova = linhas([s.intro![1]])[0];
      expect(nova).toMatch(/pode ir para/);
      expect(nova).toMatch(/só orienta/);
      expect(nova).toMatch(/não trava/);
      expect(frases(nova)).toHaveLength(1); // 1 frase só
    });

    it(`${nome}: o verbete 'pode ir para' diz o que é, nenhuma marcada, saídas à mão, não trava, comprados, Auditoria, remover e renomear`, () => {
      const v = verbete(pageKey, "fases-kanban", "pode_ir_para");
      expect(v.quando).toMatch(/administrador/); // a tela é só do administrador da loja
      const t = txtVerbete(pageKey, "fases-kanban", "pode_ir_para");
      // o que é e onde fica (o título do bloco é o da tela)
      const dialogo = readFileSync("src/components/admin/RequisitosStatusDialog.tsx", "utf8");
      expect(dialogo).toContain("Depois desta coluna, pode ir para:");
      expect(t).toContain("Depois desta coluna, pode ir para:");
      expect(t).toMatch(/Config da Loja › Status do Kanban/);
      expect(t).toMatch(/botão “Requisitos”/);
      // o nome do botão (conferido contra `configuracoes.tsx` e `RequisitosStatusDialog.tsx` no teste logo abaixo)
      expect(t).toMatch(/O botão só se chama “Pode ir para” em dois casos\. Um é a coluna Reprovado, com o Kanban automático ligado\. O outro é o Fluxo de Revenda, enquanto a loja ainda não escolheu por quais colunas a revenda passa\./);
      expect(t).not.toMatch(/enquanto nenhuma coluna está marcada/); // "marcada" aqui lembraria as caixas do "pode ir para"; a condição real é a de "Colunas do kanban" da revenda (`semTrava`)
      expect(t).toMatch(/Nos demais casos ele se chama “Requisitos”, mesmo na coluna sem requisito/);
      expect(t).not.toMatch(/Quando a coluna não tem requisito a definir, o botão se chama/); // a frase antiga, que não era o que a tela faz
      expect(t).toMatch(/depois do Salvar/);
      // regras
      expect(t).toMatch(/Nenhuma marcada: tudo como antes/);
      expect(t).toMatch(/colunas à frente e as de mover à mão/);
      expect(t).toMatch(/Se a coluna não tem requisito, ele sugere todas as outras, também as de trás \(menos a primeira coluna do quadro, quando ela não tem requisito\)\./);
      expect(t).toMatch(/Para limitar, basta marcar só as colunas que valem/);
      expect(t).toMatch(/A primeira coluna do quadro só é sugerida se tiver requisito\. Na revenda, vale a primeira coluna do fluxo da revenda\./);
      expect(t).toMatch(/Por isso a caixa dela, nas listas das outras colunas, só aparece nesse caso, ou se ela já estava marcada/);
      expect(t).toMatch(/Marque também as saídas feitas à mão/);
      expect(t).toMatch(/Não trava o arraste/);
      expect(t).toMatch(/requisitos de entrada/);
      expect(t).toMatch(/Kanban automático ligado/);
      // comprados
      expect(t).toMatch(/Fluxo de Revenda/);
      expect(t).toMatch(/revenda e importado/);
      // Auditoria: o nome do campo é o mesmo da tela de Auditoria
      expect(t).toMatch(/Auditoria/);
      expect(t).toContain(rotuloColuna("kanban_transicoes"));
      // remover / renomear
      expect(t).toMatch(/Remover uma coluna/);
      expect(t).toMatch(/Renomear uma coluna/);
      expect(t).toMatch(/só a marca do nome antigo deixa de valer; as demais ficam/);
      expect(t).toMatch(/Se uma lista ficar sem nenhuma marca, a coluna dela volta à regra de antes/);
      expect(t).toMatch(/Marque de novo/);
    });
  }

  it("o nome do botão que o verbete conta é o que a tela faz: 'Pode ir para' só no Reprovado (chave ligada) e no Fluxo de Revenda sem coluna marcada", () => {
    const tela = readFileSync("src/routes/_authenticated/admin/configuracoes.tsx", "utf8");
    const dialogo = readFileSync("src/components/admin/RequisitosStatusDialog.tsx", "utf8");
    // o rótulo muda só com `textoSemRequisitos` (= `requisitosIndisponiveis` ou `bloqueadoMotivo`), e isso só vale com o bloco `podeIrPara`
    expect(dialogo).toContain("const textoSemRequisitos = podeIrPara ? (requisitosIndisponiveis || bloqueadoMotivo) : undefined;");
    expect(dialogo).toMatch(/const rotuloBotao = textoSemRequisitos\s*\? `Pode ir para/);
    expect(dialogo).toMatch(/: `Requisitos\$\{/);
    // quem passa um deles: o Reprovado com a chave ligada (nos dois quadros) e a revenda sem nenhuma coluna marcada
    expect(tela).toContain('bloqueadoMotivo={kanbanChaveLigada && key === "reprovado" ? MOTIVO_REPROVADO_MANUAL : undefined}');
    expect(tela).toContain('bloqueadoMotivo={chaveLigada && key === "reprovado" ? MOTIVO_REPROVADO_MANUAL : undefined}');
    expect(tela.match(/requisitosIndisponiveis=\{/g)).toHaveLength(1);
    expect(tela).toContain("requisitosIndisponiveis={semTrava ?");
  });

  it("os 2 verbetes (Planejamento e Desenvolvimento) são o MESMO texto", () => {
    expect(verbete(PLAN, "fases-kanban", "pode_ir_para")).toEqual(verbete(DEV, "fases-kanban", "pode_ir_para"));
  });
});

describe("Manual: o que o texto diz de remover, renomear e comprados é o que o código faz", () => {
  const keys = ["prova", "aprovado", "corte"];

  it("REMOVER: a coluna sai de todas as listas e a lista que só tinha ela some; a regra de antes volta para a coluna dona dela", () => {
    const antes = { prova: ["aprovado"], corte: ["aprovado", "prova"], aprovado: ["corte"] };
    const depois = removerColunaDasTransicoes(antes, "aprovado");
    expect(depois).toEqual({ corte: ["prova"] }); // "prova" só tinha "aprovado": a lista some; "aprovado" deixa de ser origem
    // sem lista = regra de antes (nenhuma marcada)
    expect(transicoesDoModelo({ kanban_transicoes: depois }, "interno", ["prova", "corte"])).toEqual({ corte: ["prova"] });
    expect(transicoesDoModelo({ kanban_transicoes: depois }, "interno", ["corte"])).toEqual({});
    // a lista de quem sobrou NÃO é apagada à toa: só a coluna removida sai
    expect(removerColunaDasTransicoes({ prova: ["aprovado", "corte"] }, "corte")).toEqual({ prova: ["aprovado"] });
  });

  it("RENOMEAR: o nome novo é outra coluna (começa sem lista); nas outras listas só a marca do nome antigo cai (a lista só some se ficar vazia)", () => {
    expect(resolveStatusKey("Prova final")).not.toBe(resolveStatusKey("Prova"));
    const salvo = { prova: ["aprovado"], corte: ["prova"] };
    const fluxoDepois = ["prova_final", "aprovado", "corte"]; // "Prova" virou "Prova final"
    expect(transicoesDoModelo({ kanban_transicoes: salvo }, "interno", fluxoDepois)).toEqual({}); // a lista do nome antigo e a de "corte" (que só tinha ele) deixam de valer: regra de antes
    // a lista de "corte" tinha mais uma marca: só a do nome antigo cai, a outra fica
    expect(transicoesDoModelo({ kanban_transicoes: { ...salvo, corte: ["prova", "aprovado"] } }, "interno", fluxoDepois)).toEqual({ corte: ["aprovado"] });
    // trocar só maiúscula, minúscula ou acento NÃO muda a coluna
    expect(resolveStatusKey("PROVA")).toBe(resolveStatusKey("prova"));
    expect(resolveStatusKey("Revisão")).toBe(resolveStatusKey("Revisao"));
    expect(transicoesDoModelo({ kanban_transicoes: salvo }, "interno", keys)).toEqual(salvo);
  });

  it("COMPRADOS (revenda e importado) leem só a lista do Fluxo de Revenda; o interno lê só a do Status do Kanban", () => {
    const tc = { kanban_transicoes: { prova: ["aprovado"] }, revenda_kanban_transicoes: { prova: ["corte"] } };
    expect(transicoesDoModelo(tc, "revenda", keys)).toEqual({ prova: ["corte"] });
    expect(transicoesDoModelo(tc, "importado", keys)).toEqual({ prova: ["corte"] });
    expect(transicoesDoModelo(tc, "interno", keys)).toEqual({ prova: ["aprovado"] });
  });

  it("AUDITORIA: o nome do campo que o Manual cita é o que a tela de Auditoria mostra", () => {
    expect(rotuloColuna("kanban_transicoes")).toBe("Pode ir para (kanban)");
    expect(rotuloColuna("revenda_kanban_transicoes")).toMatch(/pode ir para/);
  });
});

describe("Manual: o texto novo do corvo é simples (sem travessão, sem jargão, frases curtas)", () => {
  /** Tudo o que esta frente escreveu: a seção do corvo e, em cada tela, a frase nova e o verbete da parte das fases. */
  const novos = (): Array<[string, string]> => [
    ["seção do corvo", txtCorvo()],
    ...TELAS_FASES.flatMap(([pageKey, nome]): Array<[string, string]> => [
      [`${nome}: frase nova das fases`, linhas([secao(pageKey, "fases-kanban")!.intro![1]]).join("\n")],
      [`${nome}: verbete 'pode ir para'`, txtVerbete(pageKey, "fases-kanban", "pode_ir_para")],
    ]),
  ];

  it("sem travessão (— ou –)", () => {
    for (const [onde, t] of novos()) expect(t, onde).not.toMatch(TRAVESSAO);
  });

  it("sem termo de programação", () => {
    for (const [onde, t] of novos()) expect(t, onde).not.toMatch(JARGAO);
  });

  it(`nenhuma frase passa de ${MAX_PALAVRAS_POR_FRASE} palavras`, () => {
    for (const [onde, t] of novos()) {
      for (const f of frases(t)) expect(f.split(/\s+/).length, `${onde}: “${f}”`).toBeLessThanOrEqual(MAX_PALAVRAS_POR_FRASE);
    }
  });
});
