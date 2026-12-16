// Manual × campo "Entrada" da OC de Tecido (dez/2026, T7 da frente "OC Tecido: campo Entrada"). O texto do Manual descreve o que a tela e o servidor FAZEM de verdade:
//  - OC de Tecido › 1. Pedido: o campo Entrada (sugestões, chips, "só vira dado o que foi escolhido", apagar a palavra tira o dado, × do chip, filtros da lista, impressão,
//    Exportar, Auditoria) + 1 frase no passo "Como fazer um pedido de tecido";
//  - Exportar dados › colunas do tecido: as 5 colunas da Entrada (só nas linhas de pedido; "Ajuste de rolo", artigo, cor e mês em branco; coleção pelo nome do OTB; mês pelo nome da loja).
// Resposta B do dono (16/dez): NÃO existe filtro por Entrada dentro do Exportar (fica para a frente da "base plana") — o Manual não pode prometê-lo.
// Padrão de `manual-status-lacrado-molde.test.ts`. Desenho: docs/superpowers/specs/2026-12-16-oc-tecido-campo-entrada-design.md (§3.10).
import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { conteudoDaTela } from "@/lib/manual/tipos-conteudo";
import { CAMPOS_TECIDO } from "@/lib/exportar/campos-por-tipo";

const secao = (pageKey: string, id: string) => conteudoDaTela(pageKey).find((s) => s.id === id);
const verbete = (pageKey: string, secaoId: string, campo: string) => secao(pageKey, secaoId)?.campos?.find((c) => c.campo === campo);
const ajuda = (pageKey: string, secaoId: string, campo: string): string => JSON.stringify(verbete(pageKey, secaoId, campo)?.ajuda ?? null);

/** O que o Manual NÃO pode prometer (resposta B do dono): um filtro por Entrada DENTRO do Exportar. Pega a afirmação e a negação com "filtra/filtro". */
const FILTRO_ENTRADA_NO_EXPORTAR = /filtr[ao][^.]*por Entrada[^.]*Exportar|Exportar[^.]*filtr[ao][^.]*Entrada/i;

const OC = "entrada_oc_tecido";
const EXP = "exportar_dados";
const entrada = () => ajuda(OC, "pedido", "entrada");

describe("Manual — OC de Tecido › 1. Pedido: o campo Entrada", () => {
  it("o verbete 'entrada' existe, com o rótulo 'Entrada', e é o ÚLTIMO da seção 'pedido'", () => {
    const campos = secao(OC, "pedido")!.campos!;
    expect(campos[campos.length - 1].campo).toBe("entrada");
    expect(campos[campos.length - 1].rotulo).toBe("Entrada");
  });

  it("diz o que é: texto livre, acima das Observações de Entrega, com o exemplo do dono (Novembro · Resort 27 · R1)", () => {
    expect(entrada()).toMatch(/texto livre/);
    expect(entrada()).toMatch(/acima das Observações de Entrega/);
    expect(entrada()).toMatch(/Novembro/);
    expect(entrada()).toMatch(/Resort 27/);
    expect(entrada()).toMatch(/R1/);
  });

  it("explica que o sistema SUGERE coleção, subcoleção, mês e ano enquanto se digita, e como escolher (clique, setas, Enter ou Tab)", () => {
    expect(entrada()).toMatch(/sugere/);
    for (const g of ["coleção", "subcoleção", "mês", "ano"]) expect(entrada(), g).toContain(g);
    expect(entrada()).toMatch(/clique/i);
    expect(entrada()).toMatch(/setas/);
    expect(entrada()).toMatch(/Enter/);
    expect(entrada()).toMatch(/Tab/);
  });

  it("só vira dado o que foi ESCOLHIDO na lista: os chips aparecem embaixo do campo; digitar 'Novembro' sem escolher fica só texto; 1 de cada, vale a última", () => {
    expect(entrada()).toMatch(/embaixo do campo/);
    expect(entrada()).toMatch(/chips?/);
    expect(entrada()).toMatch(/Só vira dado o que você escolhe/);
    expect(entrada()).toMatch(/sem escolher[^.]*só texto|só texto[^.]*sem escolher/);
    expect(entrada()).toMatch(/uma coleção, uma subcoleção, um mês e um ano/);
    expect(entrada()).toMatch(/a última que você escolher/);
  });

  it("a subcoleção só é sugerida depois de escolher a coleção, e só as dessa coleção", () => {
    expect(entrada()).toMatch(/subcoleção só é sugerida depois de escolher a coleção/);
    expect(entrada()).toMatch(/só as dessa coleção/);
  });

  it("apagar a palavra que veio da sugestão tira o dado (a subcoleção cai junto com a coleção); o × do chip tira só o dado e deixa o texto", () => {
    expect(entrada()).toMatch(/apagar[^.]*palavra[^.]*dado[^.]*some/i);
    expect(entrada()).toMatch(/subcoleção[^.]*junto/);
    expect(entrada()).toMatch(/×/);
    expect(entrada()).toMatch(/tira só o dado e deixa o texto/);
  });

  it("nada grava antes do Salvar; sugestões indisponíveis = texto livre + 'Tentar de novo', sem travar o Salvar; quem só vê não tem o ×", () => {
    expect(entrada()).toMatch(/Nada é gravado até o Salvar/);
    expect(entrada()).toMatch(/Sugestões indisponíveis/);
    expect(entrada()).toMatch(/Tentar de novo/);
    expect(entrada()).toMatch(/não trava o Salvar|não depende delas/);
    expect(entrada()).toMatch(/só pode ver[^.]*sem o ×|sem o ×[^.]*só pode ver/);
  });

  it("para que serve: filtros da lista de OCs (os 4 nomes exatos, pelo dado escolhido), impressão (antes das Observações de entrega) e Exportar", () => {
    expect(entrada()).toMatch(/filtros?/);
    for (const f of ["Entrada · Coleção", "Entrada · Subcoleção", "Entrada · Mês", "Entrada · Ano"]) expect(entrada(), f).toContain(f);
    expect(entrada()).toMatch(/pelo dado que você escolheu|pelo que você escolheu/);
    expect(entrada()).toMatch(/impressão/);
    expect(entrada()).toMatch(/antes das Observações de entrega/);
    expect(entrada()).toMatch(/Exportar/);
    expect(entrada()).toMatch(/linhas de pedido/);
  });

  it("os filtros de coleção/subcoleção guardam o NOME: coleção renomeada ou apagada no OTB = o filtro segue valendo, o menu mostra 'Todos' e a lista pode vir vazia (é só limpar)", () => {
    expect(entrada()).toMatch(/guardam o NOME/);
    expect(entrada()).toMatch(/renomeada ou apagada no OTB/);
    expect(entrada()).toMatch(/o filtro continua valendo/);
    expect(entrada()).toMatch(/“Todos”/);
    expect(entrada()).toMatch(/lista pode vir vazia/);
    expect(entrada()).toMatch(/limpar o filtro/);
  });

  it("a Auditoria guarda quem mudou a Entrada e quando", () => {
    expect(entrada()).toMatch(/Auditoria/);
    expect(entrada()).toMatch(/quem[^.]*quando/i);
  });

  it("o passo 'Como fazer um pedido de tecido' (seção como-usar) cita a Entrada (opcional)", () => {
    const t = ajuda(OC, "como-usar", "fazer-pedido");
    expect(t).toMatch(/Entrada/);
    expect(t).toMatch(/opcional/);
  });

  it("o texto não promete filtro por Entrada dentro do Exportar (resposta B do dono)", () => {
    expect(entrada()).not.toMatch(FILTRO_ENTRADA_NO_EXPORTAR);
    expect(ajuda(OC, "como-usar", "fazer-pedido")).not.toMatch(FILTRO_ENTRADA_NO_EXPORTAR);
  });

  it("os 4 filtros do Manual são os mesmos da tela (hook dos filtros da lista de OCs) — anti-drift", () => {
    const fonte = readFileSync("src/components/oc-tecido/useFiltrosEntradaOc.ts", "utf8");
    for (const f of ["Entrada · Coleção", "Entrada · Subcoleção", "Entrada · Mês", "Entrada · Ano"]) {
      expect(fonte, `tela: ${f}`).toContain(`"${f}"`);
      expect(entrada(), `manual: ${f}`).toContain(f);
    }
  });
});

describe("Manual — Exportar › Tecido: as 5 colunas da Entrada", () => {
  const t = () => ajuda(EXP, "colunas", "colunas_tecido");

  it("cita as 5 colunas pelo rótulo EXATO do catálogo (anti-drift contra CAMPOS_TECIDO), no grupo Compras", () => {
    const cat = CAMPOS_TECIDO.filter((c) => c.key.startsWith("oc_entrada"));
    expect(cat.map((c) => c.rotulo)).toEqual(["Entrada", "Entrada · Coleção", "Entrada · Subcoleção", "Entrada · Mês", "Entrada · Ano"]);
    for (const c of cat) {
      expect(c.grupo, c.key).toBe("Compras");
      expect(t(), c.rotulo).toContain(`“${c.rotulo}”`);
    }
    expect(t()).toMatch(/grupo Compras/);
  });

  it("a contagem de colunas de movimentação do Manual = as colunas visíveis do catálogo fora do grupo Cadastro (12 de antes + as 5 da Entrada = 17) — anti-drift", () => {
    const n = CAMPOS_TECIDO.filter((c) => c.grupo && c.grupo !== "Cadastro" && !c.oculto).length;
    expect(n).toBe(17);
    expect(t()).toContain(`há ${n} colunas de movimentação`);
    expect(t()).not.toMatch(/há 12 colunas/);
  });

  it("só têm valor nas LINHAS DE PEDIDO (a Entrada daquela OC; '(sem nº)' também); artigo, cor, mês e 'Ajuste de rolo' ficam em branco", () => {
    expect(t()).toMatch(/linhas de pedido/);
    expect(t()).toMatch(/Entrada daquela OC/);
    expect(t()).toMatch(/\(sem nº\)/);
    expect(t()).toMatch(/linha do artigo, a de cada cor, as de mês, “Sem data” e “Ajuste de rolo”[^.]*em branco/);
  });

  it("para ver os valores: nível 'Até variante' + Nº do pedido + Recebido e/ou A receber; a prévia avisa quando faltar", () => {
    expect(t()).toMatch(/Nº do pedido/);
    expect(t()).toMatch(/Até variante/);
    expect(t()).toMatch(/A prévia avisa/);
    expect(t()).toMatch(/só têm valor nas linhas de pedido/);
  });

  it("a coleção sai pelo NOME do OTB (renomear acompanha; coleção apagada = o texto) e o mês pelo NOME QUE A LOJA dá ao mês", () => {
    expect(t()).toMatch(/nome da coleção no OTB/);
    expect(t()).toMatch(/renomear a coleção no OTB acompanha/);
    expect(t()).toMatch(/coleção apagada/);
    expect(t()).toMatch(/nome que a loja dá ao mês/);
  });

  it("são texto, não entram nos totais, e sem nenhuma delas marcada o arquivo sai igual ao de antes", () => {
    expect(t()).toMatch(/colunas de Entrada[^.]*não entram nos totais/);
    expect(t()).toMatch(/Sem nenhuma delas marcada, o arquivo sai igual ao de antes/);
  });

  it("separar por Entrada = filtrar as colunas no Excel; o Manual NÃO promete filtro por Entrada dentro do Exportar (resposta B do dono)", () => {
    expect(t()).toMatch(/no Excel/);
    expect(t()).not.toMatch(FILTRO_ENTRADA_NO_EXPORTAR);
    expect(JSON.stringify(conteudoDaTela(EXP))).not.toMatch(FILTRO_ENTRADA_NO_EXPORTAR);
  });

  it("o detector da frase proibida pega as formas que importam (prova de que o teste acima não passa vazio)", () => {
    expect("O Exportar também tem filtro por Entrada.").toMatch(FILTRO_ENTRADA_NO_EXPORTAR);
    expect("Dá para filtrar por Entrada no Exportar.").toMatch(FILTRO_ENTRADA_NO_EXPORTAR);
    expect("No Exportar, o filtro por Entrada fica na prévia.").toMatch(FILTRO_ENTRADA_NO_EXPORTAR);
    expect("Na lista de OCs, os filtros da Entrada valem pelo dado escolhido.").not.toMatch(FILTRO_ENTRADA_NO_EXPORTAR);
    expect("No Exportar, filtre as colunas no Excel.").not.toMatch(FILTRO_ENTRADA_NO_EXPORTAR);
  });

  it("não quebra o verbete do Nº do pedido (continua descrito, com o '(sem nº)')", () => {
    expect(t()).toMatch(/“Nº do pedido” \(grupo Compras\) traz o número da OC/);
    expect(t()).toMatch(/OC sem número aparece como “\(sem nº\)”/);
  });
});
