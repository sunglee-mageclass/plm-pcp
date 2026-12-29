// Manual × CQ do PCP (Deploy F, Tarefa 16). O texto descreve o que a tela FAZ de verdade (conferido em `CqPcpDetail`, `TabelaMedidas`, `Rodape`, `CqPcpConfigCard`, `src/lib/cq-pcp.ts` e nas
// migrations 999900/999920): a lista PCP › CQ, a ficha "Medidas da Peça", a permissão própria, a volta a Pendente e a exceção da troca de etapa do serviço.
// Quem lê o Manual é a equipe da loja: português simples, sem termo de programação e sem palavra marcada por gênero.
// Os textos que a TELA mostra (aviso, motivo do botão, limite) vêm das CONSTANTES do código: o teste importa cada uma e confere que o Manual a traz, no passo em que ela aparece. Mudou o texto na tela = este teste acusa.
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { CONTEUDO_TELAS, conteudoDaTela } from "@/lib/manual/tipos-conteudo";
import { TEXTO_CONFIRMAR_SEM_MEDIDA, TEXTO_SAIU_DA_LISTA } from "@/components/pcp/cq-pcp-detail/Rodape";
import { TEXTO_CELULA_INVALIDA, TEXTO_LIMITE_DE_LINHAS } from "@/components/pcp/cq-pcp-detail/TabelaMedidas";
import { CQ_PCP_LIMITES, chavesComRotuloRepetido, novaLinhaManual, type CqPcpLinha } from "@/lib/cq-pcp";
import { TEXTOS_CQ_PCP } from "@/lib/erro-mensagem";

const CQ_PCP = "producao_cq_pcp";
const secoes = conteudoDaTela(CQ_PCP);
const texto = JSON.stringify(secoes);
const secao = (id: string) => secoes.find((s) => s.id === id);
const textoSecao = (id: string) => {
  const s = secao(id);
  expect(s, `seção ${id}`).toBeTruthy();
  return JSON.stringify(s);
};
/** Os passos (lista numerada) de um campo da seção "Como usar esta tela". */
const passosDe = (campo: string): string[] => {
  const c = secao("como-usar")?.campos?.find((x) => x.campo === campo);
  expect(c, `campo ${campo}`).toBeTruthy();
  const bloco = (c!.ajuda ?? []).find((b) => b.tipo === "passos") as { tipo: "passos"; itens: string[] } | undefined;
  expect(bloco, `passos de ${campo}`).toBeTruthy();
  return bloco!.itens;
};

/** Nada de termo de programação no texto (a equipe da loja não os conhece). */
const JARGAO = /gatilho|trigger|\bRPC\b|migration|jsonb|deploy|banco de dados|booleano|payload|query|\bAPI\b|rollback|\bmd5\b|realtime|\.tsx?\b|\bSheet\b|pageKey|producao_cq_pcp/i;
/** Palavras que marcam gênero: o Manual usa "quem", "a pessoa", "a equipe". */
const GENERO = /\b(o|os|um|aos?|dos?|nos?) (usuário|usuários|administrador|administradores|dono|responsável)\b|\b(usuário|usuários|administrador|administradores)\b/i;

describe("Manual: PCP › CQ (producao_cq_pcp)", () => {
  it("manual_pcp_cq: existe a seção 'PCP › CQ' e ela cita só produto recebido na Expedição, as 5 medidas, '+ Adicionar linha', Salvar, Confirmar, Reabrir e a permissão própria", () => {
    expect(secoes.length).toBeGreaterThan(0);
    expect(secoes[0].titulo).toMatch(/^PCP › CQ/);
    // só entra o produto já recebido na Expedição
    expect(texto).toMatch(/recebido e confirmado na Expedição|recebido na Expedição/);
    expect(texto).toMatch(/Produto indisponível/);
    // as 5 medidas fixas, na ordem, e a linha extra
    const ordem = ["OMBRO A OMBRO", "BUSTO", "CINTURA", "QUADRIL", "COMPRIMENTO TOTAL"].map((m) => texto.indexOf(m));
    expect(ordem.every((i) => i >= 0), "as 5 medidas fixas").toBe(true);
    expect([...ordem].sort((a, b) => a - b), "na ordem do Sheet").toEqual(ordem);
    expect(texto).toContain("+ Adicionar linha");
    // os 3 botões e a regra do Confirmar
    for (const botao of ["Salvar", "Confirmar", "Reabrir"]) expect(texto, botao).toContain(`“${botao}”`);
    expect(texto).toMatch(/pelo menos uma medida/);
    expect(texto).toMatch(/0 cm conta|0 cm também conta|zero conta/);
    expect(texto).toContain(TEXTO_CONFIRMAR_SEM_MEDIDA);
    // permissão própria, que começa fechada; quem só vê não edita
    const q = textoSecao("quem-pode");
    expect(q).toMatch(/permissão própria/);
    expect(q).toMatch(/começa fechada|nasce fechada/);
    expect(q).toMatch(/quem administra a loja/);
    expect(q).toMatch(/Somente leitura/);
    expect(q).toMatch(/não edita|não consegue editar/);
    // Voltar sem salvar pergunta antes
    expect(texto).toContain("Descartar alterações?");
  });

  it("manual_config: cita o card 'CQ do PCP' da Config da Loja, os 4 interruptores, Acessórios desligado de fábrica e que desligar não apaga medida", () => {
    const t = textoSecao("config-da-loja");
    expect(t).toContain("“CQ do PCP”");
    expect(t).toMatch(/Config da Loja/);
    for (const i of ["PP", "PA", "PI", "Acessórios"]) expect(t, i).toContain(`“${i}`);
    expect(t).toMatch(/quatro interruptores|4 interruptores/);
    expect(t).toMatch(/PP, PA e PI (vêm|ficam|estão) ligados/);
    expect(t).toMatch(/Acessórios (vem|fica|está) desligado de fábrica/);
    // um acessório precisa dos DOIS interruptores; produto sem categoria conta como roupa
    expect(t).toMatch(/Acessórios E o do tipo|o de Acessórios e o do tipo/);
    expect(t).toMatch(/sem categoria/);
    expect(t).toMatch(/não apaga/);
    expect(t).toMatch(/medidas (já )?(gravadas|guardadas)/);
  });

  it("manual_expedicao_desfeita: diz que o CQ do PCP volta a Pendente sozinho, com as medidas guardadas, quando a Expedição é desfeita ou entra um serviço pós-costura", () => {
    const t = textoSecao("volta-a-pendente");
    expect(t).toMatch(/volta sozinho a Pendente/);
    expect(t).toMatch(/medidas (continuam )?guardadas/);
    expect(t).toMatch(/Expedição (for )?desfeita|desfaz a confirmação/);
    expect(t).toMatch(/pós-costura/);
    expect(t).toMatch(/Auditoria/);
    // os caminhos que desfazem a Expedição são citados pelo NOME do botão, como na tela da Expedição (o botão existe lá)
    const telaExpedicao = fs.readFileSync(path.join(process.cwd(), "src/routes/_authenticated/expedicao.cq.$modeloId.tsx"), "utf8");
    for (const botao of ["Desmarcar confirmação", "Voltar uma etapa"]) {
      expect(telaExpedicao, `a tela da Expedição tem “${botao}”`).toContain(botao);
      expect(t, botao).toContain(`“${botao}”`);
    }
    // só entra serviço NOVO (nenhum caminho do sistema reativa um serviço desativado: não prometer isso)
    expect(t).toMatch(/serviço de pós-costura novo/);
    expect(t).not.toMatch(/reativad/);
  });

  it("manual_ficha_aberta: se o produto sai da lista com a ficha aberta, o Manual traz o MESMO aviso da tela (constante do código) e o que fica parado, na volta a Pendente e na Config da Loja", () => {
    for (const id of ["volta-a-pendente", "config-da-loja"]) expect(textoSecao(id), id).toContain(TEXTO_SAIU_DA_LISTA);
    const t = textoSecao("volta-a-pendente");
    expect(t).toMatch(/Salvar, Confirmar e Reabrir ficam parados/);
    expect(t).toMatch(/o que você digitou continua na tela/);
    expect(t).toMatch(/Descartar alterações\?/);
    expect(t).toMatch(/Recarregar/);
  });

  it("manual_digitar_medidas: diz que vale ponto ou vírgula, que '1.234' é mil duzentos e trinta e quatro e que ao sair do campo o número aparece com vírgula nos decimais e ponto nos milhares", () => {
    const preencher = passosDe("preencher").find((i) => i.includes("Medidas da Peça (cm)"));
    expect(preencher, "passo de preencher as medidas").toBeTruthy();
    expect(preencher).toContain("com vírgula ou ponto");
    expect(preencher).toContain("“92.5” e “92,5” valem o mesmo");
    expect(preencher).toContain("“1.234” é mil duzentos e trinta e quatro");
    expect(preencher).toMatch(/Ao sair do campo, o número válido aparece com vírgula nos decimais e ponto nos milhares/);
    expect(preencher).toContain("“1.234,5”");
  });

  it("manual_passos: cada aviso e limite da ficha está no PASSO em que a pessoa o encontra, com o texto da própria tela", () => {
    // adicionar/renomear linha: os dois avisos (o de adicionar vem de `novaLinhaManual`; o do renomear é o do rodapé)
    let repetido = "";
    try { novaLinhaManual("busto", [{ chave: "busto", rotulo: "BUSTO", manual: false, medidas: [] }]); } catch (e) { repetido = (e as Error).message; }
    expect(repetido).toBeTruthy();
    const adicionar = passosDe("preencher").find((i) => i.includes("+ Adicionar linha"));
    expect(adicionar, "passo de adicionar linha").toBeTruthy();
    expect(adicionar).toContain(repetido);
    expect(adicionar).toContain(TEXTOS_CQ_PCP.rotulo_repetido);
    // o limite: o número e o texto do botão desligado
    const limite = passosDe("preencher").find((i) => i.includes(TEXTO_LIMITE_DE_LINHAS));
    expect(limite, "passo do limite de linhas").toBeTruthy();
    expect(limite).toContain(`até ${CQ_PCP_LIMITES.linhas} linhas`);
    expect(limite).toContain("“+ Adicionar linha”");
    // confirmar: o motivo do botão parado e a célula inválida
    const confirmar = passosDe("preencher").find((i) => i.includes("“Confirmar”"));
    expect(confirmar, "passo de confirmar").toBeTruthy();
    expect(confirmar).toContain(TEXTO_CONFIRMAR_SEM_MEDIDA);
    expect(confirmar).toContain(TEXTO_CELULA_INVALIDA);
    // quem salva antes de você: o aviso de conflito (a 1ª frase do texto da tela) está na seção de quem pode editar
    expect(textoSecao("quem-pode")).toContain(TEXTOS_CQ_PCP.conflito.split(".")[0]);
    // "Recarregar" descarta o digitado de quem recarrega (de propósito, Debugger S4): o Manual diz
    expect(textoSecao("quem-pode")).toMatch(/Ao clicar em “Recarregar”, o que você digitou e não salvou é descartado e a ficha mostra a versão salva/);
  });

  it("manual_auditoria_debugger: a frase de exemplo usa o tamanho pelos dois nomes (38/P) e diz que linha fixa sem medida não vira 'linha adicionada'; o grupo sem tecido não cita mais 'Comprado'", () => {
    const t = textoSecao("como-usar");
    expect(t).toContain("BUSTO 38/P: 92 → 92,5 cm");
    expect(t).not.toContain("BUSTO 38: 92");
    expect(t).toMatch(/5 linhas fixas que ficam sem medida não aparecem como “linha adicionada”/);
    expect(texto).not.toMatch(/Sem tecido — Comprado/);
  });

  it("manual_revisao_final: 'Ela vem' (a Expedição), quem fica marcado ao renomear linha (igual a `chavesComRotuloRepetido`) e o botão que sai da ficha (Cancelar × Voltar, como no Rodape)", () => {
    // a Expedição é feminina: "A Expedição ... Ela vem logo depois dos Serviços"
    const expedicao = JSON.stringify(conteudoDaTela("producao_cq").find((x) => x.id === "para-que-serve"));
    expect(expedicao).toContain("A Expedição (antes chamada de Controle de Qualidade) é onde");
    expect(expedicao).toContain("Ela vem logo depois dos Serviços");
    expect(expedicao).not.toContain("Ele vem logo depois dos Serviços");
    // renomear para um nome já usado: o Manual diz o que o código faz (chavesComRotuloRepetido)
    const L = (chave: string, rotulo: string, manual: boolean): CqPcpLinha => ({ chave, rotulo, manual, medidas: [] });
    const padrao = [L("busto", "BUSTO", false), L("cintura", "CINTURA", false)];
    // (a) manual renomeada para o nome de uma das fixas: só ela fica marcada (a fixa não)
    expect([...chavesComRotuloRepetido([...padrao, L("m1", "Busto", true)], false)]).toEqual(["m1"]);
    // (b) duas manuais com o mesmo nome: as duas ficam marcadas
    expect([...chavesComRotuloRepetido([...padrao, L("m1", "Cós", true), L("m2", "cós", true)], false)].sort()).toEqual(["m1", "m2"]);
    const renomear = passosDe("preencher").find((i) => i.includes("Ao renomear uma linha"));
    expect(renomear, "passo de renomear").toBeTruthy();
    expect(renomear).toContain("a linha renomeada fica marcada (e a outra de mesmo nome também, se for uma linha que você adicionou)");
    expect(renomear).not.toContain("as duas ficam marcadas");
    expect(renomear).toContain(TEXTOS_CQ_PCP.rotulo_repetido);
    // sair da ficha: o botão é "Cancelar" enquanto há o que cancelar e "Voltar" com o CQ confirmado (ou só leitura), como no Rodape
    const rodape = fs.readFileSync(path.join(process.cwd(), "src/components/pcp/cq-pcp-detail/Rodape.tsx"), "utf8");
    expect(rodape).toContain('const cancelar = !confirmado && podeEditar;');
    expect(rodape).toContain('{cancelar ? "Cancelar" : "Voltar"}');
    const saida = textoSecao("volta-a-pendente");
    expect(saida).toContain("Para sair, use “Cancelar” (ou “Voltar”, quando o CQ já está confirmado)");
    expect(saida).not.toContain("Para sair, use “Cancelar” (se houver");
  });

  it("manual_excecao_etapa: cita a exceção da troca de etapa do serviço no cadastro (até costura → pós costura): o CQ já confirmado NÃO volta sozinho; quem trocou reabre à mão", () => {
    const t = textoSecao("excecao-etapa");
    expect(t).toContain("Cadastro › Atributos › Categoria do Serviço");
    expect(t).toMatch(/campo Etapa/);
    expect(t).toMatch(/Até costura/);
    expect(t).toMatch(/Pós costura/);
    expect(t).toMatch(/não voltam sozinhos|NÃO voltam sozinhos/);
    expect(t).toMatch(/reabrir à mão|reabra à mão/);
  });

  it("manual_setas: a lista de telas com setas ao vivo tem 7 e inclui o CQ do PCP", () => {
    const sec = conteudoDaTela("manual").find((s) => s.id === "equipe-setas-ao-vivo");
    expect(sec, "seção das setas").toBeTruthy();
    const listas = (sec!.intro ?? []).filter((b) => b.tipo === "lista") as { tipo: "lista"; itens: string[] }[];
    const onde = listas.find((l) => l.itens.some((i) => /Plan\. Tecido/.test(i)));
    expect(onde, "a lista de onde a seta aparece").toBeTruthy();
    expect(onde!.itens).toHaveLength(7);
    expect(onde!.itens.some((i) => /CQ do PCP/.test(i) && /Medidas da Peça/.test(i))).toBe(true);
    // o parágrafo que a abre conta as telas pelo mesmo número
    expect(JSON.stringify(sec)).toMatch(/Sete telas/);
  });

  it("sem_nome_proibido: o Manual não chama a Expedição de CQ ('CQ da/na/de Expedição', 'CQ Expedição'): o CQ antigo virou 'Expedição' e o CQ do PCP é outra tela", () => {
    const tudo = JSON.stringify(CONTEUDO_TELAS);
    expect(tudo).not.toMatch(/CQ\s+(?:d[aeo]s?\s+|n[ao]s?\s+)?Expedi[cç][aã]o/i);
    // a regra pega as 4 formas (e o que é permitido continua passando)
    const proibido = /CQ\s+(?:d[aeo]s?\s+|n[ao]s?\s+)?Expedi[cç][aã]o/i;
    for (const ruim of ["CQ da Expedição", "CQ na Expedição", "CQ de Expedição", "CQ Expedição", "cq da expedicao"]) expect(ruim, ruim).toMatch(proibido);
    for (const bom of ["CQ do PCP", "CQ e Expedição", "recebido na Expedição", "a Expedição (antes chamada de Controle de Qualidade)"]) expect(bom, bom).not.toMatch(proibido);
  });

  it("expedicao_na_prosa: o texto corrido que fala da tela antiga diz 'Expedição' (as frases antigas com 'CQ' saíram); o rótulo exato de botão e coluna segue como na tela", () => {
    const tudo = JSON.stringify(CONTEUDO_TELAS);
    for (const velha of ["chega ao CQ", "segue para o CQ", "e o CQ.", "chegar ao CQ", "Confirmar o CQ\"", "Fecha o CQ Pós", "confirma o CQ.", "telas de CQ e Direcionamento", "desfazer o lançamento pelo CQ", "entra no CQ/Direcionamento"]) {
      expect(tudo, velha).not.toContain(velha);
    }
    // rótulos exatos que ficam (existem na tela): o botão do Pós e a coluna "CQ" da Grade por fase
    expect(tudo).toContain("Confirmar CQ Pós");
    expect(tudo).toContain("Grade por fase (Programada · CAD · PCP · CQ)");
  });

  it("tamanho_fora_da_grade: o Manual diz que as colunas das medidas são as da Grade Real, inclusive um tamanho que a grade da loja não tem mais (decisão do dono, 29/dez)", () => {
    const passo = passosDe("preencher")[0];
    expect(passo).toContain("uma coluna para cada tamanho do produto");
    expect(passo).toContain("as mesmas colunas da Grade Real");
    expect(passo).toContain("inclusive um tamanho que a grade da loja não tem mais, se o produto tem peça nele");
  });

  it("português simples: sem termo de programação, sem gênero marcado e sem o nome interno da permissão", () => {
    expect(texto).not.toMatch(JARGAO);
    expect(texto).not.toMatch(GENERO);
  });
});
