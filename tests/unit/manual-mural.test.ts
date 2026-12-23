// Manual × Mural em Estilo & Engenharia (dez/2026, Task 17). O texto descreve o que a tela FAZ de verdade (conferido no código do Mural): quadro, vagas, adesivos, fotos de referência,
// aparência das coleções e troca de lançamento. As seções moram em `criacao_mural` (o Mural é um item PRÓPRIO da tela de permissões desde 23/dez; a tela do Manual aparece para quem vê o Mural, em Estilo & Engenharia, e abre em /criacao/mural).
// Quem lê o Manual é a equipe de estilo e engenharia: português simples, sem termo de programação e sem palavra marcada por gênero.
import { describe, it, expect } from "vitest";
import { conteudoDaTela } from "@/lib/manual/tipos-conteudo";
import { AVISO_PEGA } from "@/lib/mural/troca";
import { TEXTO_MURAL_APARENCIA_CONFLITO } from "@/lib/erro-mensagem";
import { NOME_DA_TABELA_DO_MURAL } from "@/lib/audit-legivel";

const PLAN = "criacao_planejamento";
const MURAL = "criacao_mural";
const txt = (pageKey: string) => JSON.stringify(conteudoDaTela(pageKey));
const secao = (id: string) => conteudoDaTela(MURAL).find((s) => s.id === id);
const textoSecao = (id: string) => {
  const s = secao(id);
  expect(s, `seção ${id}`).toBeTruthy();
  return JSON.stringify(s);
};

/** Nada de termo de programação no texto (a equipe da loja não os conhece). */
const JARGAO = /gatilho|trigger|RPC|migration|jsonb|deploy|banco de dados|booleano|payload|query|\bAPI\b/i;
/** A frase do dono, palavra por palavra (23/dez): é o único lugar em que o Manual diz "o administrador da loja" (o papel se chama assim nos avisos da tela). O resto usa "quem administra a loja". */
const FRASE_DO_DONO = "Só o administrador da loja vê o Mural até dar acesso a cada pessoa.";
/** Palavras que marcam gênero: o Manual usa "quem", "a pessoa", "a equipe". */
const GENERO = /\b(o|os|um|aos?|dos?|nos?) (usuário|usuários|estilista|estilistas|designer|designers|criador|criadores|autor|autores|editor|editores|aprovador|aprovadores|administrador|administradores)\b|\b(usuário|estilista|estilistas|administrador|administradores)s?\b|\b(o|um) dono\b/i;

const SECOES = [
  ["mural", "Mural"],
  ["mural-vagas", "Mural: vagas"],
  ["mural-adesivos", "Mural: adesivos"],
  ["mural-fotos-referencia", "Mural: fotos de referência"],
  ["mural-aparencia", "Mural: aparência das coleções"],
  ["mural-troca", "Mural: troca de lançamento"],
] as const;

describe("Manual — Mural (criacao_mural)", () => {
  it("as 6 seções moram na chave `criacao_mural`, na ordem, com o título certo; o Planejamento não as tem mais", () => {
    const ids = conteudoDaTela(MURAL).map((s) => s.id);
    expect(ids).toEqual(SECOES.map(([id]) => id));
    for (const [id, titulo] of SECOES) expect(secao(id)?.titulo, id).toBe(titulo);
    const doPlanejamento = conteudoDaTela(PLAN).map((s) => s.id);
    expect(doPlanejamento.filter((x) => x.startsWith("mural")), "o Planejamento sem nenhuma seção do Mural").toEqual([]);
    expect(doPlanejamento.length, "o Planejamento continua com as seções dele").toBeGreaterThan(0);
  });

  it("'Mural › quem pode': começa fechado, é item próprio com Ver e Editar, e as 6 opções têm o nome da tela de permissões", () => {
    const t = textoSecao("mural");
    expect(t).toContain(FRASE_DO_DONO);
    expect(t).toMatch(/item próprio da tela de permissões/);
    expect(t).toMatch(/Ver e Editar/);
    for (const opcao of ["Mover card para outro lançamento", "Aprovar troca de lançamento", "Vagas", "Adesivos", "Fotos de referência", "Aparência"]) {
      expect(t, opcao).toContain(`“${opcao}”`);
    }
    expect(t).not.toMatch(/Vê o Mural quem vê o Planejamento/);
    expect(t).not.toMatch(/Permissões por seção do Planejamento/);
  });

  it("'Mural › quem pode': pedir e aprovar a troca são duas permissões separadas, e Ver ou Editar o Mural não bastam para pedir", () => {
    const t = textoSecao("mural");
    expect(t).toContain("Ver ou editar o Mural não basta para pedir troca: é preciso a permissão “Mover card para outro lançamento”.");
    expect(t).toContain("Pedir a troca e aprovar a troca são duas permissões separadas.");
    expect(t).toMatch(/Nenhuma das duas exige poder editar o Planejamento de Produto nem o Desenvolvimento/);
    expect(t).toMatch(/Quem administra a loja passa por todas as opções, sem precisar recebê-las/);
  });

  it("'Mural › quem pode': vagas, adesivos, fotos e aparência exigem a opção E editar o Planejamento ou o Desenvolvimento; Duplicar exige Editar do Mural E do Planejamento; a ficha do card exige o Planejamento", () => {
    const t = textoSecao("mural");
    expect(t).toContain("também poder editar o Planejamento de Produto ou o Desenvolvimento");
    expect(t).toContain("Duplicar exige também poder editar o Planejamento de Produto");
    expect(t).toMatch(/ficha do card[^"]*só para quem tem o Planejamento de Produto/);
    // o Desenvolvimento NÃO basta para o Duplicar: o texto não pode prometer isso
    expect(t).not.toMatch(/Duplicar[^.]*ou o Desenvolvimento/);
  });

  it("'Mural': o que é, quem vê, edita e aprova, as 2 abas, o celular e a Auditoria", () => {
    const t = textoSecao("mural");
    expect(t).toContain("Estilo & Engenharia › Mural"); // o módulo se chama Estilo & Engenharia (menu e breadcrumb), não "Criação"
    expect(t).not.toContain("Criação › Mural");
    expect(t).toMatch(/Quadro/);
    expect(t).toMatch(/Aprovações/);
    expect(t).toMatch(/Aprovar troca de lançamento/);
    expect(t).toMatch(/Mostrar datas nas peças/);
    expect(t).toMatch(/Mostrar reprovados/);
    expect(t).toMatch(/Tela cheia/);
    expect(t).toMatch(/na tela cheia, a legenda fica fixa no alto/i); // Task 12L
    expect(t).toMatch(/Ver o quadro inteiro/);
    expect(t).toMatch(/35%/);
    expect(t).toMatch(/Abrir card no Planejamento/);
    expect(t).toMatch(/Auditoria/);
    expect(t).toMatch(/O Mural só abre no computador ou no tablet/);
    expect(t).toMatch(/Dev:/);
    expect(t).toMatch(/PL:/);
    expect(t).toMatch(/lacrada/);
  });

  it("cada área diz, no verbete e na abertura, a opção que ela pede (e a base: Planejamento de Produto ou Desenvolvimento, para as 4 que mexem no conteúdo)", () => {
    const porArea: Array<[string, string]> = [
      ["mural-vagas", "Vagas"],
      ["mural-adesivos", "Adesivos"],
      ["mural-fotos-referencia", "Fotos de referência"],
      ["mural-aparencia", "Aparência"],
    ];
    for (const [id, opcao] of porArea) {
      const t = textoSecao(id);
      expect(t, `${id}: nomeia a opção`).toContain(`“${opcao}”`);
      expect(t, `${id}: a base`).toContain("também poder editar o Planejamento de Produto ou o Desenvolvimento");
      const chips = (secao(id)!.campos ?? []).map((c) => c.quando ?? "");
      expect(chips.some((q) => q.includes(`“${opcao}”`)), `${id}: o "quando" cita a opção`).toBe(true);
      expect(chips.some((q) => /quem edita/.test(q)), `${id}: sem o "quem edita" antigo`).toBe(false);
    }
  });

  it("'Mural: troca de lançamento': pedir pede a opção Mover (sem ela arrastar não faz nada e avisa), aprovar pede a própria opção, e nenhuma das duas pede o Planejamento", () => {
    const pedir = secao("mural-troca")!.campos!.find((c) => c.campo === "pedir")!;
    expect(pedir.quando).toBe("quem tem “Mover card para outro lançamento”");
    const t = textoSecao("mural-troca");
    expect(t).toMatch(/Sem essa permissão, arrastar a peça não faz nada e a tela mostra um aviso/);
    expect(t).not.toMatch(/quem edita/);
    const aprovar = secao("mural-troca")!.campos!.find((c) => c.campo === "aprovacoes")!;
    expect(aprovar.quando).toBe("quem tem “Aprovar troca de lançamento”");
    expect(JSON.stringify(aprovar)).toMatch(/se tiver as duas permissões/);
  });

  it("'Mural: vagas': o Duplicar (vaga de Repetição) exige Editar do Mural e poder editar o Planejamento de Produto; o aviso do botão desligado vem dito", () => {
    const t = textoSecao("mural-vagas");
    expect(t).toMatch(/Duplicar[^"]*“Editar” do Mural[^"]*Planejamento de Produto/);
    expect(t).toMatch(/botão fica desligado, com um aviso/);
  });

  it("'Mural': a ficha do card abre só com o Planejamento de Produto (sem ele o botão fica desligado, com aviso)", () => {
    const campo = secao("mural")!.campos!.find((c) => c.campo === "peca")!;
    expect(JSON.stringify(campo)).toMatch(/Abrir card no Planejamento[^"]*só para quem tem o Planejamento de Produto/);
  });

  it("'Mural': a legenda e as cores do contorno batem com a tela", () => {
    const t = textoSecao("mural");
    expect(t).toMatch(/NOVIDADES/);
    expect(t).toMatch(/REPETIÇÕES/);
    expect(t).toMatch(/Amarelo/);
    expect(t).toMatch(/Verde/);
    expect(t).toMatch(/Vermelho/);
    expect(t).toMatch(/Confirmar/);
    expect(t).toMatch(/Tracejado/);
  });

  it("'Mural: vagas': criar, virar card, repetição, excluir, e que a vaga não conta no Plan. Tecido, OTB, estoque nem custo", () => {
    const t = textoSecao("mural-vagas");
    expect(t).toMatch(/\+ vaga/);
    expect(t).toMatch(/Nova vaga/);
    expect(t).toMatch(/Nome provisório/);
    expect(t).toMatch(/Deseja criar este card\?/);
    expect(t).toMatch(/Deseja criar esta repetição\?/);
    expect(t).toMatch(/Criar sem usar vaga do plano/);
    expect(t).toMatch(/Ficar no Mural/);
    expect(t).toMatch(/Ir para o Plan\. Tecido/);
    expect(t).toMatch(/Plan\. Tecido/);
    expect(t).toMatch(/OTB/);
    expect(t).toMatch(/estoque/);
    expect(t).toMatch(/custo/);
    expect(t).toMatch(/quem criou a vaga/);
  });

  it("'Mural: vagas': os dois '+ vaga' como a tela faz (fila de tecido traz o tecido; o do grupo pergunta), o grupo decide a pergunta e o que não tem '+ vaga'", () => {
    const t = textoSecao("mural-vagas");
    expect(t).toMatch(/No fim da fila de cada tecido, o botão “\+ vaga” já traz aquele tecido/);
    expect(t).toMatch(/“\+ vaga em outro tecido”[^.]*pede para escolher o tecido/);
    expect(t).not.toMatch(/cada grupo tem o seu, com o tecido já escolhido/); // a redação antiga trocava os dois botões
    expect(t).toMatch(/Novidades[^.]*vira um card novo/);
    expect(t).toMatch(/Repetições[^.]*vira uma repetição de um card que já existe/);
    expect(t).toMatch(/Acabado, Importado e Sem tecido não têm “\+ vaga”/);
    expect(t).toMatch(/coleção e a subcoleção precisam estar cadastradas/);
    expect(t).not.toMatch(/vaga simples/); // jargão do plano: a regra vem dita em português simples
    expect(t).toMatch(/sem OC ligada, sem divisão por loja e com todas as cores já definidas/);
    expect(t).toMatch(/Excluir esta vaga\?/);
  });

  it("'Mural: adesivos': cores, texto, tamanho, nome, leitura, recolher e a regra de nunca se sobrepor", () => {
    const t = textoSecao("mural-adesivos");
    expect(t).toMatch(/Amarelo/);
    expect(t).toMatch(/Rosa/);
    expect(t).toMatch(/Laranja/);
    expect(t).toMatch(/500 caracteres/);
    expect(t).toMatch(/o campo para em 500 e um contador \(por exemplo, “480\/500”\)/); // o texto não é cortado calado
    expect(t).toMatch(/Com “Adesivo” ligado, o clique cola um adesivo no ponto clicado, inclusive sobre a área das fotos de referência[^.]*em vez de abrir a janela/);
    expect(t).toMatch(/Ao chegar no limite a janela avisa[^.]*foi cortado: nada é cortado calado/);
    expect(t).toMatch(/Colar adesivo/);
    expect(t).toMatch(/Editar adesivo/);
    expect(t).toMatch(/Excluir adesivo/);
    expect(t).toMatch(/alça/);
    expect(t).toMatch(/nunca se sobrep/);
    expect(t).toMatch(/Não há espaço livre para o adesivo aqui\./);
    expect(t).toMatch(/só o nome de quem colou|nome de quem colou/);
    expect(t).toMatch(/leitura/);
    expect(t).toMatch(/recolh/);
    expect(t).toMatch(/Descartar alterações\?/);
    expect(t).toMatch(/fotos de referência/i);
    expect(t).not.toMatch(/Mural: adesivos e fotos de referência/); // o título antigo repetia a seção das fotos
    expect(t).toMatch(/128 a 480 pixels de largura e de 96 a 480 pixels de altura/);
    expect(t).toMatch(/Arrastar e esticar o adesivo[^.]*35% ou mais/);
    expect(t).toMatch(/Mover, esticar, editar e excluir é só de quem colou o adesivo \(com a opção “Adesivos”\) ou de quem administra a loja/); // o autor também precisa da opção
    expect(t).toMatch(/Editar e excluir é para quem colou \(e ainda tem a opção “Adesivos”\) ou para quem administra a loja/);
  });

  it("'Mural: fotos de referência': ordenar, esconder do Mural, mostrar de novo, excluir foto subida e só vale no Salvar", () => {
    const t = textoSecao("mural-fotos-referencia");
    expect(t).toMatch(/Fotos de referência/);
    expect(t).toMatch(/ordenar|Ordenar/);
    expect(t).toMatch(/Esconder do Mural/);
    expect(t).toMatch(/Mostrar de novo/);
    expect(t).toMatch(/Excluir foto/);
    expect(t).toMatch(/Adicionar fotos/);
    expect(t).toMatch(/Salvar/);
    expect(t).toMatch(/A ordem vale para toda a equipe/);
    expect(t).not.toMatch(/vale para todos/);
    expect(t).toMatch(/arraste pela alça no canto da foto: o resto da lista rola com o dedo/); // no tablet o dedo só ordena pela alça
    expect(t).toMatch(/com a ferramenta “Adesivo” ligada, o clique cola um adesivo em vez de abrir a janela/);
    expect(t).toMatch(/só JPG, PNG ou WebP[^"]*PDF e outros formatos são recusados[^"]*não é uma imagem de verdade[^"]*diz o nome do arquivo recusado/); // arquivo estragado: recusado com o nome
    expect(t).toMatch(/nada grava antes do Salvar|só grava no Salvar|só valem? (depois|no) (de )?Salvar|só vale(m)? no Salvar/);
  });

  it("'Mural: aparência das coleções': pincel, cor de fundo, fonte, tamanho e cor do título, vale para todos, Voltar ao padrão, contraste e Salvar", () => {
    const t = textoSecao("mural-aparencia");
    expect(t).toMatch(/pincel/);
    expect(t).toMatch(/cor de fundo/);
    expect(t).toMatch(/fonte/);
    expect(t).toMatch(/tamanho/);
    expect(t).toMatch(/cor do título/);
    expect(t).toMatch(/A aparência vale para toda a equipe/);
    expect(t).not.toMatch(/vale para todos/);
    expect(t).toMatch(/Voltar ao padrão/);
    expect(t).toMatch(/contraste/);
    expect(t).toMatch(/difícil de ler/);
    expect(t).toMatch(/só grava no Salvar|só vale depois de Salvar|só vale no Salvar/);
    expect(t).toMatch(/Outra cor/);
    expect(t).toMatch(/prévia aparece na hora no próprio quadro/); // a prévia é no quadro; a janela não é modal
    expect(t).toMatch(/não escurece a tela/);
    expect(t).toMatch(/andam em par/);
    expect(t).toMatch(/Se escolher só uma, o sistema completa a outra sozinho/);
    expect(t).toMatch(/Com mudança não salva, Voltar, o “×”, a tecla Esc, o menu, as abas e a troca do filtro de coleção perguntam “Descartar alterações\?”/); // o guarda da janela (não modal) e do filtro
    expect(t).toMatch(/limpa as quatro escolhas/); // "Voltar ao padrão" zera os 4 campos, não volta ao último salvo
  });

  it("'Mural: aparência das coleções': duas pessoas salvando o mesmo alvo — a segunda recebe o aviso (o mesmo texto da tela) e pode salvar de novo por cima", () => {
    const campo = secao("mural-aparencia")!.campos?.find((c) => c.campo === "duas-pessoas");
    expect(campo, "verbete das duas pessoas ao mesmo tempo").toBeTruthy();
    const ajuda = JSON.stringify(campo);
    expect(ajuda).toContain(TEXTO_MURAL_APARENCIA_CONFLITO); // se a tela mudar a frase, o Manual muda junto
    expect(ajuda).toMatch(/A janela continua aberta, com as suas escolhas/);
    expect(ajuda).toMatch(/clique em Salvar de novo: aí elas valem por cima/);
  });

  it("'Mural': a Auditoria cita o card e a repetição criados pela vaga e os nomes fáceis de ler das linhas do Mural", () => {
    const campo = secao("mural")!.campos?.find((c) => c.campo === "auditoria");
    expect(campo, "verbete da Auditoria do Mural").toBeTruthy();
    const ajuda = JSON.stringify(campo);
    expect(ajuda).toMatch(/o card ou a repetição criado pela vaga/);
    // os nomes que o Manual cita são os que a Auditoria mostra de verdade (`NOME_DA_TABELA_DO_MURAL`): se a tela mudar um, o Manual muda junto
    for (const tabela of ["mural_adesivos", "mural_vagas", "mural_referencias_arranjo", "mural_aparencia", "mural_pedidos_troca"]) {
      expect(ajuda, tabela).toContain(`“${NOME_DA_TABELA_DO_MURAL[tabela]}”`);
    }
    expect(ajuda).toMatch(/não com o nome interno das tabelas/);
  });

  it("'Mural: troca de lançamento': arrastar a peça, o pedido, a aprovação, o que a lacrada e a lançada podem, a Integração e a Auditoria", () => {
    const t = textoSecao("mural-troca");
    expect(t).toMatch(/arrastar a peça/);
    expect(t).toMatch(/segurar/);
    expect(t).toMatch(/35%/);
    expect(t).toMatch(/Pedir troca/);
    expect(t).toMatch(/Aprovar troca de lançamento/);
    expect(t).toMatch(/lacrada/);
    expect(t).toMatch(/lançada/);
    expect(t).toMatch(/Integração/);
    expect(t).toMatch(/Motivo/);
    expect(t).toMatch(/Sem lançamento/);
    expect(t).toMatch(/Sem subcoleção/);
    expect(t).toMatch(/Aprovar a troca/);
    expect(t).toMatch(/Recusar pedido/);
    expect(t).toMatch(/Motivo da recusa/);
    expect(t).toMatch(/Confirmar/);
    expect(t).toMatch(/Auditoria/);
    expect(t).toMatch(/Esperando/);
    expect(t).toMatch(/Aprovados/);
    expect(t).toMatch(/Recusados/);
  });

  it("'Mural: troca de lançamento': botões e destinos como a tela (Recusar → janela → Recusar pedido), a Integração só no 'Enviar pedido', quem cancela e confirma", () => {
    const t = textoSecao("mural-troca");
    expect(t).toMatch(/“Recusar” abre a janela “Recusar o pedido de troca”[^"]*“Recusar pedido”/);
    expect(t).toMatch(/sobre o painel de uma subcoleção, fora dos blocos, pede “Sem lançamento” naquela subcoleção/);
    expect(t).toMatch(/sobre a faixa da coleção, fora dos painéis, pede “Sem subcoleção” e “Sem lançamento”/);
    expect(t).toMatch(/Integração só é conferida na hora de enviar o pedido \(“Enviar pedido” na janela, ou “Pedir troca” no painel da peça\)/);
    expect(t).toMatch(/só quem pediu \(ou quem administra a loja\) pode cancelar/);
    expect(t).toMatch(/quem pediu \(ou quem administra a loja\) clica em “Confirmar”/);
    expect(t).toMatch(/“Histórico do produto” do card[^"]*“de → para” campo a campo/); // I-2: a troca também sai legível no histórico do card
    expect(t).toMatch(/“Histórico do produto” do card[^"]*na seção “Pedido de troca de lançamento”[^"]*“de → para” campo a campo/); // a troca fica na seção do pedido (cabeçalho e filtro “Seção”), não em “Mural” (essa é a do card e da repetição criados pela vaga)
    expect(t).not.toMatch(/em “Mural”/);
  });

  it("'Mural: troca de lançamento': a lacrada PODE pedir (o texto não diz que lacrada trava); a lançada não; os avisos são os mesmos da tela", () => {
    const t = textoSecao("mural-troca");
    expect(t).not.toMatch(/lacrada[^.]{0,40}(não pode|não dá|trava|bloqueia)/);
    expect(t).toMatch(/lacrada[^.]*(pode|podem|continua)/);
    expect(t).toContain(AVISO_PEGA.lancada);
    expect(t).toContain(AVISO_PEGA.pendente);
    expect(t).toMatch(/Esta peça já foi enviada à Integração\. Desfaça o envio antes de pedir a troca\./);
  });

  it("não cita nada cancelado (Aviso Global, Presença online); as setas de quem está no Mural aparecem pelo nome 'setas ao vivo'", () => {
    const todo = JSON.stringify(SECOES.map(([id]) => secao(id)));
    expect(todo).not.toMatch(/Aviso Global/i);
    expect(todo).not.toMatch(/Presen[çc]a online/i);
    for (const chave of [PLAN, MURAL]) {
      expect(txt(chave)).not.toMatch(/Aviso Global/i);
      expect(txt(chave)).not.toMatch(/Presen[çc]a online/i);
    }
    expect(textoSecao("mural")).toMatch(/setas ao vivo/i);
  });

  it("as setas ao vivo (Task 13L): o texto diz o que a ligação ao quadro faz — todo mundo vê e aparece, só aparece quem está numa coleção do seu quadro, fundo e saída tiram a seta, dedo não aponta, nada é gravado", () => {
    const campo = secao("mural")!.campos?.find((c) => c.campo === "setas-ao-vivo");
    expect(campo, "verbete das setas ao vivo").toBeTruthy();
    const ajuda = JSON.stringify(campo);
    expect(ajuda).toMatch(/inclusive quem só pode ver o Mural/);
    expect(ajuda).not.toMatch(/só pode ver o Planejamento/);
    expect(ajuda).toMatch(/filtrou outra coleção/);
    expect(ajuda).toMatch(/fundo, entre as coleções/);
    expect(ajuda).toMatch(/o dedo move o quadro e não mostra seta/);
    expect(ajuda).toMatch(/não existe histórico das setas nem registro na Auditoria/);
    expect(ajuda).not.toMatch(/só quem está no mesmo painel/i);
  });

  it("português simples e sem gênero: sem termo de programação nem palavra marcada por gênero", () => {
    for (const [id] of SECOES) {
      const t = textoSecao(id);
      expect(t, `${id}: jargão`).not.toMatch(JARGAO);
      expect(t.split(FRASE_DO_DONO).join(""), `${id}: gênero`).not.toMatch(GENERO);
    }
  });

  it("os verbetes não repetem id, e toda seção tem texto de abertura", () => {
    for (const [id] of SECOES) {
      const s = secao(id)!;
      expect(s.intro?.length ?? 0, `${id}: intro`).toBeGreaterThan(0);
      const campos = (s.campos ?? []).map((c) => c.campo);
      expect(new Set(campos).size, `${id}: campos repetidos`).toBe(campos.length);
    }
  });
});
