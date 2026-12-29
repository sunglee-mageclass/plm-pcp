// Conteúdo do Manual — GUIA GERAL (transversal): trabalhar em equipe ao mesmo tempo.
// Ancorado no pageKey `manual` (a própria tela do Manual): a `ManualPage` mostra este conteúdo como o
// grupo "Guia geral" no topo do índice, para TODOS os logados (não depende de loja nem de permissão).
// ATENÇÃO: descreve só o que JÁ existe (atualização automática, anéis de presença, a seta de quem está com você, aviso de conflito).
// NÃO prometer co-edição ao vivo (ver o campo mudar enquanto o outro digita) — isso é futuro. A seta mostra ONDE a pessoa aponta e o nome dela, nunca o que ela digita.
// A seção das setas (Deploy E, parte e; a 7ª tela, o CQ do PCP, entrou no Deploy F) segue o que o código faz hoje (`src/lib/colab/ancora-dom.ts`, `src/components/shared/CursoresDoRegistro.tsx`): se a regra mudar lá, mude aqui junto. Sem nome de arquivo nem número de milissegundo no texto.
// A lista "Sete telas mostram a seta" tem 1 item por tela com seta (`TELAS` em `cursores-do-registro-telas.test.ts`); tela nova = mais 1 item e o número por extenso no parágrafo que a abre (`manual-cq-pcp.test.ts` confere os dois).
import { p, lista, type ConteudoTelas, type SecaoConteudoManual } from "./tipos";

const TRABALHAR_EM_EQUIPE: SecaoConteudoManual[] = [
  {
    id: "equipe-atualiza-sozinha",
    titulo: "A tela atualiza sozinha",
    intro: [
      p("O sistema é feito para várias pessoas trabalharem ao mesmo tempo, cada uma no seu computador. Quando outra pessoa salva o mesmo card ou a mesma tela que você está olhando, a sua tela muda sozinha, sem recarregar."),
      { tipo: "passos", itens: [
        "Você abre um card ou uma tela, como sempre.",
        "Outra pessoa da sua loja altera o mesmo registro e clica em Salvar.",
        "Alguns instantes depois, o que você vê já mostra o valor novo. Não precisa apertar F5 nem sair e voltar.",
      ] },
      p("Importante: a tela se atualiza quando a outra pessoa SALVA. Você não vê o que ela está digitando enquanto digita."),
      p("Uma exceção: a ficha “Medidas da Peça” do CQ do PCP não se atualiza sozinha. Quando outra pessoa salva, ela avisa e pede “Recarregar”, e o que você digitou continua na tela até você escolher."),
    ],
  },
  {
    id: "equipe-quem-esta-editando",
    titulo: "Quem está editando o quê",
    intro: [
      p("Quando mais de uma pessoa está na mesma tela, o sistema mostra quem é quem de dois jeitos:"),
      lista([
        "Uma faixa azul no topo da tela com o nome de cada pessoa, e o texto “também está nesta tela” (ou “também estão nesta tela”, se forem várias). O nome de cada pessoa aparece numa etiqueta na cor dela.",
        "Um anel colorido ao redor do campo em que a pessoa está mexendo naquele momento, com o nome dela. Assim você sabe em qual campo cada pessoa está, na hora.",
        "Cada pessoa tem uma cor própria, sempre a mesma: a etiqueta da faixa e o anel do campo têm a mesma cor, para você reconhecer quem é de relance.",
        "Quando a pessoa sai do campo ou da tela, o anel some.",
        "Só aparecem pessoas da sua própria loja. Quem trabalha em outra loja não vê você, e você não vê essa pessoa, mesmo que as duas abram a mesma tela ao mesmo tempo. A única exceção é o administrador do sistema, que pode entrar na loja de qualquer pessoa: se ele estiver na sua loja, na mesma tela que você, você o vê e ele vê você.",
        "O nome que aparece é o do cadastro da pessoa no sistema. Se o sistema não achar o nome, aparece “Alguém”.",
      ]),
      p("Use isso a seu favor: se você vê o anel de alguém num campo, combine com a pessoa antes de mexer ali. Assim vocês não sobrescrevem o trabalho um do outro."),
    ],
  },
  {
    id: "equipe-setas-ao-vivo",
    titulo: "A seta de quem está com você",
    intro: [
      p("Quando outra pessoa está olhando o mesmo card que você, você vê a seta do mouse dela andando na sua tela, com o nome dela. Assim vocês falam do mesmo lugar sem precisar explicar onde clicar."),
      p("Sete telas mostram a seta:"),
      lista([
        "O card do Planejamento e do Desenvolvimento. É o mesmo card: quem abre por uma tela vê quem abre pela outra.",
        "O Plan. Tecido.",
        "A Explosão.",
        "A Ordem de Compra (OC) de Tecido.",
        "A OC de Produto Acabado.",
        "A OC de Produto Importado.",
        "A ficha “Medidas da Peça” do CQ do PCP (PCP › CQ), de cada produto.",
      ]),
      p("Nelas, a seta funciona assim:"),
      lista([
        "Só vê a seta quem está no mesmo card, na mesma coleção, na mesma OC ou na mesma ficha do CQ do PCP. Em outro card, outra coleção, outra OC ou outro produto do CQ, nada aparece.",
        "A seta mostra onde está o mouse da pessoa e o nome dela, não o que ela digita.",
        "Regra principal: a seta aparece quando a pessoa está num campo; fora dele, só aparece se as duas telas estiverem iguais. Telas iguais são as que têm a janela do mesmo tamanho e as mesmas seções abertas. Se uma pessoa abriu uma seção que a outra não abriu, a seta some até a pessoa entrar num campo que também aparece na sua tela.",
        "Em algumas partes da tela, por exemplo nas linhas de uma tabela, a seta só aparece quando as duas telas estão iguais, mesmo que a pessoa esteja mexendo ali.",
        "Fora de campo, sobre uma barra que fica parada na tela ou sobre uma tabela que rola de lado, a seta some. Nas linhas de custo, a seta também só aparece se as duas telas estiverem iguais.",
        "Quando a pessoa fica 5 segundos sem mexer o mouse, ou quando ela sai do card, a seta some.",
        "Se a pessoa rola a tela sem mexer o mouse, a seta dela some e volta quando ela mexer de novo.",
        "Quem só lê também vê as setas dos outros, e a seta de quem só lê aparece para os outros.",
        "Não aparece no celular.",
        "Num card ou numa OC nova, que ainda não foi salva, não aparece seta.",
        "Só aparecem pessoas da sua loja, do mesmo jeito que na faixa azul e no anel. Aqui também a única exceção é o administrador do sistema, que pode entrar na loja de qualquer pessoa.",
        "A seta não muda nada no card e não entra na Auditoria.",
      ]),
      p("Use a seta para combinar: se a pessoa está no campo em que você ia mexer, avise antes."),
    ],
  },
  {
    id: "equipe-mesmo-lugar",
    titulo: "Quando duas pessoas mexem no mesmo lugar",
    intro: [
      p("Se você e outra pessoa alteram o mesmo campo, o sistema não deixa o trabalho de ninguém se perder. O aviso aparece quando a OUTRA pessoa salva (e não quando você clica em Salvar): uma faixa diz “Alguém salvou agora — N campo(s) atualizado(s) · M em conflito”."),
      lista([
        "Campos que só a outra pessoa mudou já se atualizam sozinhos na sua tela.",
        "Campos que vocês dois mudaram ficam “em conflito”: o sistema mostra o seu valor e o novo lado a lado e pede a sua escolha.",
      ]),
      { tipo: "passos", itens: [
        "Leia a faixa: ela diz quantos campos mudaram e quantos estão em conflito.",
        "Em cada conflito, clique em “manter meu” se o que você digitou é o que vale.",
        "Ou clique em “usar o novo” para aceitar o que a outra pessoa salvou e descartar a sua alteração naquele campo.",
        "Enquanto houver conflito pendente, o botão Salvar fica travado. Escolha uma opção em cada item e ele é liberado.",
      ] },
      p("Nada é apagado em silêncio: o sistema sempre pergunta antes de decidir qual versão fica."),
      p("A ficha “Medidas da Peça” do CQ do PCP é diferente: ela não junta campo por campo. Se outra pessoa salvar antes de você, a tela avisa “Outra pessoa alterou este CQ” e oferece “Recarregar”, que troca a ficha inteira pela versão salva (o que você digitou e não salvou se perde nessa troca)."),
    ],
  },
];

export const COLABORACAO_CONTEUDO: ConteudoTelas = {
  manual: TRABALHAR_EM_EQUIPE,
};
