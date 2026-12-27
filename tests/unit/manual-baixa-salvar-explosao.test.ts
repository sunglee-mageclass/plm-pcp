// Manual × "Salvar a Explosão depois de enviada refaz a baixa" (Deploy B, Task 4; plano docs/superpowers/plans/2026-12-18-baixa-salvar-explosao-enviada.md).
// O texto do Manual descreve o que as telas e o servidor FAZEM de verdade, conferido no código (ExplosaoDetail, explosao-baixa, explosao, erro-mensagem) e na migration 700000:
//  · Explosão › Como usar: "Salvar depois de enviado" (quando pergunta, o que a janela mostra, o que acontece ao confirmar e ao cancelar), "O que a janela confere antes de salvar",
//    "Reenviar para PCP" e "Onde fica o registro da mudança" (a Auditoria: quem, quando, antes e depois); "Vazio, 0 e conferido" ganha o escopo (antes e depois do envio) e a regra do tecido (vazio vale 0);
//  · Explosão › Situação: "Baixa diferente da metragem" (o aviso, o Reenviar que acerta, nada é corrigido sozinho, produtos antigos);
//  · Estoque de Tecido, de Aviamento e de Insumo: de onde vem a baixa e que ela é refeita (tecido) ou acompanha o número informado (aviamento e insumo).
// NÃO existe página da Auditoria no Manual desta branch (a Auditoria nova traz a dela, Task 9 da frente): o registro fica descrito na página da Explosão.
// Não promete o que não foi construído: o aviso "o saldo não cobre" NÃO sai antes de confirmar (só o resultado, depois de salvar).
// Padrão de `manual-loss-geral.test.ts` / `manual-lacrado-trava-grade.test.ts`: ajudantes por verbete, guarda de jargão, parágrafo curto, sem travessão e "o Manual × as telas".
// Quem lê é a equipe da confecção: português simples, sem nome de função, tabela ou migration.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { conteudoDaTela } from "@/lib/manual/tipos-conteudo";
import type { Bloco } from "@/components/shared/manual/tipos";
import { ROTULO_BAIXA_DIFERENTE, linhasBaixaDiferente, temBaixaDiferente } from "@/lib/explosao";
import { avisosDaSituacao, mudancaDeEstoque, resumoConfirmacao, ROTULO_VERBO_BAIXA, valorDoRegistroDaBaixa } from "@/lib/explosao-baixa";
import { textoFaltamConferir } from "@/lib/explosao-conferencia";
import {
  TEXTO_AUDITORIA_OBRIGATORIA,
  TEXTO_CONEXAO_AO_CONFIRMAR_BAIXA,
  TEXTO_EXPLOSAO_MUDA_BAIXA,
  TEXTO_EXPLOSAO_REV_OBRIGATORIA,
} from "@/lib/erro-mensagem";

const EXP = "producao_explosao";
const OC_TEC = "entrada_oc_tecido";
const AVI = "entrada_oc_aviamento";
const INS = "entrada_oc_insumo";

const secao = (pageKey: string, id: string) => conteudoDaTela(pageKey).find((s) => s.id === id);
const verbete = (pageKey: string, secaoId: string, campo: string) => secao(pageKey, secaoId)?.campos?.find((c) => c.campo === campo);
const textosDe = (blocos: Bloco[]): string[] => {
  const out: string[] = [];
  for (const b of blocos) {
    if (b.tipo === "p") out.push(b.texto);
    else if (b.tipo === "lista" || b.tipo === "passos") out.push(...b.itens);
  }
  return out;
};
const ajuda = (pageKey: string, secaoId: string, campo: string): string => {
  const v = verbete(pageKey, secaoId, campo);
  expect(v, `${pageKey} › ${secaoId} › ${campo}`).toBeTruthy();
  return textosDe(v!.ajuda).join("\n");
};

// Os verbetes que esta frente escreve ou reescreve: a guarda de jargão, de frase curta e de travessão vale para TODOS.
const VERBETES: Array<[string, string, string]> = [
  [EXP, "como-usar", "conferencia"],
  [EXP, "como-usar", "salvar_enviado"],
  [EXP, "como-usar", "janela_confere"],
  [EXP, "como-usar", "reenviar"],
  [EXP, "como-usar", "registro_baixa"],
  [EXP, "situacao", "baixa_diferente"],
  [EXP, "separar-enviar", "metragem"],
  [OC_TEC, "estoque", "baixa_corte"],
  [AVI, "estoque", "fisico"],
  [INS, "estoque", "baixa_explosao"],
];
// Os verbetes NOVOS (a citação entre aspas de cada um tem de existir na tela).
const NOVOS = VERBETES.filter(([p, s, c]) => !(p === EXP && s === "como-usar" && c === "conferencia") && !(p === EXP && s === "separar-enviar") && !(p === AVI));

const lerTela = (rel: string) => readFileSync(fileURLToPath(new URL("../../" + rel, import.meta.url)), "utf8");
const DETAIL = lerTela("src/components/producao/explosao/ExplosaoDetail.tsx");
// A condição do botão de confirmar o Salvar: situação lida, nenhuma linha vazia, algo a separar E (mudou a baixa OU só a grade do card difere, E2). O `||` fica DENTRO dos parênteses: sem eles
// ele furaria as 3 conferências (situação lida, nada vazio, "Nada a separar").
const FORMULA_SALVAR_PODE_CONFIRMAR = /const salvarPodeConfirmar = situacaoPronta && baixaFaltam\.length === 0 && !nadaASeparar && \(baixaBlocos\.length > 0 \|\| explosaoGradeDifere\);/;
// O que o usuário LÊ na tela e no aviso: o corpo das telas e os textos que elas importam.
const CORPUS = [
  DETAIL,
  lerTela("src/components/producao/explosao/ExplosaoAviamentosSection.tsx"),
  lerTela("src/components/producao/explosao/ExplosaoInsumosSection.tsx"),
  lerTela("src/components/producao/explosao/BotoesUsarPlanejada.tsx"),
  lerTela("src/components/producao/explosao/SituacaoChip.tsx"),
  lerTela("src/components/producao/explosao/BaixaDiferenteChip.tsx"),
  lerTela("src/lib/explosao-baixa.ts"),
  lerTela("src/lib/explosao.ts"),
  lerTela("src/lib/erro-mensagem.ts"),
  lerTela("src/lib/estoque-extrato.ts"),
  lerTela("src/routes/_authenticated/admin/auditoria.tsx"),
].join("\n");

describe("Manual × baixa ao salvar a Explosão: os verbetes existem, nos lugares certos", () => {
  it("Explosão › Como usar ganha 'Salvar depois de enviado', 'O que a janela confere antes de salvar', 'Reenviar para PCP' e 'Onde fica o registro da mudança' (depois de 'reprocessar')", () => {
    const chaves = (secao(EXP, "como-usar")?.campos ?? []).map((c) => c.campo);
    for (const c of ["salvar_enviado", "janela_confere", "reenviar", "registro_baixa"]) expect(chaves, c).toContain(c);
    expect(chaves.indexOf("salvar_enviado")).toBeGreaterThan(chaves.indexOf("reprocessar"));
    expect(verbete(EXP, "como-usar", "salvar_enviado")?.rotulo).toBe("Salvar depois de enviado");
    expect(verbete(EXP, "como-usar", "janela_confere")?.rotulo).toBe("O que a janela confere antes de salvar");
    expect(verbete(EXP, "como-usar", "reenviar")?.rotulo).toBe("Reenviar para PCP");
    expect(verbete(EXP, "como-usar", "registro_baixa")?.rotulo).toBe("Onde fica o registro da mudança");
  });

  it("os passos do 'enviar-corte' seguem os mesmos (o 1º bloco 'passos' não foi tocado)", () => {
    const v = verbete(EXP, "como-usar", "enviar-corte");
    const passos = v!.ajuda.find((x) => x.tipo === "passos") as { itens: string[] };
    expect(passos.itens).toHaveLength(6);
    expect(passos.itens[4]).toMatch(/Clique em “Enviar para PCP”/);
  });

  it("Explosão › Situação ganha 'Baixa diferente da metragem', com o rótulo da tela", () => {
    const v = verbete(EXP, "situacao", "baixa_diferente");
    expect(v?.rotulo).toBe(ROTULO_BAIXA_DIFERENTE);
    expect(v?.quando).toBe("só produto já enviado");
  });

  it("Estoque: tecido ganha 'De onde vem a baixa do corte'; insumo ganha 'De onde vem a baixa da Explosão'; aviamento segue com os 3 campos de sempre", () => {
    const tec = (secao(OC_TEC, "estoque")?.campos ?? []).map((c) => c.campo);
    expect(tec.slice(0, 2)).toEqual(["fisico", "baixa_corte"]);
    expect(tec).toContain("reservado");
    expect(tec).toContain("previsto");
    expect(tec).toContain("historico");
    expect(((secao(INS, "estoque")?.campos ?? []).map((c) => c.campo))).toEqual(["baixa_explosao"]);
    // `manual-loss-geral.test.ts` exige exatamente estes 3 e nenhuma palavra "insumo" na seção do aviamento
    expect((secao(AVI, "estoque")?.campos ?? []).map((c) => c.campo)).toEqual(["fisico", "reservado", "previsto"]);
    expect(JSON.stringify(secao(AVI, "estoque"))).not.toMatch(/insumo/i);
  });
});

describe("Manual × baixa ao salvar a Explosão: Salvar depois de enviado", () => {
  const a = () => ajuda(EXP, "como-usar", "salvar_enviado");

  it("o botão: 'Editar', depois 'Salvar'; depois do envio não é 'Salvar rascunho' (esse é o nome antes do envio) porque agora pode mexer no estoque; só quem pode editar salva (os mesmos rótulos da tela)", () => {
    expect(a()).toMatch(/clique em “Editar”, mude os números e clique em “Salvar”/);
    expect(a()).toMatch(/Depois do envio o botão é “Salvar”, e não “Salvar rascunho” \(que é o nome antes do envio\)/);
    expect(a()).not.toMatch(/não se chama mais/); // ficaria falso para quem abre um produto ainda não enviado
    expect(a()).toMatch(/porque agora ele pode mexer no estoque/);
    expect(a()).toMatch(/Só quem pode editar a Explosão consegue salvar ou reenviar; quem só pode ler vê a tela, sem mudar nada/);
    expect(DETAIL).toMatch(/const somenteLeitura = useReadOnly\(\)/);
    // a tela: produto enviado = "Salvar"; não enviado = "Salvar rascunho"
    expect(DETAIL).toContain('jaEnviado ? "Salvar" : "Salvar rascunho"');
    expect(DETAIL).toContain('aria-label="Editar"');
  });

  it("quando pergunta: só o que mexe no estoque (metragem por cor, 'A separar/enviar' de aviamento e de insumo); sem isso, salva como sempre, sem pergunta, sem refazer, sem registro", () => {
    expect(a()).toMatch(/a metragem de cada cor de tecido, o “A separar\/enviar” de cada aviamento e o “A separar\/enviar” de cada insumo/);
    expect(a()).toMatch(/Se nada disso mudou, o Salvar funciona como sempre: não pergunta nada, não mexe no estoque e não grava registro de baixa/);
  });

  it("o que a janela mostra: 'Isto muda a baixa de estoque', só o que mudou, por bloco, 'de … para …', vazio escrito 'vazio' e a nota do tecido (a mesma da tela)", () => {
    expect(DETAIL).toContain("Isto muda a baixa de estoque");
    expect(a()).toMatch(/abre a janela “Isto muda a baixa de estoque”/);
    expect(a()).toMatch(/só o que mudou, em blocos \(Tecido, Aviamentos e Insumos\)/);
    expect(a()).toMatch(/linhas “de … para …”/);
    expect(a()).toMatch(/Quantidade vazia aparece escrita como “vazio”/);
    // os blocos e a nota saem da MESMA função que monta a janela
    const m = mudancaDeEstoque(
      { tecido: [{ chave: "t", rotulo: "Linho", valor: 1 }], aviamentos: [{ chave: "a", rotulo: "Botão", valor: 1 }], insumos: [{ chave: "i", rotulo: "Etiqueta", valor: null }] },
      { tecido: { t: 2 }, aviamentos: { a: 2 }, insumos: { i: 3 } },
    );
    const blocos = resumoConfirmacao(m);
    expect(blocos.map((b) => b.titulo)).toEqual(["Tecido", "Aviamentos", "Insumos"]);
    expect(blocos[0].nota).toBe("A baixa de tecido será refeita.");
    expect(a()).toContain(`“${blocos[0].nota}”`);
    expect(blocos[2].linhas[0]).toBe("Etiqueta — de vazio para 3");
  });

  it("ao confirmar: 'Salvar e mudar a baixa', a baixa de tecido é refeita do zero SEMPRE (até quando só aviamento ou insumo mudou), não soma, a tela continua aberta e bloqueada; a mensagem de sucesso é a da tela", () => {
    expect(DETAIL).toContain("Salvar e mudar a baixa");
    expect(DETAIL).toContain("Salvo — baixa de estoque refeita");
    expect(a()).toMatch(/clique em “Salvar e mudar a baixa”/);
    expect(a()).toMatch(/refaz a baixa de tecido do zero\. A baixa nova não soma com a anterior/);
    expect(a()).toMatch(/Isso acontece sempre, até quando só um aviamento ou um insumo mudou/);
    expect(a()).toMatch(/A tela continua aberta, mas os campos voltam a ficar bloqueados\. Para mudar de novo, clique em “Editar”/);
    expect(a()).toMatch(/“baixa de estoque refeita”/);
    // o que a tela faz de fato (T2): o Salvar com sucesso trava a edição de novo (o lápis "Editar" reabre)...
    const ini = DETAIL.indexOf("const salvarMut = useMutation");
    const fim = DETAIL.indexOf("setEditing(false)", ini);
    expect(ini).toBeGreaterThan(-1);
    expect(fim).toBeGreaterThan(ini);
    const meio = DETAIL.slice(ini, fim);
    expect(meio).toMatch(/onSuccess/);
    expect(meio.match(/useMutation\(/g)).toHaveLength(1); // o setEditing(false) é do onSuccess do Salvar, não de outra mutação
    // ...e a confirmação (mutate(true)) existe num lugar só: o botão da janela, que só aparece com `salvarPodeConfirmar`
    // (mudou algo, nada vazio, situação lida): NÃO exige bloco de tecido, por isso um Salvar só de aviamento também refaz o tecido.
    // O botão chama UM manipulador (`handleConfirmarSalvar`) com DOIS ramos (card interno: confirma na hora; card comprado, Deploy E parte d: SEMPRE relê o card e só então manda): são 2 chamadas, as duas dentro
    // do manipulador e nenhuma fora dele (a confirmação não ganha caminho paralelo).
    expect(DETAIL.match(/\{salvarPodeConfirmar && \(/g)).toHaveLength(1);
    const abreBotao = DETAIL.indexOf("{salvarPodeConfirmar && (");
    const fechaBotao = DETAIL.indexOf("</AlertDialogAction>", abreBotao);
    expect(fechaBotao).toBeGreaterThan(abreBotao);
    const botao = DETAIL.slice(abreBotao, fechaBotao);
    expect(botao.match(/<AlertDialogAction/g)).toHaveLength(1);
    expect(botao).toMatch(/onClick=\{handleConfirmarSalvar\}/);
    const iniH = DETAIL.indexOf("const handleConfirmarSalvar = ");
    const fimH = DETAIL.indexOf("// Capa pela hierarquia do dono", iniH);
    expect(iniH).toBeGreaterThan(-1);
    expect(fimH).toBeGreaterThan(iniH);
    const manip = DETAIL.slice(iniH, fimH);
    const CONFIRMA = /salvarMut\.mutate(?:Async)?\(\s*true\b/g; // qualquer forma de confirmar (mutate/mutateAsync com `true`)
    expect(DETAIL.match(CONFIRMA)).toHaveLength(2);
    expect(manip.match(CONFIRMA)).toHaveLength(2); // as 2 estão DENTRO do manipulador do botão: nenhuma fora de `salvarPodeConfirmar`
    // 2º clique da mesma confirmação (releitura no ar) ou outro Salvar em curso: `preventDefault` ANTES de sair, senão o Radix fecha a janela sozinho e a releitura do 1º clique descarta o Salvar em silêncio (re-revisão (d) · I-B)
    expect(manip).toMatch(/^[^\n]*\n(?:\s*\/\/[^\n]*\n)*\s*if \(enviandoRef\.current \|\| salvandoRef\.current\) \{ ev\.preventDefault\(\); return; \}/);
    // ramo 1 (card interno, sem grade de produto a conferir): fecha a janela, confirma e sai
    expect(manip).toMatch(/if \(!origemComprada\) \{\s*setConfirmEnviarOpen\(false\);\s*salvarMut\.mutate\(true\);\s*return;\s*\}/);
    // ramo 2 (comprado): SEMPRE relê (a leitura não fica atrás de "a tela viu diferença"); depois da releitura, janela fechada (Cancelar/Esc) = nada é mandado; card que mudou ou leitura que falhou = nada é mandado; só então confirma
    const iRele = manip.indexOf("await relerGradeCard()");
    const iFechada = manip.indexOf("confirmacaoSeqRef.current !== minhaConfirmacao");
    const iMudou = manip.indexOf("chaveDaGrade(lida.card) !== mostrada");
    const iUltima = manip.lastIndexOf("salvarMut.mutate(true)");
    expect(iRele).toBeGreaterThan(-1);
    expect(manip.slice(0, iRele)).not.toMatch(/if \(!?explosaoGradeDifere\)/);
    expect(iFechada).toBeGreaterThan(iRele);
    expect(iMudou).toBeGreaterThan(iFechada);
    expect(iUltima).toBeGreaterThan(iMudou);
    // o número da janela do clique é guardado ANTES da espera, e a guarda sai sem mandar quando ele mudou (fechou OU abriu outra janela); um `finally` solta o Salvar (senão ficaria travado) quando nada foi mandado e só solta o envio se ainda é desta confirmação
    expect(manip.indexOf("const minhaConfirmacao = confirmacaoSeqRef.current;")).toBeGreaterThan(-1);
    expect(manip.indexOf("const minhaConfirmacao = confirmacaoSeqRef.current;")).toBeLessThan(iRele);
    expect(manip.slice(iFechada, iFechada + 120)).toMatch(/confirmacaoSeqRef\.current !== minhaConfirmacao \|\| !vivoRef\.current\) return;/);
    expect(manip).toMatch(/finally \{[^}]*if \(!mandou\) \{\s*salvandoRef\.current = false;\s*if \(donoDasTravasRef\.current === minhaConfirmacao\) enviandoRef\.current = false;/);
    expect(manip.slice(iMudou, iUltima)).toMatch(/return;/);
    expect(manip.slice(iUltima - 40, iUltima)).toMatch(/setConfirmEnviarOpen\(false\);\s*$/); // `mandou = true` e a janela fecham logo antes de mandar
    expect(manip.slice(iMudou, iUltima)).toMatch(/mandou = true;/);
    expect(DETAIL).toMatch(/if \(aberta !== janelaAbertaRef\.current\) confirmacaoSeqRef\.current \+= 1;/); // o número sobe a cada abrir e a cada fechar
    // o Reenviar não abre outra janela com um Salvar no ar (esperando a releitura ou gravando)
    expect(DETAIL).toMatch(/const handleEnviar = \(\) => \{\s*(?:\/\/[^\n]*\n\s*)*if \(checandoEnvioRef\.current \|\| envioNoArRef\.current \|\| salvandoRef\.current\) return;/);
    expect(DETAIL).toMatch(FORMULA_SALVAR_PODE_CONFIRMAR);
    // a grade diferente só abre o botão com a situação lida (ela entra na fórmula pelo `||`, DENTRO dos parênteses: as 3 conferências continuam valendo)
    expect(DETAIL).toMatch(/const gradeCardPronta = !!gradeCard && situacaoLida && !!situacaoProduto/);
    expect(DETAIL).toMatch(/const explosaoGradeDifere = jaEnviado && origemComprada && gradeCardPronta/);
    // sem a metragem mexida a janela só traz o bloco do aviamento: sem a nota do tecido
    const soAviamento = resumoConfirmacao(mudancaDeEstoque(
      { tecido: [{ chave: "t", rotulo: "Linho", valor: 10 }], aviamentos: [{ chave: "a", rotulo: "Botão", valor: 100 }], insumos: [] },
      { tecido: { t: 10 }, aviamentos: { a: 90 } },
    ));
    expect(soAviamento.map((b) => b.titulo)).toEqual(["Aviamentos"]);
    expect(soAviamento.some((b) => b.nota)).toBe(false);
    expect(ajuda(EXP, "como-usar", "salvar_enviado")).toMatch(/Sem esse bloco a baixa de tecido também é refeita/);
  });

  it("falta de saldo: baixa o que há, anota a falta, a mensagem é a da tela, o aviso SÓ vem depois de salvar (não existe aviso antes de confirmar) e a falta é recalculada", () => {
    expect(DETAIL).toContain("Salvo, mas faltou estoque");
    expect(DETAIL).toMatch(/faltaram \$\{/);
    expect(a()).toMatch(/baixa o que há e anota a falta, como no envio/);
    expect(a()).toMatch(/“Salvo, mas faltou estoque” e quanto faltou de cada cor/);
    expect(a()).toMatch(/Esse aviso só aparece depois de salvar/);
    expect(a()).not.toMatch(/avisa antes|antes de confirmar, a janela avisa/i);
    expect(a()).toMatch(/some se agora há tecido, diminui se a metragem diminuiu e aumenta se ela aumentou/);
  });

  it("ao cancelar: nada é salvo, o estoque não muda e o que foi digitado continua na tela", () => {
    expect(DETAIL).toContain("<AlertDialogCancel>Cancelar</AlertDialogCancel>");
    expect(a()).toMatch(/Se clicar em “Cancelar”, nada é salvo e o estoque não muda\. O que você digitou continua na tela/);
  });

  it("a recusa do servidor: a frase da tela entre aspas, 'nada é salvo' e 'salve de novo'; tela desatualizada e conexão que caiu também usam as frases da tela", () => {
    expect(a()).toContain(`“${TEXTO_EXPLOSAO_MUDA_BAIXA}”`);
    expect(TEXTO_EXPLOSAO_MUDA_BAIXA).toBe("Esta Explosão já foi enviada e a mudança altera a baixa de estoque. Salve de novo para confirmar.");
    expect(a()).toMatch(/Nada é salvo\. Salve de novo e a janela mostra os números atuais/);
    expect(a()).toMatch(/Se a tela não percebeu que o Salvar muda a baixa/);
    expect(a()).not.toMatch(/porque outra pessoa mexeu/); // esse caso é o do aviso “Alguém salvou…”, não o desta mensagem
    // duas pessoas: a versão do produto mudou, a tela mostra o aviso de conflito e nada é salvo (o servidor recusa antes de qualquer conta)
    expect(DETAIL).toContain("Alguém salvou esta Explosão agora");
    expect(a()).toContain("“Alguém salvou esta Explosão agora”");
    expect(a()).toMatch(/Confira os itens em conflito e salve de novo\. Se duas pessoas confirmam ao mesmo tempo, só a primeira é salva e a baixa é refeita uma vez só/);
    expect(TEXTO_EXPLOSAO_REV_OBRIGATORIA).toMatch(/^Esta tela está desatualizada/);
    expect(a()).toMatch(/“Esta tela está desatualizada”, recarregue a página e salve de novo/);
    expect(TEXTO_CONEXAO_AO_CONFIRMAR_BAIXA).toMatch(/^A conexão caiu na hora de salvar/);
    expect(a()).toMatch(/“A conexão caiu na hora de salvar”, a mudança pode ter sido salva/);
  });
});

describe("Manual × baixa ao salvar a Explosão: o que a janela confere antes de salvar", () => {
  const a = () => ajuda(EXP, "como-usar", "janela_confere");

  it("os 4 avisos de quem já passou do corte são EXATAMENTE as frases da tela, em destaque, e não impedem de salvar", () => {
    const frases = avisosDaSituacao({ servico: true, cqPre: true, cqPos: true, lancado: true });
    expect(frases).toHaveLength(4);
    for (const f of frases) expect(a(), f).toContain(`“${f}”`.replace(/\.”$/, ".”"));
    expect(a()).toMatch(/aviso em destaque/);
    expect(a()).toMatch(/O aviso não impede de salvar/);
    expect(verbete(EXP, "como-usar", "janela_confere")!.ajuda.some((b) => b.tipo === "lista")).toBe(true); // os 4 avisos em lista, não numa frase só
  });

  it("no Reenviar valem os mesmos avisos e, se não for possível conferir, dá para reenviar mesmo assim (a tela do Reenviar não trava)", () => {
    expect(a()).toMatch(/No Reenviar valem os mesmos avisos\. Se não for possível conferir, dá para reenviar mesmo assim/);
    expect(DETAIL).toContain("Você pode reenviar mesmo assim");
    expect(DETAIL.match(/<AvisosDaSituacao /g)!.length).toBeGreaterThanOrEqual(2); // a janela do Salvar e a do Reenviar
  });

  it("enquanto confere diz 'Conferindo…'; se não conseguir conferir, o botão de confirmar não aparece (a tela trava assim)", () => {
    expect(DETAIL).toContain("Conferindo se este produto já passou do corte…");
    expect(DETAIL).toContain("Não foi possível conferir se este produto já passou do corte");
    expect(a()).toMatch(/“Conferindo se este produto já passou do corte…”/);
    expect(a()).toMatch(/“Não foi possível conferir se este produto já passou do corte” e o botão de confirmar não aparece/);
    // salvarPodeConfirmar exige a leitura da situação pronta
    expect(DETAIL).toMatch(FORMULA_SALVAR_PODE_CONFIRMAR);
  });

  it("linha vazia: 'Falta conferir 1 linha' / 'Faltam conferir 3 linhas' (a função da tela), vale até para a linha que ninguém tocou, o botão some e a saída é digitar (0 se não vai) ou 'Usar planejada'", () => {
    expect(textoFaltamConferir(1)).toBe("Falta conferir 1 linha");
    expect(textoFaltamConferir(3)).toBe("Faltam conferir 3 linhas");
    expect(a()).toMatch(/“Falta conferir 1 linha” \(ou “Faltam conferir 3 linhas”\)/);
    expect(a()).toMatch(/mesmo uma que você nem tocou/);
    expect(a()).toMatch(/O botão de confirmar não aparece/);
    expect(a()).toMatch(/digite a quantidade de cada uma \(0 se não vai\) ou use “Usar planejada”/);
    expect(DETAIL).toContain('Cancele, digite a quantidade de cada uma (0 se não vai) ou use "Usar planejada", e salve de novo.');
  });

  it("com a tela travada a linha vazia aparece 'falta conferir'; tudo em 0 mostra 'Nada a separar' e não deixa confirmar; revenda é a exceção", () => {
    expect(a()).toMatch(/Enquanto você não clica em “Editar”, a linha vazia aparece marcada como “falta conferir”/);
    expect(lerTela("src/components/producao/explosao/ExplosaoAviamentosSection.tsx")).toContain("— falta conferir");
    expect(lerTela("src/components/producao/explosao/ExplosaoInsumosSection.tsx")).toContain("— falta conferir");
    expect(a()).toMatch(/todos em 0, a janela mostra “Nada a separar” e também não deixa confirmar\. Produto de revenda é a exceção/);
    expect(DETAIL).toContain("const nadaASeparar = !ehRevenda &&");
  });
});

describe("Manual × baixa ao salvar a Explosão: Reenviar para PCP e Baixa diferente da metragem", () => {
  it("Reenviar: refaz a baixa de tecido com a metragem salva, sem somar; com mudança não salva a janela mostra o de-para; exige tudo informado", () => {
    const a = ajuda(EXP, "como-usar", "reenviar");
    expect(DETAIL).toContain("Mudanças que ainda não foram salvas e que este envio também grava:");
    expect(DETAIL).toContain('{jaEnviado ? "Reenviar" : "Enviar"} para PCP');
    expect(a).toMatch(/o botão do envio vira “Reenviar para PCP”/);
    expect(a).toMatch(/refeita com a metragem da tela\. Se você não mexeu em nada, é a que está salva\. Ela é refeita, não somada/);
    expect(a).toContain("“Mudanças que ainda não foram salvas e que este envio também grava:”");
    expect(a).toMatch(/também exige tudo informado: com linha vazia, a janela lista as que faltam e o botão não aparece/);
  });

  it("Baixa diferente: o rótulo e a linha da faixa são os da tela; nada é corrigido sozinho; o Reenviar acerta; produtos antigos podem ter o aviso; leitor vê sem o botão", () => {
    const a = ajuda(EXP, "situacao", "baixa_diferente");
    const linhas = linhasBaixaDiferente({
      cad_id: "c", modelo_id: "m",
      cores: [{ variante: "Preto", variante_tecido_id: "v1", enviada: 100, baixada: 80, falta: 10, diferenca: 10 }],
    });
    expect(linhas[0].texto).toBe("Preto: metragem 100 m, baixada 80 m, falta 10 m");
    expect(a).toContain(`“${linhas[0].texto}”`);
    expect(a).toMatch(/Aparece na lista, ao lado da situação do produto, e no alto do produto aberto/);
    expect(a).toMatch(/O aviso só aparece com diferença de 0,01 m ou mais/);
    expect(a).toMatch(/enviados antes desta regra, logo no primeiro dia/);
    expect(a).toMatch(/antes, salvar a Explosão mudava a metragem sem refazer a baixa/);
    expect(a).toMatch(/se o Sheet do produto for salvo a partir de uma tela que ficou aberta antes da mudança: ela devolve a metragem antiga/);
    expect(a).not.toMatch(/mudada por outro caminho/);
    // A6: o banco completa sozinho a falta quando o tecido chega (verbete “Completar um corte…”); o que NÃO é corrigido sozinho é esta diferença
    expect(a).toMatch(/O sistema não corrige esta diferença sozinho\./);
    expect(a).not.toMatch(/A baixa só muda quando alguém decide/);
    expect(ajuda(EXP, "como-usar", "reprocessar")).toMatch(/o sistema completa a baixa sozinho/);
    expect(ajuda(EXP, "situacao", "faltou_estoque")).toMatch(/no último envio, ou no último Salvar que mudou a baixa, faltou tecido/);
    // o limite de 0,01 m do texto é o do código (`corDifere`, não exportada: vê-se pelo que `temBaixaDiferente`/`linhasBaixaDiferente` aceitam)
    const cor = (diferenca: number) => ({ cad_id: "c", modelo_id: "m", cores: [{ variante: "Preto", variante_tecido_id: "v1", enviada: 100, baixada: 100 - diferenca, falta: 0, diferenca }] });
    expect(temBaixaDiferente(cor(0.004))).toBe(false);
    expect(temBaixaDiferente(cor(0.005))).toBe(true);
    expect(temBaixaDiferente(cor(0.01))).toBe(true);
    expect(temBaixaDiferente(cor(-0.01))).toBe(true);
    expect(linhasBaixaDiferente(cor(0.004))).toHaveLength(0);
    expect(a).toMatch(/clique em “Reenviar para PCP” na faixa: a baixa de tecido é refeita com essa metragem, sem somar, e fica registrada na Auditoria/);
    expect(a).toMatch(/Quem só pode ler vê o aviso e a faixa, mas sem o botão/);
    expect(a).toMatch(/Se a conferência falhar, o aviso não aparece e a tela não mostra erro/);
    // a tela: a faixa só tem o botão para quem edita; o chip existe na lista e no cabeçalho
    expect(DETAIL).toMatch(/\{!somenteLeitura && \(\s*<Button[^>]*onClick=\{handleEnviar\}/);
    expect(DETAIL).toContain("{baixaDif && <BaixaDiferenteChip />}");
    expect(lerTela("src/routes/_authenticated/entrada-saida.explosao.index.tsx")).toContain("<BaixaDiferenteChip />");
  });
});

describe("Manual × baixa ao salvar a Explosão: a Auditoria (quem, quando, antes e depois)", () => {
  const a = () => ajuda(EXP, "como-usar", "registro_baixa");

  it("os 2 verbos são os do código; cada Salvar confirmado fica como 'Alterou a baixa de estoque' e o Reenviar sem mudança como 'Refez a baixa de estoque'", () => {
    expect(ROTULO_VERBO_BAIXA.alterou_baixa).toBe("Alterou a baixa de estoque");
    expect(ROTULO_VERBO_BAIXA.refez_baixa).toBe("Refez a baixa de estoque");
    expect(a()).toContain(`“${ROTULO_VERBO_BAIXA.alterou_baixa}”`);
    expect(a()).toContain(`“${ROTULO_VERBO_BAIXA.refez_baixa}”`);
    expect(a()).toMatch(/quem fez, quando e, em cada linha, o valor de antes e o de depois/);
    expect(a()).toMatch(/Um Reenviar em que nenhum número mudou fica como/);
  });

  it("as linhas: tecido por cor (enviado, baixado, faltou), aviamento 'a separar', insumo 'a enviar'; vazio aparece 'vazio' e 0 aparece 0; vai junto a situação do produto", () => {
    expect(valorDoRegistroDaBaixa("Botão · Preto — a separar", null)).toBe("vazio");
    expect(valorDoRegistroDaBaixa("Botão · Preto — a separar", 0)).toBe("0");
    expect(valorDoRegistroDaBaixa("Etiqueta · Azul — a enviar", null)).toBe("vazio");
    expect(a()).toMatch(/Só entram as linhas que mudaram\. No tecido, cada linha é de uma cor e mostra o que estava enviado, o que foi baixado ou o que faltou, de antes e de depois/);
    expect(a()).toMatch(/Esse registro pode não trazer nenhuma linha/);
    expect(a()).not.toMatch(/quanto estava enviado, quanto foi baixado e quanto faltou/); // o registro NÃO traz as 3 linhas sempre
    expect(a()).toMatch(/o “a separar” ou o “a enviar”/);
    expect(a()).toMatch(/Vazio aparece como “vazio”, e 0 aparece como 0/);
    expect(a()).toMatch(/Se o produto já tem serviço lançado, CQ confirmado ou já foi lançado, isso também fica no registro/);
  });

  it("como achar (área 'Explosão', que existe na lista da tela) e o que acontece se o registro falhar: nada muda, com a frase da tela", () => {
    expect(a()).toMatch(/escolha a área “Explosão” na Auditoria/);
    expect(lerTela("src/lib/auditoria/areas.ts")).toMatch(/["'`]Explosão["'`]/);
    expect(lerTela("src/components/auditoria/AuditoriaFiltros.tsx")).toMatch(/Área/);
    expect(TEXTO_AUDITORIA_OBRIGATORIA).toBe("Esta ação não foi feita porque não foi possível registrá-la na Auditoria. Tente de novo; se continuar, avise o suporte.");
    expect(a()).toMatch(/Se o registro não puder ser gravado, o Salvar é recusado, a baixa não muda/);
    expect(a()).toContain("“Esta ação não foi feita porque não foi possível registrá-la na Auditoria.”");
  });
});

describe("Manual × baixa ao salvar a Explosão: vazio × 0 (aviamento e insumo × metragem do tecido)", () => {
  const a = () => ajuda(EXP, "como-usar", "conferencia");

  it("segue dizendo: vazio = ninguém conferiu, 0 = conferi e não vai; o Salvar aceita vazio ANTES do envio e só o envio exige tudo (agora com o escopo e a ponte para o Salvar depois de enviado)", () => {
    expect(a()).toMatch(/Vazio quer dizer que ninguém conferiu/);
    expect(a()).toMatch(/0 quer dizer “conferi e não vai”/);
    expect(a()).toMatch(/Antes do envio, dá para salvar com linhas vazias e voltar depois/);
    expect(a()).not.toMatch(/(^|\n)Dá para salvar com linhas vazias/); // a frase velha, sem o escopo, ficou falsa depois do envio
    expect(a()).toMatch(/Só o envio para o PCP exige tudo informado/);
    expect(a()).toMatch(/Depois do envio, o Salvar que muda a baixa exige o mesmo \(veja “Salvar depois de enviado”\)/);
    expect(a()).toMatch(/Depois do envio, uma mudança salva com confirmação também muda a baixa \(veja “Salvar depois de enviado”\)/);
    expect(a()).toMatch(/a mudança vai para a Auditoria, com quem fez e quando \(depois do envio, como “Alterou a baixa de estoque”\)/);
    expect(a()).toMatch(/não dá para trocar um número informado por vazio\. Se o item não vai mais, digite 0/);
  });

  it("na metragem do tecido, vazio vale 0: não conta como mudança e digitar 5 aparece na janela como 'de 0 m para 5 m'", () => {
    expect(a()).toMatch(/No tecido a regra é outra: metragem vazia vale 0/);
    expect(a()).toMatch(/um tecido sem metragem não conta como mudança ao salvar/);
    // a regra da tela (a mesma da janela): vazio gravado × 0 = sem mudança; 0 → 5 = "de 0 m para 5 m"
    const base = { tecido: [{ chave: "t", rotulo: "Linho", valor: null }], aviamentos: [], insumos: [] };
    expect(resumoConfirmacao(mudancaDeEstoque(base, { tecido: { t: 0 } }))).toEqual([]);
    const linha = resumoConfirmacao(mudancaDeEstoque(base, { tecido: { t: 5 } }))[0].linhas[0];
    expect(linha).toBe("Linho — de 0 m para 5 m");
    expect(a()).toContain(`“${linha.split(" — ")[1]}”`);
    // e no aviamento e no insumo vazio continua diferente de 0
    expect(resumoConfirmacao(mudancaDeEstoque({ tecido: [], aviamentos: [{ chave: "a", rotulo: "Botão", valor: null }], insumos: [] }, { aviamentos: { a: 0 } }))[0].linhas[0]).toBe("Botão — de vazio para 0");
    expect(ajuda(EXP, "separar-enviar", "metragem")).toMatch(/não para a metragem: na metragem, vazio vale 0/);
  });

  it("segue valendo: cada mudança do 'A separar/enviar' vai para a Auditoria com quem fez e quando (o registro da baixa é o do verbete próprio)", () => {
    expect(a()).toMatch(/a mudança vai para a Auditoria, com quem fez e quando/);
  });
});

describe("Manual × baixa ao salvar a Explosão: Estoque (de onde vem cada baixa)", () => {
  it("Tecido: a baixa do corte vem da Explosão; é refeita do zero em todo Salvar confirmado (janela) e no Reenviar, mesmo quando só aviamento ou insumo mudou, sem somar; falta anotada; pode trocar a OC de origem; Histórico 'Corte (Explosão)'", () => {
    const a = ajuda(OC_TEC, "estoque", "baixa_corte");
    expect(a).toMatch(/A baixa de tecido do corte vem da Explosão\. Ela é feita quando o produto é enviado para o PCP/);
    expect(a).toMatch(/refeita do zero toda vez que alguém confirma a janela “Isto muda a baixa de estoque” ou clica em “Reenviar para PCP”/);
    expect(a).toMatch(/Vale também quando só um aviamento ou um insumo mudou/);
    expect(a).not.toMatch(/mudando a metragem/); // a frase velha dava a entender que só a metragem refaz o tecido
    expect(a).toMatch(/Ela não soma com a anterior: o físico não é descontado duas vezes/);
    expect(a).toMatch(/baixa o que há e anota a falta\. O produto aparece como “Faltou estoque” na Explosão/);
    expect(a).toMatch(/pode sair de outra OC que não a do primeiro envio/);
    expect(a).toMatch(/O total baixado segue a metragem\. Muda só de qual OC ele saiu/);
    expect(a).toMatch(/a linha “Corte \(Explosão\)” mostra a data da última vez em que a baixa foi feita ou refeita/);
    expect(a).toMatch(/Quem mudou a baixa fica na Auditoria/);
  });

  it("Aviamento: depois do envio o físico acompanha o número da Explosão (não é refeita do zero como o tecido); a mudança só é salva depois da janela e vai para a Auditoria; Histórico 'Ajuste depois do envio'", () => {
    const a = ajuda(AVI, "estoque", "fisico");
    expect(a).toMatch(/Depois do envio, o físico acompanha o número que está na Explosão/);
    expect(a).toMatch(/Se alguém muda o “A separar\/enviar” e salva, o físico muda junto/);
    expect(a).toMatch(/essa mudança só é salva depois da janela “Isto muda a baixa de estoque” e fica registrada na Auditoria/);
    expect(a).toMatch(/aparece como “Ajuste depois do envio”/);
  });

  it("Insumo: baixa o que foi informado em 'A separar/enviar' ao enviar (0 baixa 0, vazio não baixa; exceção de revenda/importado); depois do envio o físico acompanha o número; 'Ajuste depois do envio'", () => {
    const a = ajuda(INS, "estoque", "baixa_explosao");
    expect(a).toMatch(/baixa do estoque o que foi informado em “A separar\/enviar” na Explosão, quando o produto é enviado para o PCP/);
    expect(a).toMatch(/0 baixa 0, e linha vazia não baixa nada/);
    expect(a).toMatch(/insumo de revenda ou importado, que antes do envio sai pelas peças recebidas/);
    expect(a).toMatch(/Depois do envio, se alguém muda esse número e salva a Explosão, o físico muda junto/);
    expect(a).toMatch(/aparece como “Ajuste depois do envio”/);
  });
});

describe("Manual × baixa ao salvar a Explosão: cada frase entre aspas existe na tela (ou é um exemplo conhecido)", () => {
  // Citações que NÃO estão literais num arquivo de tela: exemplos montados por função (testados acima) e rótulos de linha que só o servidor escreve.
  const EXEMPLOS = new Set([
    "de … para …", // o jeito de escrever as linhas da janela ("Rótulo — de X para Y"), montado por `resumoConfirmacao`
    "Falta conferir 1 linha", "Faltam conferir 3 linhas", // `textoFaltamConferir(1)` e `(3)`
    "Preto: metragem 100 m, baixada 80 m, falta 10 m", // exemplo da faixa, montado por `linhasBaixaDiferente`
    "de 0 m para 5 m", // exemplo da janela, montado por `resumoConfirmacao`
    "a separar", "a enviar", // os finais das linhas do registro da baixa (`valorDoRegistroDaBaixa`)
    "Salvar depois de enviado", // o título do verbete (checado acima)
  ]);
  const citacoes = (t: string): string[] => [...t.matchAll(/“([^”]+)”/g)].map((m) => m[1]);
  // T1: uma citação curta (“Salvar”, “Editar”, “vazio”…) existiria em qualquer arquivo; por isso cada uma tem de bater com o LITERAL da tela, no arquivo certo.
  const LIMITE_CURTA = 16;
  const LITERAL_CURTO: Record<string, [string, string]> = {
    "Editar": ["src/components/producao/explosao/ExplosaoDetail.tsx", 'aria-label="Editar"'],
    "Salvar": ["src/components/producao/explosao/ExplosaoDetail.tsx", 'jaEnviado ? "Salvar"'],
    "Salvar rascunho": ["src/components/producao/explosao/ExplosaoDetail.tsx", '"Salvar rascunho"'],
    "Cancelar": ["src/components/producao/explosao/ExplosaoDetail.tsx", "<AlertDialogCancel>Cancelar</AlertDialogCancel>"],
    "vazio": ["src/lib/explosao-baixa.ts", 'return "vazio"'],
    "falta conferir": ["src/components/producao/explosao/ExplosaoAviamentosSection.tsx", "— falta conferir"],
    "Nada a separar": ["src/components/producao/explosao/ExplosaoDetail.tsx", "Nada a separar —"],
    "Faltou estoque": ["src/components/producao/explosao/SituacaoChip.tsx", "Faltou estoque"],
    "Usar planejada": ["src/components/producao/explosao/BotoesUsarPlanejada.tsx", "Usar planejada\n"], // o botão da linha (o de cima diz "… em tudo")
    "Explosão": ["src/lib/auditoria/areas.ts", '"Explosão"'],
  };
  const LITERAL_CURTO_EXTRA: Record<string, [string, string]> = {
    "falta conferir": ["src/components/producao/explosao/ExplosaoInsumosSection.tsx", "— falta conferir"],
  };
  for (const [pageKey, secaoId, campo] of NOVOS) {
    it(`${pageKey} › ${secaoId} › ${campo}`, () => {
      const faltam: string[] = [];
      for (const t of textosDe(verbete(pageKey, secaoId, campo)!.ajuda)) {
        for (const q of citacoes(t)) {
          if (EXEMPLOS.has(q)) continue;
          if (q.length < LIMITE_CURTA) {
            const regras = [LITERAL_CURTO[q], LITERAL_CURTO_EXTRA[q]].filter(Boolean) as [string, string][];
            if (regras.length === 0) faltam.push(`${q} (curta e sem literal da tela mapeado)`);
            for (const [arq, lit] of regras) if (!lerTela(arq).includes(lit)) faltam.push(`${q} (literal ${JSON.stringify(lit)} ausente em ${arq})`);
            continue;
          }
          if (!CORPUS.includes(q)) faltam.push(q);
        }
      }
      expect(faltam, `citado no Manual e ausente nas telas: ${faltam.join(" | ")}`).toEqual([]);
    });
  }
});

describe("Manual × baixa ao salvar a Explosão: nenhum jargão, parágrafos curtos, sem travessão", () => {
  const JARGAO = [
    "BOM", "NULL", "null", "chave", "migration", "deploy", "RPC", "SQL", "md5", "jsonb", "banco", "tabela", "coluna gravada", "fmt",
    "explosao_", "auditoria_obrigatoria", "rev_base", "_enviar", "advisory", "trava do cad", "P0001", "P0409", "tenant_config", ".tsx", ".ts ", "64º", "dez/", "Task ", "700000", "função", "payload",
  ];
  for (const [pageKey, secaoId, campo] of VERBETES) {
    it(`${pageKey} › ${secaoId} › ${campo}: sem jargão, parágrafos de até 420 caracteres e sem “—” nem “–”`, () => {
      const v = verbete(pageKey, secaoId, campo);
      expect(v, `${pageKey} › ${secaoId} › ${campo}`).toBeTruthy();
      const textos = textosDe(v!.ajuda);
      expect(textos.length).toBeGreaterThan(0);
      for (const t of textos) {
        for (const j of JARGAO) expect(t, `jargão "${j}"`).not.toContain(j);
        expect(t.length, t.slice(0, 60)).toBeLessThanOrEqual(420);
        expect(t, "travessão").not.toMatch(/[—–]/);
      }
      expect(`${v!.rotulo} ${v!.quando ?? ""}`).not.toMatch(/[—–]/);
    });
  }
});
