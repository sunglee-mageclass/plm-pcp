/**
 * corvo T2 — `src/lib/corvo/fala.ts`: `falaDoCorvo` (o que o corvo diz e conta), `fraseItem` (a frase de cada item) e os
 * textos fixos. As frases do dono (D6) ficam LITERAIS aqui — se ele mandar mudar uma, muda AQUI e em `fala.ts`.
 * PURO: nenhum import de React/Supabase (conferido na fonte).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  TEXTO_ESCOLHER, TEXTO_PERGUNTA, TEXTO_PERGUNTA_SUB, TEXTO_SILENCIAR, TEXTO_TROCAR_DESTINO, TEXTO_VOLTAR_FALAR,
  falaDoCorvo, fraseItem, type EstadoCorvo, type ItemFala,
} from "@/lib/corvo/fala";
import type { DestinoCorvo, DestinosCorvo } from "@/lib/corvo/destinos";
import { gravarDestinoLembrado, lerDestinoLembrado } from "@/lib/corvo/prefs";
import type { AcaoDrop } from "@/lib/kanban-auto";
import { TEXTO_LANCAR_CQ, TEXTO_LANCAR_DATA, TEXTO_LANCAR_MO } from "@/lib/lancar";
import { TEXTO_GATE_ORDEM } from "@/lib/status-planejamento";

const item = (label: string, over: Partial<ItemFala> = {}): ItemFala => ({
  key: `k_${label}`, label, alvo: { tipo: "texto" }, situacao: "pode", motivo: null, quemPode: [], ...over,
});
const itens = (...labels: string[]) => labels.map((l) => item(l));
const semPermissao = (quemPode: string[]) => item("Campo", { situacao: "sem_permissao", quemPode });

const dest = (key: string, label: string, over: Partial<DestinoCorvo> = {}): DestinoCorvo => ({
  key, label, faltando: [], acao: "fixar", pousa_em: key, estrela: false, ...over,
});
const PROVA = dest("prova", "Prova de Roupa I", { estrela: true });
const APROVADO = dest("aprovado", "Aprovado");
const STAND_BY = dest("stand_by", "Stand By");
const destinos = (seguir: DestinoCorvo[], manuais: DestinoCorvo[] = []): DestinosCorvo => ({ seguir, manuais, atual: "a" });

const base: EstadoCorvo = {
  fase: "kanban", destinos: null, destinoEscolhido: null, itensDestino: [], acaoDestino: null,
  explosao: [], ordem: [], lancar: [], silenciado: false, refNaHora: false, contadorAnterior: null,
};
const est = (o: Partial<EstadoCorvo>): EstadoCorvo => ({ ...base, ...o });

describe("falaDoCorvo — lancado", () => {
  it("card lançado: tudo vazio, contador 0, sem balão", () => {
    const f = falaDoCorvo(est({
      fase: "lancado", destinos: destinos([PROVA, APROVADO]), itensDestino: itens("A", "B"), explosao: itens("C"), ordem: itens("D"),
      lancar: itens("E"), acaoDestino: "fixar", refNaHora: true,
    }));
    expect(f).toEqual({ contador: 0, balao: null, precisaEscolher: false, blocos: [], pronto: null });
  });
});

describe("falaDoCorvo — escolher o destino", () => {
  it("2+ destinos sem escolha: precisaEscolher e o balão pergunta para onde vai", () => {
    const f = falaDoCorvo(est({ destinos: destinos([PROVA, APROVADO]), itensDestino: itens("A", "B") }));
    expect(f.precisaEscolher).toBe(true);
    expect(f.balao).toBe("Este card pode seguir para 2 lugares. Toque em mim e me diga para onde vai!");
    expect(f.contador).toBe(2); // itens do ★ enquanto ele não escolhe
  });

  it("3 destinos: o n da frase é o nº de destinos em `seguir` (os manuais não contam)", () => {
    const f = falaDoCorvo(est({ destinos: destinos([PROVA, APROVADO, dest("c", "C")], [STAND_BY]), itensDestino: itens("A") }));
    expect(f.balao).toBe("Este card pode seguir para 3 lugares. Toque em mim e me diga para onde vai!");
  });

  it("com destino escolhido deixa de precisar escolher e fala do escolhido", () => {
    const f = falaDoCorvo(est({ destinos: destinos([PROVA, APROVADO]), destinoEscolhido: "aprovado", itensDestino: itens("X") }));
    expect(f.precisaEscolher).toBe(false);
    expect(f.balao).toBe('Falta 1 para ir para "Aprovado": X.');
  });

  it("1 destino só: não precisa escolher (fala direto do ★)", () => {
    const f = falaDoCorvo(est({ destinos: destinos([PROVA]), itensDestino: itens("A", "B") }));
    expect(f.precisaEscolher).toBe(false);
    expect(f.balao).toBe('Faltam 2 para ir para "Prova de Roupa I": A e B.');
  });

  // T5 (decisão do coordenador): a Config da Loja pode deixar o card só com saídas laterais; o corvo pergunta e lista os manuais
  // (a janela não inventa lista própria) — `seguir` vazio + `manuais` cheios + sem escolha = precisa escolher
  it("só destinos manuais (seguir vazio), sem escolha: PRECISA escolher e o balão pergunta (conta os manuais)", () => {
    const f = falaDoCorvo(est({ destinos: destinos([], [STAND_BY, dest("reprovado", "Reprovado")]) }));
    expect(f.precisaEscolher).toBe(true);
    expect(f.balao).toBe("Este card pode ir para 2 lugares (só movendo à mão). Toque em mim e me diga para onde vai!");
    expect(f.pronto).toBeNull();
  });

  it("só 1 destino manual: pergunta no singular (nunca '1 lugares')", () => {
    const f = falaDoCorvo(est({ destinos: destinos([], [STAND_BY]) }));
    expect(f.precisaEscolher).toBe(true);
    expect(f.balao).toBe("Este card pode ir para 1 lugar (só movendo à mão). Toque em mim e me diga para onde vai!");
  });

  it("só manuais E já escolheu um deles: deixa de perguntar e fala do escolhido", () => {
    const f = falaDoCorvo(est({ destinos: destinos([], [STAND_BY]), destinoEscolhido: "stand_by", itensDestino: itens("Z") }));
    expect(f.precisaEscolher).toBe(false);
    expect(f.blocos.map((b) => b.titulo)).toEqual(['Para ir para "Stand By"']);
    expect(f.balao).toBe('Falta 1 para ir para "Stand By": Z.');
  });

  it("nenhum destino (seguir e manuais vazios, ex.: a lista da Config não deixa nenhum): não pergunta, sem 'Pronto!' e sem balão", () => {
    const f = falaDoCorvo(est({ destinos: destinos([], []), contadorAnterior: null }));
    expect(f.precisaEscolher).toBe(false);
    expect(f.pronto).toBeNull();
    expect(f.balao).toBeNull();
    expect(f.blocos).toEqual([]);
  });

  it("só manuais com a Explosão pendente: o ativo é a Explosão (não pergunta antes de destravar o envio)", () => {
    const f = falaDoCorvo(est({ destinos: destinos([], [STAND_BY]), explosao: itens("Tecido") }));
    expect(f.precisaEscolher).toBe(true); // o seletor da janela continua aparecendo
    expect(f.contador).toBe(1);
    expect(f.balao).toBe("Falta 1 para enviar à Explosão: Tecido.");
  });

  it("só manuais e a pergunta já foi feita (contador igual ao anterior): fica calado", () => {
    const f = falaDoCorvo(est({ destinos: destinos([], [STAND_BY]), contadorAnterior: 0 }));
    expect(f.precisaEscolher).toBe(true);
    expect(f.balao).toBeNull();
  });

  it("o destino escolhido pode ser um manual (Stand By)", () => {
    const f = falaDoCorvo(est({ destinos: destinos([PROVA, APROVADO], [STAND_BY]), destinoEscolhido: "stand_by", itensDestino: itens("Z") }));
    expect(f.blocos.map((b) => b.titulo)).toEqual(['Para ir para "Stand By"']);
  });
});

describe("falaDoCorvo — o destino em jogo: o ★ é seguir[0]", () => {
  // na T1 o ★ (`estrela`) é sempre o 1º de `seguir` (o de menos pendências); a fala usa a POSIÇÃO, nunca o rótulo/ordem alfabética
  const ESTRELA = dest("aprovado", "Aprovado", { estrela: true });
  const OUTRO = dest("prova", "Prova de Roupa I");

  it("2+ destinos SEM escolha: o bloco, o contador e o balão de pendência falam do seguir[0], não do outro", () => {
    const f = falaDoCorvo(est({ destinos: destinos([ESTRELA, OUTRO], [STAND_BY]), itensDestino: itens("A", "B") }));
    expect(f.blocos.map((b) => b.titulo)).toEqual(['Para ir para "Aprovado"']);
    expect(f.contador).toBe(2); // os itens do ★ (`itensDestino` é o do destino em jogo)
    // o balão pergunta (precisaEscolher) em vez de listar os itens do ★
    expect(f.balao).toBe("Este card pode seguir para 2 lugares. Toque em mim e me diga para onde vai!");
  });

  it("o destino MANUAL nunca é o ★: sem `seguir` e sem escolha, não há bloco de destino", () => {
    const f = falaDoCorvo(est({ destinos: destinos([], [STAND_BY, dest("reprovado", "Reprovado")]), itensDestino: itens("X") }));
    expect(f.blocos).toEqual([]);
    expect(f.contador).toBe(0);
  });

  it("escolha que não existe mais (nem em `seguir` nem em `manuais`): recua para o ★ — o bloco é o do seguir[0]", () => {
    const f = falaDoCorvo(est({ destinos: destinos([ESTRELA, OUTRO], [STAND_BY]), destinoEscolhido: "coluna_que_sumiu", itensDestino: itens("A") }));
    expect(f.blocos.map((b) => b.titulo)).toEqual(['Para ir para "Aprovado"']);
    expect(f.contador).toBe(1);
    // (o `precisaEscolher` desse caso não é contrato: o hook nunca passa escolha inexistente — `lerDestinoLembrado` devolve null; ver o teste de fluxo abaixo)
  });

  it("fluxo do hook: o destino lembrado sumiu da lista -> `lerDestinoLembrado` devolve null -> o corvo volta a PERGUNTAR e fala do ★", () => {
    const lembrado = gravarDestinoLembrado([], "m1", "prova", "desenho");
    // o destino lembrado ("prova") ainda existe: o corvo usa a escolha
    const valido = lerDestinoLembrado(lembrado, "m1", "desenho", ["aprovado", "prova"]);
    expect(valido).toBe("prova");
    expect(falaDoCorvo(est({ destinos: destinos([ESTRELA, OUTRO]), destinoEscolhido: valido, itensDestino: itens("A") })).blocos[0].titulo).toBe('Para ir para "Prova de Roupa I"');
    // a config da loja mudou e "prova" não é mais destino: a escolha antiga não vale
    const sumiu = lerDestinoLembrado(lembrado, "m1", "desenho", ["aprovado", "stand_by"]);
    expect(sumiu).toBeNull();
    const f = falaDoCorvo(est({ destinos: destinos([ESTRELA, dest("c", "C")], [STAND_BY]), destinoEscolhido: sumiu, itensDestino: itens("A", "B") }));
    expect(f.precisaEscolher).toBe(true);
    expect(f.blocos.map((b) => b.titulo)).toEqual(['Para ir para "Aprovado"']);
    expect(f.balao).toBe("Este card pode seguir para 2 lugares. Toque em mim e me diga para onde vai!");
  });
});

describe("falaDoCorvo — o que falta (destino único)", () => {
  const um = (labels: string[], o: Partial<EstadoCorvo> = {}) => falaDoCorvo(est({ destinos: destinos([PROVA]), itensDestino: itens(...labels), ...o }));

  it("faltam 3: lista com 'e' no último", () => {
    const f = um(["A", "B", "C"]);
    expect(f.contador).toBe(3);
    expect(f.balao).toBe('Faltam 3 para ir para "Prova de Roupa I": A, B e C.');
    expect(f.pronto).toBeNull();
  });

  it("falta 1 (singular) e faltam 2", () => {
    expect(um(["A"]).balao).toBe('Falta 1 para ir para "Prova de Roupa I": A.');
    expect(um(["A", "B"]).balao).toBe('Faltam 2 para ir para "Prova de Roupa I": A e B.');
  });

  it("mais de 3: só 3 nomes + 'e mais N'", () => {
    expect(um(["A", "B", "C", "D"]).balao).toBe('Faltam 4 para ir para "Prova de Roupa I": A, B, C e mais 1.');
    expect(um(["A", "B", "C", "D", "E", "F"]).balao).toBe('Faltam 6 para ir para "Prova de Roupa I": A, B, C e mais 3.');
  });

  it("só fala quando o contador MUDA em relação ao anterior", () => {
    expect(um(["A", "B", "C"], { contadorAnterior: 3 }).balao).toBeNull();
    expect(um(["A", "B", "C"], { contadorAnterior: 4 }).balao).toBe('Faltam 3 para ir para "Prova de Roupa I": A, B e C.');
    expect(um(["A", "B", "C"], { contadorAnterior: null }).balao).not.toBeNull();
    expect(um(["A", "B", "C"], { contadorAnterior: 3 }).contador).toBe(3); // o contador segue
  });

  it("o bloco do destino: título e subtítulo literais (singular/plural)", () => {
    const f1 = um(["A"]);
    expect(f1.blocos).toHaveLength(1);
    expect(f1.blocos[0]).toMatchObject({ id: "destino", titulo: 'Para ir para "Prova de Roupa I"', subtitulo: "Pelos requisitos da Config da Loja · 1 item" });
    expect(um(["A", "B", "C"]).blocos[0].subtitulo).toBe("Pelos requisitos da Config da Loja · 3 itens");
    expect(um(["A", "B"]).blocos[0].itens.map((i) => i.label)).toEqual(["A", "B"]);
  });
});

describe("falaDoCorvo — o ponto final do rótulo não dobra no balão (S-2)", () => {
  it("1 item cujo texto já termina em ponto (o gate da Ordem): um ponto só no balão; o item da janela fica como está", () => {
    const f = falaDoCorvo(est({ fase: "fora_kanban", ordem: itens(TEXTO_GATE_ORDEM) }));
    expect(f.balao).toBe('Falta 1 para enviar a Ordem de Criação: Defina o Status como "Em desenvolvimento" ou "Aprovado".');
    expect(f.blocos[0].itens[0].label).toBe(TEXTO_GATE_ORDEM); // na janela o texto é o de sempre, com o ponto
  });

  it("vários itens com ponto (Lançar): o ponto sai também no MEIO da lista, e o balão termina com um ponto só", () => {
    const f = falaDoCorvo(est({ fase: "fora_kanban", lancar: itens(TEXTO_LANCAR_CQ, TEXTO_LANCAR_DATA) }));
    expect(f.balao).toBe("Faltam 2 para lançar: Confirme o Controle de Qualidade (Pré e, se houver acabamento, o Pós) e Preencha a Data de Lançamento Real.");
    expect(f.balao).not.toMatch(/\.\./);
    expect(f.balao).not.toMatch(/\)\.\s/);
    expect(f.blocos[0].itens.map((i) => i.label)).toEqual([TEXTO_LANCAR_CQ, TEXTO_LANCAR_DATA]);
  });

  it("3 itens e o 'e mais N' (mais de 3): nenhum ponto no meio, um só no fim", () => {
    const tres = falaDoCorvo(est({ fase: "fora_kanban", lancar: itens(TEXTO_LANCAR_CQ, TEXTO_LANCAR_MO, TEXTO_LANCAR_DATA) }));
    expect(tres.balao).toBe(
      "Faltam 3 para lançar: Confirme o Controle de Qualidade (Pré e, se houver acabamento, o Pós), Aprove a mão de obra de todos os serviços (na seção Preço e Custos) e Preencha a Data de Lançamento Real.",
    );
    const quatro = falaDoCorvo(est({ fase: "fora_kanban", lancar: itens("A.", "B.", "C.", "D.") }));
    expect(quatro.balao).toBe("Faltam 4 para lançar: A, B, C e mais 1.");
  });

  it("nome de COLUNA terminado em ponto (texto livre da loja): o 'Pronto!' do balão e da janela também não dobra o ponto", () => {
    const semana = dest("sem2", "Sem. 2.");
    const f = falaDoCorvo(est({ destinos: destinos([semana]), acaoDestino: "fixar" }));
    expect(f.balao).toBe("Pronto! Pode arrastar o card para Sem. 2.");
    expect(f.pronto).toBe("Pronto! Pode arrastar o card para Sem. 2.");
    const solta = falaDoCorvo(est({ destinos: destinos([semana]), acaoDestino: "soltar" }));
    expect(solta.balao).toBe("Pronto! O card já está indo para Sem. 2.");
    // o título do bloco (entre aspas) não é tocado e o balão de pendência fecha com um ponto só
    const falta = falaDoCorvo(est({ destinos: destinos([semana]), itensDestino: itens("A") }));
    expect(falta.balao).toBe('Falta 1 para ir para "Sem. 2.": A.');
    expect(falta.blocos[0].titulo).toBe('Para ir para "Sem. 2."');
  });

  it("rótulo SEM ponto no fim fica como estava (o catálogo e a Explosão não terminam em ponto)", () => {
    expect(falaDoCorvo(est({ fase: "fora_kanban", ordem: itens("Defina a Coleção") })).balao).toBe("Falta 1 para enviar a Ordem de Criação: Defina a Coleção.");
    // ponto no MEIO do texto não é tocado
    expect(falaDoCorvo(est({ fase: "fora_kanban", ordem: itens("Nº 1. Defina") })).balao).toBe("Falta 1 para enviar a Ordem de Criação: Nº 1. Defina.");
  });
});

describe("falaDoCorvo — explosão, ordem, lançar (blocos e quem fala)", () => {
  it("explosão pendente vence o destino no balão; blocos na ordem explosao, destino, lancar", () => {
    const f = falaDoCorvo(est({
      destinos: destinos([PROVA]), itensDestino: itens("D1", "D2"), explosao: itens("X"), lancar: itens("L1"),
    }));
    expect(f.contador).toBe(1);
    expect(f.balao).toBe("Falta 1 para enviar à Explosão: X.");
    expect(f.blocos.map((b) => b.id)).toEqual(["explosao", "destino", "lancar"]);
    expect(f.blocos.map((b) => b.titulo)).toEqual(["Para enviar à Explosão", 'Para ir para "Prova de Roupa I"', "Para lançar"]);
  });

  it("explosão pendente também vence a pergunta 'para onde vai' (o que destrava o próximo passo é a Explosão)", () => {
    const f = falaDoCorvo(est({ destinos: destinos([PROVA, APROVADO]), itensDestino: itens("D1"), explosao: itens("X", "Y") }));
    expect(f.precisaEscolher).toBe(true); // o seletor continua aparecendo
    expect(f.balao).toBe("Faltam 2 para enviar à Explosão: X e Y.");
    expect(f.contador).toBe(2);
  });

  it("fora do kanban: o bloco ativo é a Ordem de Criação e os destinos são IGNORADOS", () => {
    const f = falaDoCorvo(est({
      fase: "fora_kanban", ordem: itens("Status"), destinos: destinos([PROVA, APROVADO]), itensDestino: itens("D1", "D2"), acaoDestino: "fixar",
    }));
    expect(f.precisaEscolher).toBe(false);
    expect(f.contador).toBe(1);
    expect(f.balao).toBe("Falta 1 para enviar a Ordem de Criação: Status.");
    expect(f.blocos.map((b) => b.id)).toEqual(["ordem"]);
    expect(f.blocos[0].titulo).toBe("Para enviar a Ordem de Criação");
    expect(f.pronto).toBeNull();
  });

  it("fora do kanban SEM pendência de ordem, mas com a Explosão pendente: o ativo é a Explosão (destinos seguem ignorados)", () => {
    const f = falaDoCorvo(est({
      fase: "fora_kanban", explosao: itens("X", "Y"), lancar: itens("L1"), destinos: destinos([PROVA, APROVADO]), itensDestino: itens("D1"), acaoDestino: "fixar",
    }));
    expect(f.precisaEscolher).toBe(false);
    expect(f.contador).toBe(2);
    expect(f.balao).toBe("Faltam 2 para enviar à Explosão: X e Y.");
    expect(f.blocos.map((b) => b.id)).toEqual(["explosao", "lancar"]);
    expect(f.pronto).toBeNull();
  });

  it("fora do kanban SEM ordem e SEM Explosão, com pendência de lançar: o ativo é o lançamento", () => {
    const f = falaDoCorvo(est({ fase: "fora_kanban", lancar: itens("Data", "CQ", "M.O."), destinos: destinos([PROVA]), itensDestino: itens("D1"), acaoDestino: "fixar" }));
    expect(f.contador).toBe(3);
    expect(f.balao).toBe("Faltam 3 para lançar: Data, CQ e M.O."); // o rótulo "M.O." já trazia o ponto: antes saía "M.O.." (o ponto dobrado que o S-2 corrige)
    expect(f.blocos.map((b) => b.id)).toEqual(["lancar"]);
    expect(f.pronto).toBeNull();
  });

  it("fora do kanban com Ordem E Explosão pendentes: a Ordem vem primeiro", () => {
    const f = falaDoCorvo(est({ fase: "fora_kanban", ordem: itens("Status"), explosao: itens("X"), lancar: itens("L1") }));
    expect(f.contador).toBe(1);
    expect(f.balao).toBe("Falta 1 para enviar a Ordem de Criação: Status.");
    expect(f.blocos.map((b) => b.id)).toEqual(["ordem", "explosao", "lancar"]);
  });

  it("fora do kanban sem pendência de ordem: nada a dizer", () => {
    const f = falaDoCorvo(est({ fase: "fora_kanban", destinos: destinos([PROVA]), itensDestino: [], acaoDestino: "fixar" }));
    expect(f).toEqual({ contador: 0, balao: null, precisaEscolher: false, blocos: [], pronto: null, conferencia: "ok" });
  });

  it("sem destino nenhum (última coluna) e com pendência de lançar: o corvo fala do lançamento", () => {
    const f = falaDoCorvo(est({ destinos: destinos([]), lancar: itens("Data", "CQ") }));
    expect(f.contador).toBe(2);
    expect(f.balao).toBe("Faltam 2 para lançar: Data e CQ.");
    expect(f.blocos.map((b) => b.id)).toEqual(["lancar"]);
    expect(f.blocos[0].titulo).toBe("Para lançar");
    expect(f.pronto).toBeNull();
  });

  it("o bloco só aparece com itens: destino sem item não vira bloco", () => {
    const f = falaDoCorvo(est({ destinos: destinos([PROVA]), itensDestino: [], acaoDestino: "fixar", lancar: itens("L1") }));
    expect(f.blocos.map((b) => b.id)).toEqual(["lancar"]);
  });
});

describe("falaDoCorvo — pronto", () => {
  const pronto = (acao: AcaoDrop | null, o: Partial<EstadoCorvo> = {}) =>
    falaDoCorvo(est({ destinos: destinos([PROVA]), itensDestino: [], acaoDestino: acao, ...o }));

  it("soltar e nada: 'já está indo'", () => {
    for (const a of ["soltar", "nada"] as const) {
      const f = pronto(a);
      expect(f.contador).toBe(0);
      expect(f.pronto).toBe("Pronto! O card já está indo para Prova de Roupa I.");
      expect(f.balao).toBe("Pronto! O card já está indo para Prova de Roupa I.");
    }
  });

  it("fixar: 'Pode arrastar'", () => {
    expect(pronto("fixar").pronto).toBe("Pronto! Pode arrastar o card para Prova de Roupa I.");
  });

  it("as ações que não são 'pronto' (bloquear_*, fora_do_fluxo, null) não geram frase", () => {
    for (const a of ["bloquear_faltando", "bloquear_ja_cumprida", "fora_do_fluxo", null] as const) {
      expect(pronto(a).pronto, String(a)).toBeNull();
      expect(pronto(a).balao, String(a)).toBeNull();
    }
  });

  it("não é 'pronto' enquanto ainda falta algo (contador > 0) nem enquanto a Explosão está pendente", () => {
    expect(pronto("fixar", { itensDestino: itens("A") }).pronto).toBeNull();
    expect(pronto("fixar", { explosao: itens("X") }).pronto).toBeNull();
  });

  it("não é 'pronto' enquanto o usuário não escolheu entre 2+ destinos (o corvo pergunta)", () => {
    const f = pronto("fixar", { destinos: destinos([PROVA, APROVADO]) });
    expect(f.precisaEscolher).toBe(true);
    expect(f.pronto).toBeNull();
    expect(f.balao).toBe("Este card pode seguir para 2 lugares. Toque em mim e me diga para onde vai!");
  });

  it("o pronto usa o rótulo do destino ESCOLHIDO", () => {
    expect(pronto("fixar", { destinos: destinos([PROVA, APROVADO]), destinoEscolhido: "aprovado" }).pronto).toBe("Pronto! Pode arrastar o card para Aprovado.");
  });

  it("só dá o balão 'pronto' quando o contador mudou (veio de 1 → 0)", () => {
    expect(pronto("fixar", { contadorAnterior: 0 }).balao).toBeNull();
    expect(pronto("fixar", { contadorAnterior: 1 }).balao).toBe("Pronto! Pode arrastar o card para Prova de Roupa I.");
  });
});

describe("falaDoCorvo — silenciado [RF-5]", () => {
  it("balão null sempre; o contador segue; o pronto continua preenchido quando 0", () => {
    const falta = falaDoCorvo(est({ silenciado: true, destinos: destinos([PROVA]), itensDestino: itens("A", "B") }));
    expect(falta.balao).toBeNull();
    expect(falta.contador).toBe(2);
    expect(falta.blocos).toHaveLength(1);

    const escolher = falaDoCorvo(est({ silenciado: true, destinos: destinos([PROVA, APROVADO]), itensDestino: itens("A") }));
    expect(escolher.balao).toBeNull();
    expect(escolher.precisaEscolher).toBe(true);

    const ok = falaDoCorvo(est({ silenciado: true, destinos: destinos([PROVA]), acaoDestino: "fixar" }));
    expect(ok.balao).toBeNull();
    expect(ok.contador).toBe(0);
    expect(ok.pronto).toBe("Pronto! Pode arrastar o card para Prova de Roupa I.");
  });

  it("silenciado também cala a REF", () => {
    expect(falaDoCorvo(est({ silenciado: true, refNaHora: true })).balao).toBeNull();
  });
});

describe("falaDoCorvo — REF na hora", () => {
  it("refNaHora com contador 0: 'Agora é hora de escrever a REF.' (vence o 'pronto')", () => {
    const f = falaDoCorvo(est({ refNaHora: true, destinos: destinos([PROVA]), acaoDestino: "fixar" }));
    expect(f.balao).toBe("Agora é hora de escrever a REF.");
    expect(f.pronto).toBe("Pronto! Pode arrastar o card para Prova de Roupa I."); // o `pronto` não some
  });

  it("refNaHora com contador 0 e sem destino nenhum: ainda fala da REF", () => {
    expect(falaDoCorvo(est({ refNaHora: true })).balao).toBe("Agora é hora de escrever a REF.");
  });

  it("a REF é um EVENTO (a transição é do hook): fala mesmo com o contador igual ao anterior", () => {
    expect(falaDoCorvo(est({ refNaHora: true, contadorAnterior: 0 })).balao).toBe("Agora é hora de escrever a REF.");
  });

  it("com contador > 0 vale o contador, não a REF", () => {
    const f = falaDoCorvo(est({ refNaHora: true, destinos: destinos([PROVA]), itensDestino: itens("A") }));
    expect(f.balao).toBe('Falta 1 para ir para "Prova de Roupa I": A.');
  });
});

describe("fraseItem [RF-3] — frases do dono (D6) literais", () => {
  it("sem permissão com 0/1/2/3 nomes = os textos D6 exatos", () => {
    expect(fraseItem(semPermissao([]))).toBe("Você não tem permissão para esse campo. Peça a um administrador da loja.");
    // Literal do dono (D6) — se ele mandar neutralizar o gênero, trocar AQUI e em fraseItem (ver Global Constraints do plano).
    expect(fraseItem(semPermissao(["Gleice"]))).toBe("Você não tem permissão para esse campo, mas Gleice tem, pede para a Gleice!");
    expect(fraseItem(semPermissao(["Gleice", "Marina"]))).toBe("Você não tem permissão para esse campo, mas Gleice ou Marina podem, pede para uma das duas!");
    expect(fraseItem(semPermissao(["Gleice", "Marina", "Paulo"]))).toBe("Você não tem permissão para esse campo, mas Gleice, Marina ou Paulo podem, pede para uma delas!");
  });

  it("mais de 3 nomes (a RPC corta em 3): usa só os 3 primeiros", () => {
    expect(fraseItem(semPermissao(["Gleice", "Marina", "Paulo", "Ana"]))).toBe(
      "Você não tem permissão para esse campo, mas Gleice, Marina ou Paulo podem, pede para uma delas!",
    );
  });

  it("nomes vazios, só espaços e repetidos não contam (nem ocupam um dos 3 lugares)", () => {
    expect(fraseItem(semPermissao(["", "  ", "\t"]))).toBe("Você não tem permissão para esse campo. Peça a um administrador da loja.");
    expect(fraseItem(semPermissao(["Gleice", "Gleice"]))).toBe("Você não tem permissão para esse campo, mas Gleice tem, pede para a Gleice!");
    expect(fraseItem(semPermissao(["", "Gleice", " gleice ", "Marina"]))).toBe("Você não tem permissão para esse campo, mas Gleice ou Marina podem, pede para uma das duas!");
    // repetidos saem ANTES do corte em 3: o 4º nome distinto ainda é o 3º citado
    expect(fraseItem(semPermissao(["Gleice", "Gleice", "Marina", "", "Paulo", "Ana"]))).toBe(
      "Você não tem permissão para esse campo, mas Gleice, Marina ou Paulo podem, pede para uma delas!",
    );
  });

  it("página SEM bypass do admin (preço de venda) e ninguém com a permissão: NÃO manda pedir ao administrador da loja (T5, contrato h)", () => {
    const sem = (quemPode: string[]) => item("Preço de venda", { situacao: "sem_permissao", quemPode, semAdminDaLoja: true });
    expect(fraseItem(sem([]))).toBe("Você não tem permissão para esse campo. Só o administrador do sistema pode liberar esse acesso.");
    expect(fraseItem(sem(["", "  "]))).toBe("Você não tem permissão para esse campo. Só o administrador do sistema pode liberar esse acesso.");
    // com nomes a frase do dono vale como sempre
    expect(fraseItem(sem(["Gleice"]))).toBe("Você não tem permissão para esse campo, mas Gleice tem, pede para a Gleice!");
    // e a marca é só para a falta de permissão
    expect(fraseItem(item("X", { situacao: "pode", semAdminDaLoja: true }))).toBe("você pode preencher");
    expect(fraseItem(item("X", { situacao: "travado", motivo: "travado porque o custo está fechado", semAdminDaLoja: true }))).toBe("travado porque o custo está fechado");
  });

  it("pode → 'você pode preencher'; travado → o motivo", () => {
    expect(fraseItem(item("X"))).toBe("você pode preencher");
    expect(fraseItem(item("X", { situacao: "travado", motivo: "travado porque o card já foi enviado à Explosão" }))).toBe("travado porque o card já foi enviado à Explosão");
  });

  it("travado sem motivo (não deveria acontecer) não devolve null nem 'undefined'", () => {
    const s = fraseItem(item("X", { situacao: "travado", motivo: null }));
    expect(typeof s).toBe("string");
    expect(s.length).toBeGreaterThan(0);
  });
});

describe("fraseItem — a consulta de 'quem pode' ainda não respondeu (S-1)", () => {
  const CURTA = "Você não tem permissão para esse campo.";
  const incerto = (over: Partial<ItemFala> = {}) => item("Campo", { situacao: "sem_permissao", quemPode: [], quemPodeIncerto: true, ...over });

  it("sem resposta (ainda carregando ou deu erro): só a frase curta, sem 'administrador da loja' e sem 'administrador do sistema'", () => {
    expect(fraseItem(incerto())).toBe(CURTA);
    expect(fraseItem(incerto({ semAdminDaLoja: true }))).toBe(CURTA); // nem a frase do preço de venda
  });

  it("com a resposta vazia de verdade as frases de sempre ficam IGUAIS", () => {
    expect(fraseItem(semPermissao([]))).toBe("Você não tem permissão para esse campo. Peça a um administrador da loja.");
    expect(fraseItem(item("X", { situacao: "sem_permissao", quemPode: [], semAdminDaLoja: true, quemPodeIncerto: false })))
      .toBe("Você não tem permissão para esse campo. Só o administrador do sistema pode liberar esse acesso.");
  });

  it("se há nomes, eles valem (a marca de 'sem resposta' só troca a frase de 'ninguém')", () => {
    expect(fraseItem(incerto({ quemPode: ["Gleice"] }))).toBe("Você não tem permissão para esse campo, mas Gleice tem, pede para a Gleice!");
  });

  it("a frase própria (Lacrado) e as outras situações não mudam", () => {
    expect(fraseItem(incerto({ frasePermissao: "Peça ao administrador do sistema." }))).toBe("Peça ao administrador do sistema.");
    expect(fraseItem(item("X", { situacao: "pode", quemPodeIncerto: true }))).toBe("você pode preencher");
  });
});

describe("textos fixos", () => {
  it("literais do plano", () => {
    expect(TEXTO_PERGUNTA).toBe("Precisa de ajuda?");
    expect(TEXTO_PERGUNTA_SUB).toBe("Te mostro o que falta para este card seguir.");
    expect(TEXTO_ESCOLHER).toBe("Para qual coluna você quer levar o card?");
    expect(TEXTO_SILENCIAR).toBe("Silenciar");
    expect(TEXTO_VOLTAR_FALAR).toBe("Voltar a falar");
    expect(TEXTO_TROCAR_DESTINO).toBe("trocar destino");
  });
});

describe("fala.ts é PURO", () => {
  it("sem import de React nem de Supabase (só `import type` de módulos puros)", () => {
    const fonte = readFileSync("src/lib/corvo/fala.ts", "utf8");
    const destinosDeImport = [...fonte.matchAll(/^import\s[^;]*?from\s+["']([^"']+)["']/gms)].map((m) => m[1]);
    expect(destinosDeImport.length).toBeGreaterThan(0);
    for (const d of destinosDeImport) expect(d, `import de ${d}`).not.toMatch(/react|supabase|tanstack|^@\/hooks|^@\/integrations/i);
    // os imports são todos de TIPO (apagados no build): nada de runtime entra por eles
    expect(fonte).not.toMatch(/^import\s+(?!type\b)/m);
    expect(fonte).not.toMatch(/\buse[A-Z]\w+\(/); // nenhum hook
  });
});
