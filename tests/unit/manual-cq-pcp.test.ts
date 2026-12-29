// Manual × CQ do PCP (Deploy F, Tarefa 16). O texto descreve o que a tela FAZ de verdade (conferido em `CqPcpDetail`, `TabelaMedidas`, `Rodape`, `CqPcpConfigCard`, `src/lib/cq-pcp.ts` e nas
// migrations 999900/999920): a lista PCP › CQ, a ficha "Medidas da Peça", a permissão própria, a volta a Pendente e a exceção da troca de etapa do serviço.
// Quem lê o Manual é a equipe da loja: português simples, sem termo de programação e sem palavra marcada por gênero.
import { describe, it, expect } from "vitest";
import { CONTEUDO_TELAS, conteudoDaTela } from "@/lib/manual/tipos-conteudo";

const CQ_PCP = "producao_cq_pcp";
const secoes = conteudoDaTela(CQ_PCP);
const texto = JSON.stringify(secoes);
const secao = (id: string) => secoes.find((s) => s.id === id);
const textoSecao = (id: string) => {
  const s = secao(id);
  expect(s, `seção ${id}`).toBeTruthy();
  return JSON.stringify(s);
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
    expect(texto).toContain("Preencha pelo menos uma medida antes de confirmar.");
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
    // e a frase de apoio no Reabrir
    expect(texto).toMatch(/Reabrir/);
  });

  it("manual_excecao_etapa: cita a exceção da troca de etapa do serviço no cadastro (até costura → pós costura): o CQ já confirmado NÃO volta sozinho; quem trocou reabre à mão", () => {
    const t = textoSecao("excecao-etapa");
    expect(t).toMatch(/Categoria do Serviço/);
    expect(t).toMatch(/Etapa/);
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

  it("sem_nome_proibido: o Manual não contém 'CQ da Expedição' (o nome não existe: o CQ antigo virou 'Expedição')", () => {
    expect(JSON.stringify(CONTEUDO_TELAS)).not.toContain("CQ da Expedição");
    expect(JSON.stringify(CONTEUDO_TELAS)).not.toMatch(/CQ da Expedicao/i);
  });

  it("português simples: sem termo de programação, sem gênero marcado e sem o nome interno da permissão", () => {
    expect(texto).not.toMatch(JARGAO);
    expect(texto).not.toMatch(GENERO);
  });
});
