/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a) — Task 7: o erro do banco e a tradução (`faltasDoErro`, `rotulosDasFaltas`, `mensagemErro`).
 * Os textos do banco são os de `_obrig_recusar` (994000/995000) e dos RAISE das migrations 993000, 995700, 996000, 997000 e 998000 — todos ASCII, P0001 (o `obrigatorios_so_super_admin` é 42501).
 */
import { describe, it, expect } from "vitest";
import { faltasDoErro, rotulosDasFaltas } from "@/lib/obrigatorios/erro";
import { mensagemErro, mensagemErroAoContinuar, textoErroEditarEmMassa } from "@/lib/erro-mensagem";

const p0001 = (message: string) => ({ code: "P0001", message });
const A = "11111111-1111-1111-1111-111111111111";
const B = "22222222-2222-2222-2222-222222222222";

describe("a dica de onde preencher as cores (a falta do banco não traz a origem do card)", () => {
  const dica = "Cor base e Cor apelido: preencha no cadastro do tecido (produto fabricado) ou nas variantes do produto (produto comprado).";
  it("Cor base ou Cor apelido nas faltas: os rótulos e a dica, em todo gesto (salvar, enviar, mover, continuar)", () => {
    expect(mensagemErro(p0001(`obrigatorios_faltando: ${A}=ref_sku_definidos,cor_base_definida`))).toBe(`Para salvar nesta etapa, preencha: REF / SKU, Cor base. ${dica}`);
    expect(mensagemErro(p0001(`obrigatorios_faltando_envio: ${A}=cor_apelido_definida`))).toBe(`Para enviar, preencha: Cor apelido. ${dica}`);
    expect(mensagemErro(p0001(`obrigatorios_faltando_mover: ${A}=preco_custo_calculado,cor_base_definida`))).toBe(`Para sair desta etapa, preencha: Preço de custo, Cor base. ${dica}`);
    expect(mensagemErroAoContinuar(p0001(`obrigatorios_faltando_mover: ${A}=cor_base_definida`))).toBe(`Para continuar, preencha: Cor base. ${dica}`);
  });
  it("sem cor nas faltas a mensagem é a de sempre (REF / SKU e Preço de custo não levam dica)", () => {
    expect(mensagemErro(p0001(`obrigatorios_faltando_mover: ${A}=ref_sku_definidos,preco_custo_calculado`))).toBe("Para sair desta etapa, preencha: REF / SKU, Preço de custo.");
  });
});

describe("faltasDoErro", () => {
  it("lê a gravação: cards, chaves na ordem recebida e o +N", () => {
    expect(faltasDoErro(p0001("obrigatorios_faltando: a=ncm_preenchido,categoria_definida;b=ncm_preenchido;+3"))).toEqual({
      tipo: "salvar", porCard: { a: ["ncm_preenchido", "categoria_definida"], b: ["ncm_preenchido"] }, aMais: 3,
    });
  });
  it("lê o envio e o mover com o tipo certo (o prefixo mais curto não engole os mais compridos)", () => {
    expect(faltasDoErro(p0001(`obrigatorios_faltando_envio: ${A}=ncm_preenchido,categoria_definida`))).toEqual({ tipo: "envio", porCard: { [A]: ["ncm_preenchido", "categoria_definida"] }, aMais: 0 });
    expect(faltasDoErro(p0001(`obrigatorios_faltando_mover: ${A}=ncm_preenchido;${B}=peso_preenchido`))).toEqual({
      tipo: "mover", porCard: { [A]: ["ncm_preenchido"], [B]: ["peso_preenchido"] }, aMais: 0,
    });
    expect(faltasDoErro(p0001(`obrigatorios_faltando: ${A}=ncm_preenchido`))?.tipo).toBe("salvar");
  });
  it("devolve null para outro P0001, outro código, mensagem vazia e lixo — nunca lança", () => {
    expect(faltasDoErro(p0001(`card_reprovado_pcp: ${A}`))).toBeNull();
    expect(faltasDoErro(p0001("obrigatorios_config_invalida: coluna"))).toBeNull();
    expect(faltasDoErro(p0001("obrigatorios_faltando_outra_coisa: a=x"))).toBeNull();
    expect(faltasDoErro({ code: "42501", message: "obrigatorios_faltando: a=ncm_preenchido" })).toBeNull();
    for (const lixo of [null, undefined, 7, {}, [], "", "qualquer coisa", new Error("não é este erro")]) expect(faltasDoErro(lixo)).toBeNull();
  });
  it("só vale com o código P0001 (o mesmo critério do mensagemErro): Error sem código e texto solto NÃO viram faltas", () => {
    // Task 9 (m1/m2 da Task 7): antes aceitava `code` vazio e o `mensagemErro` não — o aviso da tela e o toast discordavam.
    expect(faltasDoErro(new Error(`obrigatorios_faltando_envio: ${A}=ncm_preenchido`))).toBeNull();
    expect(faltasDoErro(`obrigatorios_faltando: ${A}=ncm_preenchido`)).toBeNull();
    expect(faltasDoErro({ message: `obrigatorios_faltando: ${A}=ncm_preenchido` })).toBeNull();
    expect(faltasDoErro({ error: { code: "P0001", message: `obrigatorios_faltando_mover: ${A}=ano_definido` } })?.tipo).toBe("mover");
    expect(faltasDoErro({ code: "P0001", message: `obrigatorios_faltando_envio: ${A}=ncm_preenchido` })?.tipo).toBe("envio");
  });
  it("item mal formado é ignorado; +N soma; id `__proto__` não vira protótipo", () => {
    const f = faltasDoErro(p0001(`obrigatorios_faltando: ;sem_igual;=x;${A}=;__proto__=ncm_preenchido;+2;+x`))!;
    expect(f.aMais).toBe(2);
    expect(Object.keys(f.porCard).sort()).toEqual([A, "__proto__"].sort());
    expect(f.porCard[A]).toEqual([]);
    expect(({} as Record<string, unknown>).ncm_preenchido).toBeUndefined();
  });
});

describe("rotulosDasFaltas", () => {
  it("chave → o nome do campo na tela, na ordem recebida, sem repetir", () => {
    expect(rotulosDasFaltas(["ncm_preenchido", "categoria_definida", "ncm_preenchido"])).toEqual(["NCM", "Categoria"]);
    expect(rotulosDasFaltas([])).toEqual([]);
  });
  it("chave fora do catálogo dos obrigatórios usa o rótulo do kanban; desconhecida volta crua (nunca some do aviso)", () => {
    expect(rotulosDasFaltas(["servico_aprovado"])).toEqual(["Aprovação de custo — aprovada"]);
    expect(rotulosDasFaltas(["chave_nova_do_banco"])).toEqual(["chave_nova_do_banco"]);
  });
});

describe("mensagemErro — os textos dos obrigatórios", () => {
  it("gravação: 1 card lista os campos; vários dizem quantos (nada foi alterado)", () => {
    expect(mensagemErro(p0001(`obrigatorios_faltando: ${A}=ncm_preenchido,categoria_definida`))).toBe("Para salvar nesta etapa, preencha: NCM, Categoria.");
    expect(mensagemErro(p0001(`obrigatorios_faltando: ${A}=ncm_preenchido;${B}=ncm_preenchido`))).toBe("2 cards estão com campos obrigatórios vazios. Nada foi alterado.");
    expect(mensagemErro(p0001(`obrigatorios_faltando: ${A}=ncm_preenchido;+3`))).toBe("4 cards estão com campos obrigatórios vazios. Nada foi alterado.");
  });
  it("envio: a lista dos campos (a tela da Explosão acrescenta 'no card do produto')", () => {
    expect(mensagemErro(p0001(`obrigatorios_faltando_envio: ${A}=ncm_preenchido,categoria_definida`))).toBe("Para enviar, preencha: NCM, Categoria.");
  });
  it("mover: 1 card lista os campos; vários dizem quantos (nada foi movido)", () => {
    expect(mensagemErro(p0001(`obrigatorios_faltando_mover: ${A}=ncm_preenchido,categoria_definida`))).toBe("Para sair desta etapa, preencha: NCM, Categoria.");
    expect(mensagemErro(p0001(`obrigatorios_faltando_mover: ${A}=ncm_preenchido;${B}=peso_preenchido`))).toBe("2 cards não podem avançar: há campos obrigatórios vazios. Nada foi movido.");
    expect(mensagemErro(p0001(`obrigatorios_faltando_mover: ${A}=ncm_preenchido;+1`))).toBe("2 cards não podem avançar: há campos obrigatórios vazios. Nada foi movido.");
  });
  it("mensagemErroAoContinuar (D, revisão final): o MESMO banco recusa, mas num gesto que não move → 'Para continuar', sem 'sair desta etapa' nem 'Nada foi movido'; o arraste segue no mensagemErro", () => {
    expect(mensagemErroAoContinuar(p0001(`obrigatorios_faltando_mover: ${A}=ncm_preenchido,categoria_definida`))).toBe("Para continuar, preencha: NCM, Categoria.");
    expect(mensagemErroAoContinuar(p0001("obrigatorios_faltando_mover: "))).toBe("Há campos obrigatórios vazios. Nada foi alterado.");
    expect(mensagemErroAoContinuar(p0001(`obrigatorios_faltando_mover: ${A}=ncm_preenchido;${B}=peso_preenchido`))).toBe("2 cards estão com campos obrigatórios vazios. Nada foi alterado.");
    // o erro vem no formato do PostgREST ou embrulhado em `error`: os campos são os mesmos de `faltasDoErro` (não se mexe nele)
    expect(mensagemErroAoContinuar({ error: { code: "P0001", message: `obrigatorios_faltando_mover: ${A}=ncm_preenchido` } })).toBe("Para continuar, preencha: NCM.");
    // o arraste e o "Mover para…" (mensagemErro) seguem com o texto de sempre
    expect(mensagemErro(p0001(`obrigatorios_faltando_mover: ${A}=ncm_preenchido`))).toBe("Para sair desta etapa, preencha: NCM.");
  });
  it("mensagemErroAoContinuar só troca a recusa de MOVER: salvar, envio e qualquer outro erro são o mensagemErro de sempre", () => {
    for (const msg of [`obrigatorios_faltando: ${A}=ncm_preenchido`, `obrigatorios_faltando_envio: ${A}=ncm_preenchido`, "card_reprovado_pcp: este card foi reprovado pelo PCP", "massa_indisponivel"]) {
      expect(mensagemErroAoContinuar(p0001(msg), "Erro")).toBe(mensagemErro(p0001(msg), "Erro"));
    }
    // sem P0001 (Error solto) não é recusa estruturada: cai no mensagemErro, que usa o fallback
    expect(mensagemErroAoContinuar(new Error(`obrigatorios_faltando_mover: ${A}=ncm_preenchido`), "Erro")).toBe(mensagemErro(new Error(`obrigatorios_faltando_mover: ${A}=ncm_preenchido`), "Erro"));
    expect(mensagemErroAoContinuar(null, "Erro ao salvar")).toBe(mensagemErro(null, "Erro ao salvar"));
  });
  it("sem nenhum item legível o texto continua dizendo o que aconteceu", () => {
    expect(mensagemErro(p0001("obrigatorios_faltando: "))).toBe("Há campos obrigatórios vazios. Nada foi alterado.");
    expect(mensagemErro(p0001("obrigatorios_faltando_mover: "))).toBe("Há campos obrigatórios vazios. Nada foi movido.");
    expect(mensagemErro(p0001("obrigatorios_faltando_envio: "))).toBe("Há campos obrigatórios vazios. Nada foi enviado.");
  });
  it("não engole o card em Reprovado da Explosão (Task 6C), que tem a própria tradução", () => {
    expect(mensagemErro(p0001(`card_reprovado_pcp: ${A}`))).toBe("Card está em Reprovado. Tire o card de Reprovado antes de enviar ao PCP.");
  });
  it("as portas de criação: o card já tinha dados gravados", () => {
    const texto = "Este card já tinha dados gravados. Recarregue a página e tente de novo.";
    for (const m of ["grade_inicial_ja_existe", "mo_inicial_ja_existe", "card_inicial_ja_existe", "card_inicial_so_bom", "card_inicial_exige_bom", "card_inicial_so_fabricado", "porta_inicial_indisponivel"]) {
      expect(mensagemErro(p0001(m)), m).toBe(texto);
    }
    expect(mensagemErro(p0001("card_inicial_ja_existe: detalhe futuro"))).toBe(texto);
  });
  it("nome parecido, mas diferente, não é traduzido por engano", () => {
    expect(mensagemErro(p0001("card_inicial_ja_existe_outro"))).toBe("card_inicial_ja_existe_outro");
  });
  it("criar card já enviado e identificador trocado", () => {
    expect(mensagemErro(p0001("obrig_criar_enviado: card A"))).toBe("Um card não pode ser criado já enviado à Explosão. Crie o card e envie pelo botão.");
    expect(mensagemErro(p0001("obrigatorios_id_alterado: o identificador da linha nao pode ser trocado por quem esta logado"))).toBe(
      "Uma linha do card não pode trocar de identificador. Nada foi gravado. Recarregue a página e tente de novo.",
    );
  });
  it("Editar em massa: campo, valor, forma e indisponível", () => {
    expect(mensagemErro(p0001("massa_campo_invalido: nome,origem"))).toBe("Um dos campos escolhidos não pode ser alterado em massa.");
    expect(mensagemErro(p0001("massa_indisponivel"))).toBe("A edição em massa está indisponível no momento.");
    expect(mensagemErro(p0001("massa_valor_invalido: linha_id"))).toBe("Um dos valores escolhidos não pode ser gravado em massa. Recarregue a página e tente de novo.");
    const forma = "A edição em massa foi montada de um jeito que o sistema não entende. Recarregue a página e tente de novo.";
    expect(mensagemErro(p0001("massa_grupos_invalidos: esperado uma lista"))).toBe(forma);
    expect(mensagemErro(p0001("massa_grupo_invalido: 2"))).toBe(forma);
  });
  it("Editar em massa: cadastro de outra loja ou apagado (P0002 nao_encontrado: <chave>) diz qual campo", () => {
    expect(mensagemErro({ code: "P0002", message: "nao_encontrado: linha_id" })).toBe("O valor escolhido em Linha não existe mais nesta loja. Recarregue a página e tente de novo.");
    const nomes: Record<string, string> = {
      colecao_id: "Coleção", categoria_principal_id: "Categoria", subcategoria1_id: "Subcategoria 1", subcategoria2_id: "Subcategoria 2",
      estilista_id: "Estilista", linha_id: "Linha", mes_id: "Mês", ano_id: "Ano",
    };
    for (const [chave, nome] of Object.entries(nomes)) {
      expect(mensagemErro({ code: "P0002", message: `nao_encontrado: ${chave}` }), chave).toBe(`O valor escolhido em ${nome} não existe mais nesta loja. Recarregue a página e tente de novo.`);
    }
    // o `nao_encontrado: modelo` de sempre não muda
    expect(mensagemErro({ code: "P0002", message: "nao_encontrado: modelo" })).toBe("Este card não existe mais (outra pessoa pode tê-lo excluído). Recarregue a tela.");
  });
  it("Config da Loja: configuração inválida, campo desconhecido e só o super admin", () => {
    for (const motivo of ["formato", "nivel", "nivel_formato", "condicao", "coluna", "exige_envio", "inicio"]) {
      expect(mensagemErro(p0001(`obrigatorios_config_invalida: ${motivo}`)), motivo).toBe("A configuração dos campos obrigatórios está inválida. Recarregue a página e tente de novo.");
    }
    expect(mensagemErro(p0001("obrigatorios_campo_desconhecido: campo_x,campo_y"))).toBe("Um dos campos escolhidos não existe mais na lista. Recarregue a página.");
    expect(mensagemErro({ code: "42501", message: "obrigatorios_so_super_admin" })).toBe("Só o super admin altera a lista de campos obrigatórios da loja.");
  });
  it("o 42501 comum e o P0001 comum continuam como antes", () => {
    expect(mensagemErro({ code: "42501", message: "permission denied for table x" })).toBe("Você não tem permissão para esta ação.");
    expect(mensagemErro(p0001("Mensagem própria em português."))).toBe("Mensagem própria em português.");
  });
});

describe("textoErroEditarEmMassa — o erro do banco no contexto da edição em massa (40P01, 57014)", () => {
  it("deadlock e tempo esgotado ganham o texto da edição em massa; o resto devolve null (a tela cai no mensagemErro)", () => {
    expect(textoErroEditarEmMassa({ code: "40P01", message: "deadlock detected" })).toBe("Outra pessoa estava alterando os mesmos cards. Tente de novo.");
    expect(textoErroEditarEmMassa({ code: "57014", message: "canceling statement due to statement timeout" })).toBe("A operação demorou demais. Tente com menos cards.");
    expect(textoErroEditarEmMassa({ code: "P0001", message: "massa_indisponivel" })).toBeNull();
    expect(textoErroEditarEmMassa(null)).toBeNull();
  });
  it("o texto geral de 40P01 e 57014 não muda para as outras telas", () => {
    expect(mensagemErro({ code: "40P01", message: "deadlock detected" })).toBe("Outra pessoa salvou ou excluiu este produto ao mesmo tempo. Nada foi gravado — tente de novo.");
    expect(mensagemErro({ code: "57014", message: "x" })).toBe("O salvamento demorou demais e foi cancelado — nada foi gravado. Tente de novo em instantes.");
  });
});
