// Manual × E1 "grade única do card" — REESCRITA do delta da sobra (D8, 16/dez/2026). O texto do Manual descreve o que as telas e o banco FAZEM de verdade:
//  · a sobra pela proporção NÃO é repartida (74 em 1-2-3-3 = 8/16/24/24, sobram 2); o total digitado fica gravado e só grava com a confirmação do diálogo;
//  · as 5 mensagens da cor (ordem fixa), "Confirmado por", o aviso com o nome de quem colocou o total, a Auditoria "Confirmou sobra";
//  · quem lê o total (74) e quem lê os tamanhos (72); a reserva de aviamento (74 até o envio para o PCP; depois dele a reserva some); o Salvar espera a distribuição por loja;
//  · distribuição por loja, Produto Acabado/Importado, OC de PA e Direcionamento por % continuam repartindo (a soma fecha, nunca sobra);
//  · os achados da revisão da T11 (Ruling 61): empate "1º tamanho" fora, "atende a" não "vira manual", Replicar leva a cor de 0 pç, Base só naquela loja, etc.
// Desenho: docs/superpowers/specs/2026-12-15-e1-grade-unica-design.md (§5, §8, §13). Textos das mensagens: src/lib/grade-sobra.ts (`textoEstado`, `TEXTOS_SOBRA`).
// Padrão de `manual-status-lacrado-molde.test.ts`.
import { describe, it, expect } from "vitest";
import { conteudoDaTela, CONTEUDO_TELAS } from "@/lib/manual/tipos-conteudo";

const txt = (pageKey: string) => JSON.stringify(conteudoDaTela(pageKey));
const secao = (pageKey: string, id: string) => conteudoDaTela(pageKey).find((s) => s.id === id);
const verbete = (pageKey: string, secaoId: string, campo: string) => secao(pageKey, secaoId)?.campos?.find((c) => c.campo === campo);
const ajuda = (pageKey: string, secaoId: string, campo: string) => {
  const v = verbete(pageKey, secaoId, campo);
  expect(v, `${pageKey} › ${secaoId} › ${campo}`).toBeTruthy();
  return JSON.stringify(v!.ajuda);
};
const introDe = (pageKey: string, secaoId: string) => JSON.stringify(secao(pageKey, secaoId)?.intro ?? []);
/** Os itens do 1º bloco "lista" ou "passos" de um verbete (na ordem em que aparecem na tela). */
const itensDe = (pageKey: string, secaoId: string, campo: string, tipo: "lista" | "passos"): string[] => {
  const v = verbete(pageKey, secaoId, campo);
  expect(v, `${pageKey} › ${secaoId} › ${campo}`).toBeTruthy();
  const b = v!.ajuda.find((x) => x.tipo === tipo) as { itens: string[] } | undefined;
  expect(b, `${campo}: bloco ${tipo}`).toBeTruthy();
  return b!.itens;
};

const PLAN = "criacao_planejamento";
const PT = "criacao_plan_tecido";

// Todos os verbetes que a E1 escreve ou reescreve (as guardas de jargão e dos ditos que saíram valem para TODOS).
const VERBETES_E1: Array<[string, string, string]> = [
  [PLAN, "bom", "grade"],
  [PLAN, "bom", "grade_sobra"],
  [PLAN, "bom", "grade_avisos"],
  [PLAN, "bom", "grade_espera"],
  [PLAN, "bom", "grade_cor_nova"],
  [PLAN, "bom", "grade_quem_le"],
  [PLAN, "bom", "grade_por_fase"],
  [PT, "como-usar", "distribuir-passos"],
  [PT, "como-usar", "replicar-passos"],
  [PT, "como-usar", "criar-cards"],
  [PT, "como-usar", "salvar-passos"],
  [PT, "como-usar", "grade-cor"],
  [PT, "modo-plano", "cor_do_grupo"],
  [PT, "distribuir", "distribuir"],
  [PT, "distribuir", "distribuir_refeita"],
  [PT, "distribuir", "atende_a"],
  ["criacao_produto_acabado", "variantes-grade", "grade_proporcao"],
  ["criacao_produto_importado", "variantes-grade", "grade_proporcao"],
  ["entrada_oc_p_acabado", "produtos", "grade_variantes"],
  ["producao_direcionamento", "distribuir-ref", "preencher"],
  ["producao_direcionamento", "distribuir-ref", "regras_percentual"],
];
const textoE1 = () => VERBETES_E1.map(([t, s, c]) => ajuda(t, s, c)).join(" ") + " " + introDe(PT, "replicar");

describe("Manual — Planejamento › Grade: a conta sem repartir a sobra", () => {
  it("'grade': 74 em 1-2-3-3 = 8/16/24/24 (72), sobram 2 em vermelho, o total digitado (74) fica gravado", () => {
    const t = ajuda(PLAN, "bom", "grade");
    expect(t).toMatch(/74 peças na proporção 1-2-3-3/);
    expect(t).toMatch(/8\/16\/24\/24/);
    expect(t).toMatch(/72 peças/);
    expect(t).toMatch(/sobram 2 peças/);
    expect(t).toMatch(/Sobram 2 peças pela proporção nesse total/); // o aviso vermelho
    expect(t).toMatch(/não é repartida/);
    expect(t).toMatch(/total digitado \(74\)/);
    expect(t).toMatch(/pedido de tecido/);
    expect(t).toMatch(/custo/);
    // a proporção entra na menor forma; total menor que a soma dos pesos; sem proporção; mudar a proporção mantém o total
    expect(t).toMatch(/menor forma/);
    expect(t).toMatch(/2-4-6-6 vale como 1-2-3-3/);
    expect(t).toMatch(/5 peças em 1-2-3-3/);
    // a conta é por LOTES inteiros da proporção (1-2-3-3 = lote de 9): 74 = 8 lotes + 2; 80 = 8 lotes + 8 (NÃO o piso de cada fatia, que daria 8/17/26/26)
    expect(t).toMatch(/lotes inteiros/);
    expect(t).toMatch(/lote de 9 peças/);
    expect(t).toMatch(/80 peças também são 8 lotes \(8\/16\/24\/24\) e sobram 8/);
    expect(t).toMatch(/sobra é sempre menor que um lote/);
    expect(t).not.toMatch(/parte inteira que cabe no total/);
    expect(t).toMatch(/Sem proporção[^"]*por igual/);
    expect(t).toMatch(/mudar a proporção[^"]*mantém o total/i);
  });

  it("'grade': total e tamanhos têm de bater, salvo a sobra confirmada; a mesma conta no Plan. Tecido; PA/PI/OC/Direcionamento/distribuição por loja seguem repartindo (a soma fecha)", () => {
    const t = ajuda(PLAN, "bom", "grade");
    expect(t).toMatch(/têm de bater[^"]*única exceção[^"]*sobra pela proporção/);
    expect(t).toMatch(/Plan\. Tecido/);
    for (const tela of ["Produto Acabado", "Produto Importado", "OC de Produto Acabado", "distribuição por loja", "Direcionamento"]) expect(t, tela).toContain(tela);
    expect(t).toMatch(/não deixam sobra/);
    expect(t).toMatch(/soma sempre fecha/);
    // o CAD não "divide" um total pela proporção: não entra na lista das telas que dividem
    expect(t).not.toMatch(/Plan\. Tecido, CAD/);
  });
});

describe("Manual — a sobra pela proporção: aviso vermelho, diálogo de confirmação, 'Confirmado por' e Auditoria", () => {
  const t = () => ajuda(PLAN, "bom", "grade_sobra");

  it("o diálogo (foto, nome, SKU, proporção, total editável, grade; Confirmar/Cancelar) abre no Salvar, vale nos dois caminhos e no Criar card", () => {
    expect(t()).toMatch(/Sobram 2 peças pela proporção nesse total/);
    expect(t()).toMatch(/Confirmar a sobra pela proporção\?/);
    for (const parte of ["foto", "nome do modelo", "SKU", "proporção", "total", "grade"]) expect(t(), parte).toContain(parte);
    // Ruling 83: o campo SKU do diálogo mostra a REF do produto por enquanto — o Manual não promete mais do que a tela entrega
    expect(t()).toMatch(/o SKU \(por enquanto, a REF do produto\)/);
    expect(ajuda(PT, "como-usar", "salvar-passos")).toMatch(/SKU \(por enquanto, a REF do produto\)/);
    expect(t()).toMatch(/croqui[^"]*desenho técnico[^"]*referência/); // a hierarquia da foto
    expect(t()).toMatch(/editar ali mesmo/);
    expect(t()).toMatch(/sai da lista/);
    expect(t()).toMatch(/“Confirmar”[^"]*grava/);
    expect(t()).toMatch(/“Cancelar”[^"]*não grava nada/);
    expect(t()).toMatch(/Sheet do Planejamento[^"]*Plan\. Tecido/);
    expect(t()).toMatch(/Criar card\(s\)/);
    expect(t()).toMatch(/não pergunta nada/); // a cor âmbar (repartida antes) não abre o diálogo
    expect(t()).toMatch(/no “Criar card\(s\)” do Plan\. Tecido a cor em âmbar também entra/); // …mas no Criar cards ela entra (o card novo é calculado pela regra nova)
    // é um DIÁLOGO ("quadro" já é o kanban no Manual)
    expect(t()).toMatch(/diálogo “Confirmar a sobra pela proporção\?”/);
    expect(t()).not.toMatch(/quadro/);
    expect(ajuda(PT, "como-usar", "salvar-passos")).not.toMatch(/quadro/);
    expect(ajuda(PT, "como-usar", "criar-cards")).not.toMatch(/quadro/);
  });

  it("'Confirmado por': depois de confirmar, em cinza; some quando o total ou a proporção mudam; o próximo Salvar pede de novo", () => {
    expect(t()).toMatch(/Confirmado por NOME em dd\/mm\/aaaa · sobram 2/);
    expect(t()).toMatch(/cinza/);
    expect(t()).toMatch(/total ou a proporção mudarem[^"]*“Confirmado por” some/);
    expect(t()).toMatch(/pede a confirmação de novo/);
  });

  it("Duplicar grava a confirmação em nome de quem duplicou; Replicar leva a confirmação original", () => {
    expect(t()).toMatch(/Duplicar[^"]*nome de quem duplicou/);
    expect(t()).toMatch(/Replicar[^"]*confirmação original/);
  });

  it("Auditoria: 'Confirmou sobra', com os filtros de entidade Grade e Plan. Tecido", () => {
    expect(t()).toMatch(/Auditoria/);
    expect(t()).toMatch(/“Confirmou sobra”/);
    expect(t()).toMatch(/entidade “Grade”/);
    expect(t()).toMatch(/“Plan\. Tecido”/);
  });
});

describe("Manual — as 5 mensagens da cor, com o texto exato e na ordem", () => {
  it("'grade_avisos': não fecha > Sobram > Confirmado por > não se encaixa (com o nome de quem colocou o total) > fora da proporção", () => {
    const itens = itensDe(PLAN, "bom", "grade_avisos", "lista");
    expect(itens).toHaveLength(5);
    expect(itens[0]).toMatch(/^“não fecha” \(vermelho\)/);
    expect(itens[0]).toMatch(/A grade de Azul não fecha: total 91, tamanhos somam 90/);
    expect(itens[0]).toMatch(/não é a sobra pela proporção/);
    expect(itens[0]).toMatch(/com o cálculo automático desligado — a proporção que mudou depois de uma confirmação/); // ligado, mudar a proporção refaz os tamanhos
    expect(itens[0]).toMatch(/com ele ligado, mudar a proporção refaz os tamanhos e a sobra volta a aparecer em vermelho/);
    expect(itens[1]).toMatch(/^“Sobram 2 peças pela proporção nesse total” \(vermelho\)/);
    expect(itens[2]).toMatch(/^“Confirmado por NOME em dd\/mm\/aaaa · sobram 2” \(cinza\)/);
    expect(itens[3]).toMatch(/^“NOME, esta cor está com total que não se encaixa na proporção, sobrando 2 peças\.” \(âmbar\)/);
    expect(itens[3]).toMatch(/quem colocou esse total/);
    expect(itens[3]).toMatch(/“Esta cor está com/); // sem o nome conhecido
    expect(itens[3]).toMatch(/não mudam sozinhas/); // as cores já repartidas
    expect(itens[3]).toMatch(/8\/16\/25\/25/);
    expect(itens[4]).toMatch(/^“fora da proporção” \(âmbar\)/);
    expect(itens[4]).toMatch(/12\/18\/30\/30/); // exemplo que SE ENCAIXA (90); 10/20/30/31 = 91 já é "não se encaixa"
    expect(itens[4]).toMatch(/pode salvar/);
    const t = ajuda(PLAN, "bom", "grade_avisos");
    expect(t).toMatch(/uma de cada vez|um aviso, o primeiro/);
    expect(t).not.toMatch(/10\/20\/30\/31 dão total 91/); // o exemplo velho do "fora da proporção"
  });

  it("'grade_avisos': cor distribuída por loja nunca tem sobra; 'fora da proporção' só com célula corrigida à mão", () => {
    const t = ajuda(PLAN, "bom", "grade_avisos");
    expect(t).toMatch(/distribuída por loja nunca há sobra/);
    expect(t).toMatch(/fora da proporção[^"]*célula[^"]*à mão/);
  });

  it("o Salvar espera a distribuição por loja carregar; se falhar, 'Tentar de novo'", () => {
    const t = ajuda(PLAN, "bom", "grade_espera");
    expect(t).toMatch(/Carregando a distribuição por loja… A grade e o Salvar esperam\./);
    expect(t).toMatch(/Não foi possível carregar os dados\. O Salvar fica travado até carregar\./);
    expect(t).toMatch(/Tentar de novo/);
  });
});

describe("Manual — quem lê o total (74) e quem lê os tamanhos (72)", () => {
  it("'grade_quem_le': tecido, pedido, custo, kanban e dashboards leem o total; CAD/Explosão, fichas, Expedição, SKU, Direcionamento, Exportar e Integração leem os tamanhos", () => {
    const itens = itensDe(PLAN, "bom", "grade_quem_le", "lista");
    expect(itens).toHaveLength(3);
    const [total, tamanhos, reserva] = itens;
    expect(total).toMatch(/total digitado \(74\)/);
    for (const x of ["necessidade", "reserva de tecido", "pedido", "custo previsto", "grade preenchida", "dashboards"]) expect(total, x).toContain(x);
    expect(tamanhos).toMatch(/tamanhos \(72\)/);
    for (const x of ["Explosão", "CAD", "Ficha Técnica", "Ficha de Corte", "Expedição", "SKU", "Direcionamento", "Exportar", "Integração", "insumo vinculado a um tamanho"]) expect(tamanhos, x).toContain(x);
    expect(reserva).toMatch(/reserva de aviamento/);
    // A reserva de aviamento para no ENVIO PARA O PCP (corte), não no "Enviar à Explosão"; depois dele o estoque baixa pelo número informado na Explosão (frente Loss).
    expect(reserva).toMatch(/\(74\)/);
    expect(reserva).toMatch(/até o produto ser enviado para o PCP/);
    expect(reserva).toMatch(/\(72\)/);
    expect(reserva).not.toMatch(/enviado à Explosão e 72 depois/);
  });

  it("'grade_por_fase': a Programada das cores que continuam nunca some; a cor que sai leva a dela; a 1ª grade depois da Ordem guarda a meta", () => {
    const t = ajuda(PLAN, "bom", "grade_por_fase");
    expect(t).toMatch(/Programada das cores que continuam no card nunca some/);
    expect(t).toMatch(/cor que sai do card leva a Programada dela/);
    expect(t).toMatch(/primeira grade com peças/);
    expect(t).toMatch(/Ordem de Criação/);
    expect(t).toMatch(/soma dos tamanhos/); // o CAD e as fichas
  });

  it("'grade_cor_nova': cor sem linha abre vazia; a acrescentada acompanha a 1ª até você editar OU SALVAR; o parágrafo do 'buraco' saiu", () => {
    const t = ajuda(PLAN, "bom", "grade_cor_nova");
    expect(t).toMatch(/abre vazia/);
    expect(t).toMatch(/não copia/);
    expect(t).toMatch(/acompanha a grade da 1ª cor/);
    expect(t).toMatch(/até você editar a linha dela ou salvar/);
    expect(t).toMatch(/para de acompanhar/);
    expect(t).not.toMatch(/buraco|numeração pule/i);
    expect(verbete(PLAN, "bom", "grade_cor_nova")!.rotulo).not.toMatch(/buraco/i);
  });
});

describe("Manual — Plan. Tecido: Salvar único, diálogo da sobra, Criar cards e cards só leitura", () => {
  it("'salvar-passos': diálogo da sobra antes de gravar; tudo ou nada; avisos 'Grade refeita pela proporção' e 'Distribuição por loja refeita'", () => {
    const passos = itensDe(PT, "como-usar", "salvar-passos", "passos");
    const t = ajuda(PT, "como-usar", "salvar-passos");
    expect(t).toMatch(/Confirmar a sobra pela proporção\?/);
    expect(t).toMatch(/Nada foi gravado ainda/);
    expect(t).toMatch(/“Cancelar” volta para a edição sem gravar nada/);
    expect(t).toMatch(/Trocar a proporção[^"]*pergunta de novo/);
    expect(t).toMatch(/Salvar grava o plano e os cards juntos/);
    expect(t).toMatch(/tudo ou nada/);
    expect(t).toMatch(/Tirar todas as cores do card\?/);
    // o aviso depois do Salvar: o texto REAL ("feita à mão no Planejamento" saiu); vale para a cor fora da proporção E para a que o sistema já tinha repartido (o âmbar "não se encaixa" — o
    // próprio exemplo, 10/20/30/31 = 91, é dessa classe; `salvar-cards.ts` `textoAvisos` e `_e1_fora_da_proporcao` na conta nova)
    expect(t).toMatch(/Grade refeita pela proporção: VESTIDO X · AZUL \(era 10\/20\/30\/31, agora 10\/20\/30\/30\)/);
    expect(t).not.toMatch(/feita à mão no Planejamento/);
    expect(t).toMatch(/fora da proporção/);
    expect(t).toMatch(/também para a que o sistema já tinha repartido antes, a do aviso âmbar “não se encaixa na proporção”, como esta de 10\/20\/30\/31/);
    expect(t).not.toMatch(/só para a cor cujos tamanhos estavam fora da proporção/);
    expect(t).toMatch(/Distribuição por loja refeita/);
    expect(passos.length).toBeGreaterThanOrEqual(5);
  });

  it("'salvar-passos': a condição exata do aviso de card travado (a tela já não manda o card travado; o aviso é para o card que travou depois)", () => {
    const t = ajuda(PT, "como-usar", "salvar-passos");
    expect(t).toMatch(/só leitura/i);
    expect(t).toMatch(/custo fechado/);
    expect(t).toMatch(/lançado/);
    expect(t).toMatch(/Explosão/);
    expect(t).toMatch(/nem o envia ao banco/);
    expect(t).toMatch(/só depois de você abrir a tela/);
    expect(t).toMatch(/Só leitura, não gravado no card/);
    expect(t).toMatch(/aviso neutro/);
  });

  it("'salvar-passos': onde aparecem os avisos de refeito — no Salvar do próprio Plan. Tecido (a mudança feita no Planejamento refaz sem aviso aqui)", () => {
    const t = ajuda(PT, "como-usar", "salvar-passos");
    expect(t).toMatch(/depois do Salvar do Plan\. Tecido/);
    const d = ajuda(PT, "distribuir", "distribuir_refeita");
    expect(d).toMatch(/aparece depois do Salvar do próprio Plan\. Tecido/);
    expect(d).toMatch(/Planejamento[^"]*sem aviso/);
  });

  it("'criar-cards': Criar cards com sobra pergunta antes; Cancelar não grava nem cria", () => {
    const t = ajuda(PT, "como-usar", "criar-cards");
    expect(t).toMatch(/Criar cards/);
    expect(t).toMatch(/Confirmar a sobra pela proporção\?/);
    expect(t).toMatch(/antes de criar/);
    expect(t).toMatch(/“Confirmar” salva e cria/);
    expect(t).toMatch(/“Cancelar” não grava nem cria nada/);
    expect(t).toMatch(/a seleção continua/);
    expect(t).toMatch(/âmbar/); // a cor repartida antes também entra, porque o card novo é calculado pela regra nova
    // 2 casos de verdade (`conduzirCriarCards`): o Salvar prévio para no diálogo (nada gravado) OU o plano já estava salvo e o diálogo vem antes de criar (Cancelar não cria; o plano salvo continua salvo)
    expect(t).toMatch(/ainda nada foi gravado/);
    expect(t).toMatch(/aí o plano já está salvo/);
    expect(t).toMatch(/“Cancelar” não cria nenhum \(o plano salvo continua salvo\)/);
  });

  it("'grade-cor': pç = total digitado; tamanhos refeitos sem repartir a sobra; o estado de cada cor; 0 pç = não usada; cor com CQ/Direcionamento não sai pelo Plan. Tecido", () => {
    const t = ajuda(PT, "como-usar", "grade-cor");
    expect(t).toMatch(/Tecido 1 é o tecido de número 1 da ficha/);
    expect(t).toMatch(/refaz os tamanhos pela proporção/);
    expect(t).toMatch(/74 peças na proporção 1-2-3-3 ficam 8\/16\/24\/24/);
    expect(t).toMatch(/pç continua 74/);
    expect(t).toMatch(/Digitar de novo o mesmo pç não refaz nada/);
    expect(t).toMatch(/Sobram 2 peças pela proporção nesse total/);
    expect(t).toMatch(/Confirmado por NOME em dd\/mm\/aaaa · sobram 2/);
    expect(t).toMatch(/não se encaixa na proporção/);
    expect(t).toMatch(/fora da proporção/);
    expect(t).toMatch(/não fecha/);
    expect(t).toMatch(/AZUL: 91 pç, mas os tamanhos somam 90 — ajuste no Planejamento/); // o aviso real do pç ≠ soma dos tamanhos (L7)
    expect(t).toMatch(/ícone ao lado do pç/);
    expect(t).toMatch(/0 peças/);
    expect(t).toMatch(/não usada/);
    expect(t).toMatch(/esmaecida/);
    expect(t).toMatch(/não vai para o card/);
    expect(t).toMatch(/renumeradas/);
    expect(t).toMatch(/Esta cor já tem CQ\/Direcionamento — tire-a pelo Planejamento/); // `renumerar_bloqueado` em português
    expect(t).toMatch(/Este card já foi enviado ao corte — as cores dele não podem ser tiradas nem trocadas de lugar/); // `renumerar_bloqueado: cad_enviado_corte` (T9-M7: texto próprio)
  });

  it("Modo Plano: a cor 'do grupo' que vira cor do card nasce limpa", () => {
    const t = ajuda(PT, "modo-plano", "cor_do_grupo");
    expect(t).toMatch(/do grupo/);
    expect(t).toMatch(/nasce limpa/);
    expect(t).toMatch(/só o pç que você digitou/);
    expect(t).toMatch(/não leva os tamanhos, a distribuição nem o “atende a” do card vizinho/);
  });
});

describe("Manual — Plan. Tecido: Distribuir por loja, forro 'atende a' e Replicar", () => {
  it("Distribuir por loja: refeita mantendo a parte de cada loja, sem sobra; a Base digitada vale só naquela loja e a próxima mudança refaz de novo; card travado = só leitura", () => {
    const t = ajuda(PT, "distribuir", "distribuir_refeita");
    expect(t).toMatch(/distribuição refeita|Distribuição por loja refeita/);
    expect(t).toMatch(/mantendo a parte de cada loja/);
    expect(t).toMatch(/60\/40/);
    expect(t).toMatch(/72\/48/);
    expect(t).toMatch(/nunca há “Sobram/); // cor distribuída por loja não deixa sobra: a soma das lojas é o total
    expect(t).toMatch(/uma a uma, para as lojas de maior fração/);
    expect(t).toMatch(/digitar a Base de uma loja muda só a distribuição daquela loja/i);
    expect(t).toMatch(/total ou os tamanhos da cor mudarem de novo[^"]*refeita de novo/);
    expect(t).toMatch(/célula que você tinha corrigido à mão[^"]*se perde/);
    const leitura = ajuda(PT, "distribuir", "distribuir");
    expect(leitura).toMatch(/só leitura/i);
    expect(leitura).toMatch(/lançado/);
    expect(leitura).toMatch(/Explosão/);
    expect(leitura).toMatch(/custo fechado/);
  });

  it("Forro/Tecido 2 'Atende a': no automático acompanha o total digitado; não 'vira manual' — o automático continua enquanto as cores são da mesma cor base; cor com 0 peça segue na conta; o aviso da amarração acabou", () => {
    const t = ajuda(PT, "distribuir", "atende_a");
    expect(t).toMatch(/Atende a/);
    expect(t).toMatch(/soma dos totais das cores do Tecido 1 que ela atende/);
    expect(t).toMatch(/continua no automático/);
    expect(t).toMatch(/cor nova do Tecido 1 dessa cor base passa a ser atendida sozinha/);
    expect(t).toMatch(/outra cor base[^"]*à mão/);
    expect(t).toMatch(/continua na conta do forro, com 0/);
    expect(t).toMatch(/não existe mais o aviso “recalculada pela amarração”/);
    expect(t).not.toMatch(/vira manual|a lista dele vira/);
  });

  it("Replicar: a cor de 0 pç VEM como cor, só a linha de grade não; a sobra confirmada leva a confirmação original", () => {
    const intro = introDe(PT, "replicar");
    const passos = ajuda(PT, "como-usar", "replicar-passos");
    for (const t of [intro, passos]) {
      expect(t).toMatch(/0 pç/);
      expect(t).toMatch(/vem para o novo card/);
      expect(t).toMatch(/sem (a )?linha de grade/);
      expect(t).toMatch(/confirmação original/);
      expect(t).not.toMatch(/não vão para o novo card|não vai para o novo card/);
    }
  });

  it("Replicar: vaga sem card que já tem dados da pessoa não é reaproveitada; sem vaga vazia o Replicar cria uma vaga a mais (pode passar do alvo do OTB) — nas 2 telas do Manual (Debugger O-1, re-revisão M-1)", () => {
    const intro = introDe(PT, "replicar");
    const passos = ajuda(PT, "como-usar", "replicar-passos");
    for (const t of [intro, passos]) {
      expect(t).toMatch(/vaga sem card que já tem dados seus[^"]*não é reaproveitada/);
      expect(t).toMatch(/próxima vaga vazia/);
      expect(t).toMatch(/cria uma vaga a mais/);
      expect(t).toMatch(/passar do alvo do OTB/);
    }
  });
});

describe("Manual — Produto Acabado/Importado, OC de Produto Acabado e Direcionamento: continuam repartindo (a soma fecha)", () => {
  it("Produto Acabado e Produto Importado: 'Proporção da grade' manda as peças que sobram para os tamanhos de maior fração, sem promessa de desempate", () => {
    for (const tela of ["criacao_produto_acabado", "criacao_produto_importado"]) {
      const t = ajuda(tela, "variantes-grade", "grade_proporcao");
      expect(t, tela).toMatch(/uma a uma, para os tamanhos de maior fração/);
      expect(t, tela).toMatch(/soma dos tamanhos é sempre a quantidade total/);
      expect(t, tela).toMatch(/Planejamento de Produto/); // aqui a sobra não fica de fora
      expect(t, tela).not.toMatch(/empate/);
    }
  });

  it("OC de Produto Acabado: 'Redistribuir por peso' reparte e a soma é sempre a quantidade total (sem 'destrinchada' e sem desempate)", () => {
    const t = ajuda("entrada_oc_p_acabado", "produtos", "grade_variantes");
    expect(t).toMatch(/Redistribuir por peso/);
    expect(t).toMatch(/uma a uma, para os de maior fração/);
    expect(t).toMatch(/soma é sempre a quantidade total/);
    expect(t).not.toMatch(/empate/);
    expect(t).not.toMatch(/destrinch/i);
  });

  it("Direcionamento: 'Repartir por % entre lojas' reparte o que ainda falta distribuir; empate de fração = loja de maior prioridade (70/20/10 com 8 peças = 6/1/1)", () => {
    const t = ajuda("producao_direcionamento", "distribuir-ref", "regras_percentual");
    expect(t).toMatch(/Repartir por % entre lojas/);
    expect(t).toMatch(/o que ainda falta distribuir/);
    expect(t).toMatch(/regras anteriores/);
    expect(t).toMatch(/uma a uma, para as lojas de maior fração/);
    expect(t).toMatch(/maior prioridade/);
    expect(t).toMatch(/70 \/ 20 \/ 10/);
    expect(t).toMatch(/8 peças/);
    expect(t).toMatch(/6 \/ 1 \/ 1/);
    expect(t).not.toMatch(/mesma conta que o resto do sistema/); // o Planejamento não reparte mais a sobra
  });
});

describe("Manual — o que saiu não é citado e o texto não vaza jargão", () => {
  it("nenhuma tela do Manual cita 'Aplicar ao modelo', 'salve para gravar', 'maior resto', 'o total é a soma dos tamanhos' (como regra) nem o desempate '1º/primeiro tamanho'", () => {
    const tudo = JSON.stringify(CONTEUDO_TELAS);
    expect(tudo).not.toMatch(/Aplicar ao modelo/i);
    expect(tudo).not.toMatch(/salve para gravar/i);
    expect(tudo).not.toMatch(/maior resto/i);
    expect(tudo).not.toMatch(/o total (da cor )?é (sempre )?a soma dos tamanhos/i);
    expect(tudo).not.toMatch(/\b(1º|primeiro) tamanho\b/i);
    expect(tudo).not.toMatch(/feita à mão no Planejamento refeita/i);
  });

  it("o Plan. Tecido não cita 'Aplicar ao modelo' nem 'salve para gravar' (o Salvar único faz tudo)", () => {
    const t = txt(PT);
    expect(t).not.toMatch(/Aplicar ao modelo/i);
    expect(t).not.toMatch(/salve para gravar/i);
  });

  it("guarda de jargão em TODOS os verbetes da E1: nada de nome de função, 'RPC', 'ruling' nem 'jsonb'", () => {
    expect(textoE1()).not.toMatch(/_e1|splitMaiorResto|destrinch|RPC|ruling|jsonb/i);
  });

  it("o texto da E1 não fala da correção dos dados, de gatilho, de deploy, de migration nem de backup", () => {
    expect(textoE1()).not.toMatch(/correção única|correção dos dados|gatilho|trigger|deploy|migration|backup/i);
  });

  it("os verbetes novos existem e têm texto (a lista que as guardas varrem não está vazia por engano)", () => {
    expect(VERBETES_E1.length).toBeGreaterThanOrEqual(20);
    expect(textoE1().length).toBeGreaterThan(8000);
  });
});
