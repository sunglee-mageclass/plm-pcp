import { describe, expect, it } from "vitest";
import { lerFalhas, lerListar, lerPessoas } from "@/lib/auditoria/leitor";
import {
  avisoLinhasNaoMostradas,
  nomeDaPessoa,
  paresDaLinha,
  partesDaDescricao,
  resumoDoGrupo,
  rotuloOrigem,
  rotuloPessoa,
  tituloDoGrupo,
} from "@/lib/auditoria/agrupar";
import { TEXTO_VALOR_OCULTO, ACAO_META, valLegivel } from "@/lib/audit-legivel";

const UID = "301cb509-1111-4222-8333-444455556666";
const TID = "9f8e7d6c-aaaa-4bbb-8ccc-ddddeeeeffff";
const MID = "9b4e079e-e204-47ff-9d62-73665da9c5ee";

/** O que a RPC `auditoria_listar` devolve (contrato da Task 4), com 1 grupo de 2 linhas. */
function respostaCompleta() {
  return {
    grupos: [
      {
        chave: "s:abc", quando: "2026-12-19T13:30:00+00:00",
        pessoa: { user_id: UID, nome: "Maria Estilista", removida: false },
        origem: "pessoa", motivo: null, verbo: "enviou_pcp", area: "explosao", rotulo: "Camisa Linho", modelo_id: MID, tenant_id: TID, loja_nome: "Loja A",
        qtd: 2, linhas_truncadas: false,
        linhas: [
          {
            id: 10, quando: "2026-12-19T13:30:00+00:00", acao: "editar", entidade: "CAD", tabela: "cad", registro_id: MID,
            descricao: "Editou CAD — enviado ao corte", dados: { enviado_corte: { de: false, para: true }, observacao: "texto solto" },
            verbo: "enviou_pcp", area: "explosao", rotulo: "Camisa Linho", modelo_id: MID, origem: "pessoa", motivo: null, user_id: UID, user_nome: "Maria Estilista", tenant_id: TID, oculto: false,
          },
          {
            id: 11, quando: "2026-12-19T13:30:00+00:00", acao: "editar", entidade: "Parcela (a pagar)", tabela: "parcelas", registro_id: MID,
            descricao: "Editou Parcela (a pagar)", dados: { valor: { de: null, para: null, oculto: true }, status: { de: "aberta", para: "paga" } },
            verbo: "pagou", area: "financeiro", rotulo: null, modelo_id: null, origem: "pessoa", motivo: null, user_id: UID, user_nome: "Maria Estilista", tenant_id: TID, oculto: true,
          },
        ],
      },
    ],
    proximo_cursor: { q: "2026-12-19T13:30:00", c: "s:abc" },
    mascarado: true,
  };
}

describe("leitor tolerante da RPC auditoria_listar", () => {
  it("lê o formato completo para os tipos do site (camelCase)", () => {
    const p = lerListar(respostaCompleta());
    expect(p.mascarado).toBe(true);
    expect(p.proximoCursor).toEqual({ q: "2026-12-19T13:30:00", c: "s:abc" });
    expect(p.grupos).toHaveLength(1);
    const g = p.grupos[0];
    expect(g).toMatchObject({
      chave: "s:abc", verbo: "enviou_pcp", area: "explosao", rotulo: "Camisa Linho", modeloId: MID, tenantId: TID, lojaNome: "Loja A", qtd: 2, linhasTruncadas: false, origem: "pessoa",
    });
    expect(g.pessoa).toEqual({ userId: UID, nome: "Maria Estilista", removida: false });
    expect(g.linhas).toHaveLength(2);
    expect(g.linhas[0]).toMatchObject({ id: 10, acao: "editar", entidade: "CAD", tabela: "cad", registroId: MID, descricao: "Editou CAD — enviado ao corte", userId: UID, userNome: "Maria Estilista", oculto: false });
    expect(g.linhas[1].oculto).toBe(true);
  });

  it("dados: par {de,para}, valor solto e campo mascarado ficam em 3 tipos bem separados", () => {
    const l = lerListar(respostaCompleta()).grupos[0].linhas;
    expect(l[0].dados.enviado_corte).toEqual({ tipo: "troca", de: false, para: true });
    expect(l[0].dados.observacao).toEqual({ tipo: "valor", valor: "texto solto" });
    expect(l[1].dados.valor).toEqual({ tipo: "oculto" });
    expect(l[1].dados.status).toEqual({ tipo: "troca", de: "aberta", para: "paga" });
  });

  it("par só com 'para' (criou) ou só com 'de' (excluiu) segue como troca, com o lado que faltar nulo", () => {
    const r = respostaCompleta();
    r.grupos[0].linhas[0].dados = { nome: { para: "Novo" }, status: { de: "x" } } as never;
    const d = lerListar(r).grupos[0].linhas[0].dados;
    expect(d.nome).toEqual({ tipo: "troca", de: null, para: "Novo" });
    expect(d.status).toEqual({ tipo: "troca", de: "x", para: null });
  });

  it("falha fechado: oculto:true em QUALQUER forma vira oculto, mesmo com valor junto", () => {
    const r = respostaCompleta();
    r.grupos[0].linhas[0].dados = { preco: { de: 10, para: 20, oculto: true }, outro: { oculto: true } } as never;
    const d = lerListar(r).grupos[0].linhas[0].dados;
    expect(d.preco).toEqual({ tipo: "oculto" });
    expect(d.outro).toEqual({ tipo: "oculto" });
  });

  it("avisos novos do 650000: sistema_ocultas, busca_truncada e descricao_resumida (separado de oculto)", () => {
    const r = { ...respostaCompleta(), sistema_ocultas: true, busca_truncada: true };
    (r.grupos[0].linhas[0] as Record<string, unknown>).descricao_resumida = true;
    const p = lerListar(r);
    expect(p.sistemaOcultas).toBe(true);
    expect(p.buscaTruncada).toBe(true);
    // frase encurtada NÃO é valor escondido: as duas marcas são independentes
    expect(p.grupos[0].linhas[0]).toMatchObject({ descricaoResumida: true, oculto: false });
    expect(p.grupos[0].linhas[1]).toMatchObject({ descricaoResumida: false, oculto: true });
    // sem os campos (banco antes do 650000 final) = sem aviso; contagem > 0 também vale como aviso; lixo não
    const sem = lerListar(respostaCompleta());
    expect(sem.sistemaOcultas).toBe(false);
    expect(sem.buscaTruncada).toBe(false);
    expect(sem.grupos[0].linhas[0].descricaoResumida).toBe(false);
    expect(lerListar({ sistema_ocultas: 3 }).sistemaOcultas).toBe(true);
    expect(lerListar({ sistema_ocultas: 0, busca_truncada: "sim" })).toMatchObject({ sistemaOcultas: false, buscaTruncada: false });
  });

  it("não quebra com resposta vazia, nula, de outro tipo ou com campos a mais", () => {
    for (const raw of [null, undefined, 42, "texto", [], {}, { grupos: null }, { grupos: "x" }]) {
      const p = lerListar(raw);
      expect(p.grupos).toEqual([]);
      expect(p.proximoCursor).toBeNull();
      expect(p.mascarado).toBe(false);
    }
    const r = { ...respostaCompleta(), campo_novo: 1 };
    (r.grupos[0] as Record<string, unknown>).outro_campo_novo = { a: 1 };
    expect(lerListar(r).grupos).toHaveLength(1);
  });

  it("o que falta vira padrão neutro e NADA some da lista (verbo/área/origem desconhecidos seguem)", () => {
    const p = lerListar({ grupos: [{ chave: "t:1", verbo: "verbo_do_futuro", area: "area_nova", origem: "marciano", linhas: [{ id: 1 }] }, { linhas: [] }] });
    expect(p.grupos).toHaveLength(2);
    const g = p.grupos[0];
    expect(g.verbo).toBe("verbo_do_futuro");
    expect(g.area).toBe("area_nova");
    expect(g.origem).toBe("desconhecida");
    expect(g.pessoa).toEqual({ userId: null, nome: null, removida: false });
    expect(g.qtd).toBe(1); // sem qtd: conta as linhas vindas
    expect(g.linhas[0]).toMatchObject({ id: 1, dados: {}, oculto: false, descricao: null, entidade: null });
    // grupo sem chave ganha uma chave estável, para a lista nunca perder a linha
    expect(p.grupos[1].chave).toBeTruthy();
    expect(p.grupos[1].chave).not.toBe(p.grupos[0].chave);
  });

  it("origem: só 'pessoa' e 'sistema' são conhecidas", () => {
    const g = (origem: unknown) => lerListar({ grupos: [{ chave: "a", origem, linhas: [] }] }).grupos[0].origem;
    expect(g("pessoa")).toBe("pessoa");
    expect(g("sistema")).toBe("sistema");
    expect(g(null)).toBe("desconhecida");
    expect(g("api")).toBe("desconhecida");
  });

  it("linhas_truncadas e qtd: qtd maior que as linhas vindas conta como truncado", () => {
    const g = lerListar({ grupos: [{ chave: "a", qtd: 800, linhas_truncadas: true, linhas: new Array(500).fill({ id: 1 }) }] }).grupos[0];
    expect(g.qtd).toBe(800);
    expect(g.linhasTruncadas).toBe(true);
    expect(g.linhas).toHaveLength(500);
  });

  it("dados que não é objeto (nulo, lista, texto) vira vazio", () => {
    for (const dados of [null, [], "x", 3]) {
      const r = respostaCompleta();
      (r.grupos[0].linhas[0] as Record<string, unknown>).dados = dados;
      expect(lerListar(r).grupos[0].linhas[0].dados).toEqual({});
    }
  });
});

describe("leitor de pessoas e de falhas", () => {
  it("auditoria_pessoas: pessoas (também as removidas) e a opção Sistema", () => {
    const r = lerPessoas({
      pessoas: [{ user_id: UID, nome: "Maria", removida: false, ultima_acao: "2026-12-19T10:00:00+00:00" }, { user_id: "u2", nome: "José", removida: true, ultima_acao: null }],
      sistema: { ultima_acao: "2026-12-18T10:00:00+00:00" },
    });
    expect(r.pessoas).toEqual([
      { userId: UID, nome: "Maria", removida: false, ultimaAcao: "2026-12-19T10:00:00+00:00" },
      { userId: "u2", nome: "José", removida: true, ultimaAcao: null },
    ]);
    expect(r.sistema).toEqual({ ultimaAcao: "2026-12-18T10:00:00+00:00" });
    expect(lerPessoas({ pessoas: [], sistema: null }).sistema).toBeNull();
    expect(lerPessoas(null)).toEqual({ pessoas: [], sistema: null });
  });

  it("pessoa sem user_id não entra no filtro (não dá para filtrar por ela)", () => {
    expect(lerPessoas({ pessoas: [{ nome: "Sem id" }, { user_id: UID, nome: "Maria" }] }).pessoas.map((p) => p.userId)).toEqual([UID]);
  });

  it("auditoria_falhas_listar: lista e contagem das últimas 24 h", () => {
    const r = lerFalhas({
      falhas: [{ id: 5, quando: "2026-12-19T10:00:00+00:00", tabela: "parcelas", operacao: "UPDATE", sqlstate: "23505", mensagem: "duplicada", user_id: UID, user_nome: "Maria", tenant_id: TID, loja_nome: "Loja A" }],
      qtd_24h: 3,
    });
    expect(r.qtd24h).toBe(3);
    expect(r.falhas[0]).toEqual({ id: 5, quando: "2026-12-19T10:00:00+00:00", tabela: "parcelas", operacao: "UPDATE", sqlstate: "23505", mensagem: "duplicada", userId: UID, userNome: "Maria", tenantId: TID, lojaNome: "Loja A" });
    expect(lerFalhas(undefined)).toEqual({ falhas: [], qtd24h: 0 });
    expect(lerFalhas({ falhas: [{}], qtd_24h: "x" }).qtd24h).toBe(0);
  });
});

describe("textos do grupo", () => {
  const g = () => lerListar(respostaCompleta()).grupos[0];

  it("título: o texto do verbo; resumo: quantas alterações (singular e plural)", () => {
    expect(tituloDoGrupo(g())).toBe("Enviou para PCP");
    expect(resumoDoGrupo({ ...g(), qtd: 1 })).toBe("1 alteração");
    expect(resumoDoGrupo({ ...g(), qtd: 14 })).toBe("14 alterações");
    expect(resumoDoGrupo({ ...g(), qtd: 1234 })).toBe("1.234 alterações");
    expect(tituloDoGrupo({ ...g(), verbo: "algo_novo" })).toBe("Outra ação");
  });

  it("pessoa: nome, (removida), Sistema (motivo) e quando nada se sabe", () => {
    expect(nomeDaPessoa(g())).toBe("Maria Estilista");
    expect(rotuloPessoa({ ...g(), pessoa: { userId: UID, nome: "José", removida: true } })).toBe("José (removida)");
    expect(rotuloPessoa(g())).toBe("Maria Estilista");
    const sis = { ...g(), origem: "sistema" as const, motivo: "manutenção", pessoa: { userId: null, nome: null, removida: false } };
    expect(nomeDaPessoa(sis)).toBe("Sistema (manutenção)");
    expect(nomeDaPessoa({ ...sis, motivo: null })).toBe("Sistema (não identificado)");
    // o banco já manda "Sistema (motivo)" pronto: vale o texto dele
    expect(nomeDaPessoa({ ...sis, pessoa: { userId: null, nome: "Sistema (importação)", removida: false } })).toBe("Sistema (importação)");
    expect(nomeDaPessoa({ ...g(), origem: "desconhecida", pessoa: { userId: null, nome: null, removida: false } })).toBe("Pessoa não identificada");
    expect(nomeDaPessoa({ ...g(), pessoa: { userId: UID, nome: "  ", removida: false } })).toBe("Pessoa não identificada");
  });

  it("origem: texto neutro para o desconhecido", () => {
    expect(rotuloOrigem("pessoa")).toBe("Pessoa");
    expect(rotuloOrigem("sistema")).toBe("Sistema");
    expect(rotuloOrigem("desconhecida")).toBe("Origem não identificada");
    expect(rotuloOrigem("qualquer")).toBe("Origem não identificada");
  });

  it("aviso de linhas não mostradas: só quando há diferença, com os números", () => {
    expect(avisoLinhasNaoMostradas(g())).toBeNull();
    const t = { ...g(), qtd: 1230, linhasTruncadas: true, linhas: new Array(500).fill(g().linhas[0]) };
    expect(avisoLinhasNaoMostradas(t)).toBe("Mostrando 500 de 1.230 alterações. Para ver as outras, refine o filtro.");
    // a página corta em 5.000 linhas: qtd maior que as linhas, mesmo sem a marca de truncado
    expect(avisoLinhasNaoMostradas({ ...g(), qtd: 5, linhasTruncadas: false, linhas: g().linhas.slice(0, 2) })).toBe("Mostrando 2 de 5 alterações. Para ver as outras, refine o filtro.");
  });
});

describe("descrição e valores", () => {
  it("partesDaDescricao: guarda o texto depois do travessão (onde ficam frases como 'Trocou a senha')", () => {
    expect(partesDaDescricao("Editou Usuário — Trocou a senha de Maria")).toEqual({ inicio: "Editou Usuário", detalhe: "Trocou a senha de Maria" });
    expect(partesDaDescricao("A — B — C")).toEqual({ inicio: "A", detalhe: "B — C" });
    expect(partesDaDescricao("Editou Modelo")).toEqual({ inicio: "Editou Modelo", detalhe: null });
    expect(partesDaDescricao("")).toEqual({ inicio: "", detalhe: null });
    expect(partesDaDescricao(null)).toEqual({ inicio: "", detalhe: null });
    // junta de volta sem perder nada
    const d = "Trocou — a senha — de Maria";
    const p = partesDaDescricao(d);
    expect(`${p.inicio} — ${p.detalhe}`).toBe(d);
    // travessão sem espaços não é separador (nome composto)
    expect(partesDaDescricao("Camisa—Linho")).toEqual({ inicio: "Camisa—Linho", detalhe: null });
  });

  it("paresDaLinha: campo oculto vira o texto 'sem permissão para ver valores' (nunca '—')", () => {
    expect(TEXTO_VALOR_OCULTO).toBe("sem permissão para ver valores");
    const l = lerListar(respostaCompleta()).grupos[0].linhas[1];
    const pares = paresDaLinha(l, { nomes: {}, fuso: "America/Sao_Paulo" });
    const valor = pares.find((p) => p.campo === "valor")!;
    expect(valor).toMatchObject({ rotulo: "Valor", oculto: true, de: TEXTO_VALOR_OCULTO, para: TEXTO_VALOR_OCULTO });
    const status = pares.find((p) => p.campo === "status")!;
    expect(status).toMatchObject({ oculto: false, de: "aberta", para: "paga" });
  });

  it("paresDaLinha: valor solto sai só no 'para'; campo técnico escondido não aparece; nome do cadastro vira texto", () => {
    const l = lerListar({
      grupos: [{ chave: "a", linhas: [{ id: 1, dados: { observacoes: "x", rev: { de: 1, para: 2 }, linha_id: { de: UID, para: null } } }] }],
    }).grupos[0].linhas[0];
    const pares = paresDaLinha(l, { nomes: { [UID]: "Camisas" }, fuso: "America/Sao_Paulo" });
    expect(pares.map((p) => p.campo)).toEqual(["observacoes", "linha_id"]);
    expect(pares[0]).toMatchObject({ rotulo: "Observações", de: null, para: "x" });
    expect(pares[1]).toMatchObject({ rotulo: "Linha", de: "Camisas", para: "—" });
  });

  it("linha oculta (sem valor escondido) segue legível: o selo é da linha, os campos continuam", () => {
    const l = lerListar(respostaCompleta()).grupos[0].linhas[1];
    expect(l.oculto).toBe(true);
    expect(paresDaLinha(l, { nomes: {}, fuso: "UTC" }).length).toBe(2);
  });

  it("valLegivel: um valor {oculto:true} não vira '1 item(s)' — mostra o texto de sem permissão", () => {
    expect(valLegivel("preco", { oculto: true }, {})).toBe(TEXTO_VALOR_OCULTO);
    expect(valLegivel("preco", { a: 1 }, {})).toBe("1 item(s)");
  });

  it("'Salvou' tem texto e tom próprios em ACAO_META (registro de seção, 1 por Salvar)", () => {
    expect(ACAO_META.salvar.label).toBe("Salvou");
  });
});
