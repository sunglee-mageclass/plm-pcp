import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { mensagemErro, mensagemSegS3, mensagemAuditoria } from "@/lib/erro-mensagem";
import { RespostaAuditoriaInvalida } from "@/lib/auditoria/leitor";

const SEM_PERMISSAO_AUDITORIA = "Você não tem permissão para ver a Auditoria. Peça a quem administra o sistema para liberar o \"Ver Auditoria\".";

describe("mensagens da Auditoria (erro-mensagem)", () => {
  it("I-2: resposta torta do banco (RespostaAuditoriaInvalida) chega à tela como texto em português, sem o motivo técnico e sem cair no texto genérico", () => {
    const e = new RespostaAuditoriaInvalida("auditoria_listar", "`grupos` não é lista");
    const t = mensagemErro(e, "fb");
    expect(t).toBe("A Auditoria devolveu uma resposta que o sistema não entendeu. Tente de novo; se continuar, avise o suporte.");
    expect(t).not.toBe("fb");
    expect(t).not.toContain("grupos");
  });

  it("N-3: o erro tipado é reconhecido pelo TIPO, não pelo texto (mudar a frase não manda para o texto genérico)", () => {
    const e = new RespostaAuditoriaInvalida("auditoria_pessoas", "`pessoas` não é lista");
    e.message = "Resposta ruim"; // sem acento e sem palavra que o `PARECE_PT` reconheça
    expect(mensagemErro(e, "fb")).toBe("Resposta ruim");
    expect(mensagemErro(new Error("Resposta ruim"), "fb")).toBe("fb"); // um Error comum com o mesmo texto continua indo para o texto da tela
  });

  it("auditoria_obrigatoria: a ação não foi feita porque o registro não pôde ser gravado", () => {
    const t = mensagemErro({ code: "P0001", message: "auditoria_obrigatoria: parcelas" }, "fb");
    expect(t).toBe("Esta ação não foi feita porque não foi possível registrá-la na Auditoria. Tente de novo; se continuar, avise o suporte.");
    expect(t).not.toContain("parcelas");
    expect(t).not.toContain("auditoria_obrigatoria");
  });

  it("auditoria_sem_autor: sem saber quem fez, a ação não acontece", () => {
    expect(mensagemErro({ code: "P0001", message: "auditoria_sem_autor: user_roles" }, "fb")).toBe(
      "Esta ação não foi feita porque o sistema não soube quem a fez. Saia e entre de novo no sistema e tente outra vez.",
    );
  });

  it("sem_permissao_ver: auditoria fala da Auditoria — e NÃO do estoque (o texto genérico da mesma recusa)", () => {
    const t = mensagemErro({ code: "42501", message: "sem_permissao_ver: auditoria" }, "fb");
    expect(t).toBe(SEM_PERMISSAO_AUDITORIA);
    expect(t.toLowerCase()).not.toContain("estoque");
    // quem chama mensagemSegS3 direto também recebe o texto certo
    expect(mensagemSegS3("42501", "sem_permissao_ver: auditoria")).toBe(SEM_PERMISSAO_AUDITORIA);
  });

  it("sem_permissao_ver de OUTRA tela segue com o texto antigo (nenhuma regressão)", () => {
    const antigo = mensagemSegS3("42501", "sem_permissao_ver: entrada_oc_aviamento");
    expect(antigo).toMatch(/estoque/i);
    expect(mensagemErro({ code: "42501", message: "sem_permissao_ver: entrada_oc_aviamento" }, "fb")).toBe(antigo);
  });

  it("busca curta, filtro inválido (inclusive modelo_id), cursor inválido e exportação inválida (§12)", () => {
    expect(mensagemErro({ code: "P0001", message: "auditoria_busca_curta: minimo 3 caracteres" }, "fb")).toBe("Digite pelo menos 3 letras para buscar.");
    expect(mensagemErro({ code: "P0001", message: "auditoria_filtro_invalido: de" }, "fb")).toBe("O filtro \"Período (de)\" não é válido. Mude o filtro e tente de novo.");
    expect(mensagemErro({ code: "P0001", message: "auditoria_filtro_invalido: user_id" }, "fb")).toBe("O filtro \"Pessoa\" não é válido. Mude o filtro e tente de novo.");
    expect(mensagemErro({ code: "P0001", message: "auditoria_filtro_invalido: modelo_id" }, "fb")).toBe("O filtro \"Produto\" não é válido. Mude o filtro e tente de novo.");
    expect(mensagemErro({ code: "P0001", message: "auditoria_filtro_invalido: campo_novo" }, "fb")).toBe("Um dos filtros da Auditoria não é válido. Mude o filtro e tente de novo.");
    expect(mensagemErro({ code: "P0001", message: "auditoria_cursor_invalido" }, "fb")).toBe(
      "Não foi possível abrir a próxima parte da lista. Atualize a Auditoria e tente de novo.",
    );
    const exp = mensagemErro({ code: "P0001", message: "auditoria_exportacao_invalida: linhas" }, "fb");
    expect(exp).not.toBe("fb");
    expect(exp).not.toContain("auditoria_exportacao_invalida");
    expect(exp).toMatch(/exportação/i);
  });

  it("as 5 recusas da troca de acesso (680000)", () => {
    expect(mensagemErro({ code: "P0001", message: "acesso_dados_invalidos: informe a pessoa, o nome e o e-mail" }, "fb")).toBe(
      "Os dados do acesso não estão completos. Confira a pessoa, o nome e o e-mail e tente de novo.",
    );
    expect(mensagemErro({ code: "P0001", message: "acesso_papel_invalido: dono" }, "fb")).toBe("Esse papel não existe. Escolha outro papel e tente de novo.");
    expect(mensagemErro({ code: "P0001", message: "acesso_usuario_ja_existe: 301cb509-1111-4222-8333-444455556666" }, "fb")).toBe("Esta pessoa já tem acesso cadastrado.");
    expect(mensagemErro({ code: "P0001", message: "acesso_usuario_nao_encontrado: 301cb509-1111-4222-8333-444455556666" }, "fb")).toBe(
      "Não encontramos esta pessoa. Atualize a lista e tente de novo.",
    );
    expect(mensagemErro({ code: "P0001", message: "acesso_conferencia: o acesso de 301cb509 nao ficou como o pedido (papeis: user)" }, "fb")).toBe(
      "O acesso não ficou como foi pedido, por isso nada foi alterado. Confira o usuário e tente de novo.",
    );
  });

  it("o erro do servidor chega SEM código (Error comum): traduz pelo começo do texto", () => {
    expect(mensagemErro(new Error("auditoria_obrigatoria: user_roles"), "fb")).toMatch(/^Esta ação não foi feita/);
    expect(mensagemErro(new Error("acesso_papel_invalido: dono"), "fb")).toBe("Esse papel não existe. Escolha outro papel e tente de novo.");
    expect(mensagemErro(new Error("sem_permissao_ver: auditoria"), "fb")).toBe(SEM_PERMISSAO_AUDITORIA);
    expect(mensagemErro("auditoria_busca_curta: x", "fb")).toBe("Digite pelo menos 3 letras para buscar.");
  });

  it("guarda o texto depois do travessão (o que ficou gravado) — não perde a nota do servidor", () => {
    const e = new Error("auditoria_obrigatoria: user_roles — o papel novo foi desfeito e o anterior foi mantido.");
    const t = mensagemErro(e, "fb");
    expect(t).toBe(
      "Esta ação não foi feita porque não foi possível registrá-la na Auditoria. Tente de novo; se continuar, avise o suporte. O papel novo foi desfeito e o anterior foi mantido.",
    );
    const perigosa = mensagemErro(new Error("auditoria_sem_autor: user_roles — o papel novo ficou gravado junto com o anterior: confira o usuário."), "fb");
    expect(perigosa).toContain("O papel novo ficou gravado junto com o anterior: confira o usuário.");
    expect(mensagemErro({ code: "P0001", message: "acesso_papel_invalido: dono — nenhum papel foi apagado; o papel anterior foi mantido." }, "fb")).toBe(
      "Esse papel não existe. Escolha outro papel e tente de novo. Nenhum papel foi apagado; o papel anterior foi mantido.",
    );
  });

  it("as frases do servidor da troca de acesso (Task 6): prefixo traduzido, nota depois do travessão guardada inteira", () => {
    // criação recusada, nada gravado: `${bruto} — o usuário não foi criado.`
    expect(mensagemErro(new Error("acesso_papel_invalido: dono — o usuário não foi criado."), "fb")).toBe(
      "Esse papel não existe. Escolha outro papel e tente de novo. O usuário não foi criado.",
    );
    // edição recusada que o servidor relê (`ErroDeAcesso`): `${bruto} — ${nota}` + aviso do e-mail que vale para entrar
    const edicao = new Error(
      "acesso_conferencia: o acesso de 301cb509 nao ficou como o pedido (papeis: user) — nada foi alterado: o cadastro e o papel continuam como estavam. " +
        "Porém o login já mudou para o e-mail NOVO (ana@loja.com) e não foi possível devolvê-lo ao antigo (falhou). Para entrar, a pessoa deve usar o e-mail ana@loja.com, mesmo que a lista mostre velho@loja.com.",
    );
    const t = mensagemErro(edicao, "fb");
    expect(t.startsWith("O acesso não ficou como foi pedido, por isso nada foi alterado. Confira o usuário e tente de novo. Nada foi alterado:")).toBe(true);
    expect(t).toContain("o e-mail NOVO (ana@loja.com)");
    expect(t).toContain("Para entrar, a pessoa deve usar o e-mail ana@loja.com, mesmo que a lista mostre velho@loja.com.");
    expect(t).not.toContain("acesso_conferencia");
    // cadastro que ficou diferente do pedido
    const dif = mensagemErro(new Error("acesso_usuario_nao_encontrado: 301cb509 — o cadastro não está mais na lista: confira o usuário."), "fb");
    expect(dif).toBe("Não encontramos esta pessoa. Atualize a lista e tente de novo. O cadastro não está mais na lista: confira o usuário.");
    // banco sem a função nova (`acesso_funcao_ausente`, escrito pelo servidor, não pelo banco)
    const ausente = mensagemErro(
      new Error(
        "acesso_funcao_ausente: o banco ainda não recebeu a atualização desta tela (função admin_trocar_acesso); avise o suporte: a atualização do banco está pendente — o cadastro não foi gravado.",
      ),
      "fb",
    );
    expect(ausente).toBe("O banco ainda não recebeu a atualização desta tela. Avise o suporte: a atualização do banco está pendente. O cadastro não foi gravado.");
    expect(mensagemErro({ code: "P0001", message: "acesso_funcao_ausente: x" }, "fb")).toBe(
      "O banco ainda não recebeu a atualização desta tela. Avise o suporte: a atualização do banco está pendente.",
    );
  });

  it("mensagemAuditoria: texto que não é da Auditoria devolve null (a cadeia segue)", () => {
    expect(mensagemAuditoria("P0001", "oc_numero_so_pela_rpc: x")).toBeNull();
    expect(mensagemAuditoria("42501", "sem_permissao_ver: entrada_oc_tecido")).toBeNull();
    expect(mensagemAuditoria("", "")).toBeNull();
    // o prefixo tem de estar no COMEÇO: citar o nome no meio do texto não conta
    expect(mensagemAuditoria("P0001", "falhou em auditoria_obrigatoria: x")).toBeNull();
    // `auditoria_x` NÃO é o prefixo `auditoria_obrigatoria`, nem `sem_permissao_ver: auditoria_x` é a Auditoria
    expect(mensagemAuditoria("P0001", "auditoria_obrigatoria_x: y")).toBeNull();
    expect(mensagemAuditoria("42501", "sem_permissao_ver: auditoria_outra")).toBeNull();
  });

  it("anti-drift: TODO prefixo de recusa das migrations 600000–690000 (só estas: a 700000 da baixa tem os próprios prefixos) (fora os avisos internos audg*) tem tradução", () => {
    const pasta = "supabase/migrations";
    const arquivos = readdirSync(pasta).filter((f) => /^202612316\d{5}_.*\.sql$/.test(f));
    expect(arquivos.length).toBeGreaterThanOrEqual(9);
    // A 640000 (revisada) REDECLARA funções antigas com recusas que já existiam antes da frente (`conflito_versao`, `itens_invalidos`, `oc_*`…): essas já têm tradução própria e não
    // são desta frente. Só conta o prefixo que NENHUMA migration anterior à 600000 já usava. Exceção declarada: `sem_permissao_ver` existia (R3, extrato de estoque) e GANHOU o sentido
    // `sem_permissao_ver: auditoria` — o texto novo está em `ehSemPermissaoVerAuditoria`.
    const jaExistiam = new Set<string>();
    for (const f of readdirSync(pasta)) {
      if (!f.endsWith(".sql") || f >= "20261231600000") continue;
      for (const m of readFileSync(`${pasta}/${f}`, "utf8").matchAll(/RAISE EXCEPTION '([a-z0-9_]+)(?:: |')/g)) jaExistiam.add(m[1]);
    }
    const prefixos = new Map<string, string>(); // prefixo → SQLSTATE
    for (const f of arquivos) {
      const sql = readFileSync(`${pasta}/${f}`, "utf8");
      for (const m of sql.matchAll(/RAISE EXCEPTION '([a-z0-9_]+)(?:: |')[^;]*?ERRCODE = '(\w+)'/g)) {
        if (m[1].startsWith("audg")) continue;
        if (jaExistiam.has(m[1]) && m[1] !== "sem_permissao_ver") continue;
        prefixos.set(m[1], m[2]);
      }
    }
    expect([...prefixos.keys()].sort()).toEqual([
      "acesso_conferencia", "acesso_dados_invalidos", "acesso_papel_invalido", "acesso_usuario_ja_existe", "acesso_usuario_nao_encontrado",
      "auditoria_busca_curta", "auditoria_cursor_invalido", "auditoria_exportacao_invalida", "auditoria_filtro_invalido", "auditoria_obrigatoria", "auditoria_sem_autor", "sem_permissao_ver",
    ]);
    for (const [prefixo, estado] of prefixos) {
      const bruto = prefixo === "auditoria_cursor_invalido" ? prefixo : `${prefixo}: xyz`;
      const t = mensagemErro({ code: estado, message: bruto }, "fb");
      expect(t, prefixo).not.toBe("fb");
      expect(t, prefixo).not.toContain(prefixo);
      expect(t, prefixo).toMatch(/[áàâãéêíóôõúüç ]/); // texto em português, não o código cru
    }
  });
});
