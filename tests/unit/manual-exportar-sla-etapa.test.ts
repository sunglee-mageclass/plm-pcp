// Manual × nível "5. SLA por etapa" do Exportar de produtos (pos-f, Task 6). O texto descreve o que a tela e a montagem fazem de verdade:
// 7 colunas próprias (3 viram uma coluna por etapa), totais, etapas fixas por arquivo, "SLA ideal" na etapa sem medida, aba da prévia por nível,
// colunas que já vêm marcadas, etiqueta "só SLA por etapa". Padrão de `manual-exportar-lupa-historico.test.ts`.
import { describe, it, expect } from "vitest";
import { conteudoDaTela } from "@/lib/manual/tipos-conteudo";

const secao = (id: string) => conteudoDaTela("exportar_dados").find((s) => s.id === id);
const verbete = (secaoId: string, campo: string) => secao(secaoId)?.campos?.find((c) => c.campo === campo);
const ajuda = (secaoId: string, campo: string): string => JSON.stringify(verbete(secaoId, campo)?.ajuda ?? null);
const intro = (secaoId: string): string => JSON.stringify(secao(secaoId)?.intro ?? null);

describe("Manual — Exportar › Produto: nível 5 'SLA por etapa'", () => {
  it("o verbete 'colunas_sla_etapa' existe na seção 'colunas' e explica as colunas por etapa e os 4 totais", () => {
    const v = verbete("colunas", "colunas_sla_etapa");
    expect(v).toBeTruthy();
    expect(v!.rotulo).toMatch(/SLA por etapa/);
    const t = ajuda("colunas", "colunas_sla_etapa");
    expect(t).toMatch(/1 linha por produto/);
    expect(t).toMatch(/Dashboard › Leadtime/);
    // as colunas são as etapas do LEADTIME (gerais, serviços, colunas do kanban e Compra), não só "as etapas do kanban da loja" (`leadtime-sla.ts` › `resolverEtapasSla`)
    expect(t).toMatch(/para CADA etapa do Leadtime da loja/);
    expect(t).toMatch(/Planejamento, Explosão, Tempo em produção \(ou as categorias de serviço, no lugar dele\), CQ, Direcionamento e Lançamento/);
    expect(t).toMatch(/as colunas do kanban e, nos produtos comprados, a Compra/);
    // a Compra dos comprados não passa pela escolha da Config da Loja (entra sempre que há medição)
    expect(t).toMatch(/se a loja escolheu etapas na Config da Loja, só essas, e a Compra dos comprados entra sempre/);
    expect(t).not.toMatch(/etapa do kanban da loja/);
    expect(t).toMatch(/<Etapa> — dias/);
    expect(t).toMatch(/<Etapa> — SLA ideal/);
    expect(t).toMatch(/<Etapa> — desvio/);
    expect(t).toMatch(/7 opções/);
    for (const rotulo of ["Total \\(dias\\) — todas as etapas", "Total nas etapas com prazo \\(dias\\)", "SLA total \\(dias\\)", "Desvio total \\(dias\\)"]) {
      expect(t).toMatch(new RegExp(rotulo));
    }
    expect(t).toMatch(/Desvio total \(dias\)” = Total nas etapas com prazo − SLA total/);
  });

  it("diz que o SLA ideal aparece na etapa não percorrida, que as etapas são as mesmas em todo o arquivo e que não há média nem resumo", () => {
    const t = ajuda("colunas", "colunas_sla_etapa");
    expect(t).toMatch(/Etapa que o produto ainda não percorreu fica com dias e desvio em branco, mas o SLA ideal da etapa aparece/);
    expect(t).toMatch(/só dentro da origem do produto \(Interno, Acabado ou Importado\)/);
    expect(t).toMatch(/As etapas \(colunas\) são as mesmas em toda a prévia e no arquivo/);
    expect(t).toMatch(/sem linha de média nem aba de resumo/);
  });

  it("diz o que já vem marcado ao ligar o nível e o que acontece se o SLA não puder ser lido", () => {
    const t = ajuda("colunas", "colunas_sla_etapa");
    expect(t).toMatch(/já marca Nome, REF \/ SKU e as colunas do SLA por etapa/);
    expect(t).toMatch(/desmarcar o nível depois não desmarca nada/);
    expect(t).toMatch(/Não foi possível ler o SLA por etapa\./);
    expect(t).toMatch(/falta de permissão \(“Você não tem permissão para esta ação\.”\), sessão vencida/);
    expect(t).toMatch(/queda de conexão/);
    expect(t).toMatch(/Na Visão Geral só existem os níveis “SKU” e “Até cor”/);
  });

  it("a lista de níveis cita o 5, a aba 'SLA por etapa' e a etiqueta 'só SLA por etapa'", () => {
    const passos = JSON.stringify(verbete("como-usar", "montar")?.ajuda ?? null);
    expect(passos).toMatch(/“5\. SLA por etapa” \(1 linha por produto/);
    const niveis = ajuda("niveis", "niveis");
    expect(niveis).toMatch(/5\. SLA por etapa = 1 linha por produto/);
    expect(niveis).toMatch(/para CADA etapa do Leadtime da loja, lado a lado/);
    expect(niveis).not.toMatch(/etapa do kanban da loja/);
    expect(niveis).toMatch(/“SKU”, “Até cor”, “Movimentações” e “SLA por etapa”/);
    expect(niveis).toMatch(/dois ou mais níveis geram um Excel/);
    expect(niveis).not.toMatch(/dois ou três níveis/);
    expect(ajuda("colunas", "colunas")).toMatch(/“só SLA por etapa”/);
  });

  it("as colunas que já vêm marcadas ao ligar um nível com colunas próprias (4 e 5) estão no verbete geral das colunas e no das Movimentações", () => {
    const g = ajuda("colunas", "colunas");
    expect(g).toMatch(/Ao marcar um nível que tem colunas só dele \(“4\. Movimentações” ou “5\. SLA por etapa”\), o sistema marca essas colunas no mesmo clique/);
    expect(g).toMatch(/também o Nome e a REF \/ SKU/);
    expect(g).toMatch(/Desmarcar o nível depois não desmarca nenhuma coluna/);
    expect(g).toMatch(/a prévia avisa e oferece o botão para marcá-las/);
    expect(ajuda("colunas", "colunas_movimentacoes")).toMatch(/Ao marcar o nível “4\. Movimentações”, as 7 colunas dele já vêm marcadas/);
  });

  it("a prévia tem uma aba por nível marcado (não mais 'o menor nível')", () => {
    const t = intro("previa-baixar");
    expect(t).toMatch(/a prévia tem uma aba por nível marcado/);
    expect(t).not.toMatch(/do menor nível marcado/);
    const passos = JSON.stringify(verbete("como-usar", "montar")?.ajuda ?? null);
    expect(passos).toMatch(/há uma aba por nível marcado/);
    expect(passos).not.toMatch(/do menor nível marcado/);
    expect(passos).not.toMatch(/dois ou três níveis/);
  });
});
