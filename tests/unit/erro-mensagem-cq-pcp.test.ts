// CQ do PCP (Deploy F, Tarefa 12) — as recusas do banco (RAISE só em ASCII, `cq_pcp_*`) viram texto em português na tela. 1 `it` por erro; a tela chama `mensagemErro` (passa por
// `mensagemBackend`), então cada texto é conferido pelos DOIS caminhos, e nunca sai o código cru.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MENSAGENS_SEG_S3, mensagemBackend, mensagemErro, textoSemPermissaoPagina } from "@/lib/erro-mensagem";

const GENERICO = "Há uma medida ou linha inválida. Confira os valores e tente de novo.";
const LIMITE = "Este CQ tem linhas demais (até 80) ou ficou grande demais. Remova algumas linhas e tente de novo.";

function confere(code: string, message: string, texto: string): void {
  expect(mensagemBackend(code, message), `mensagemBackend(${code}, ${message})`).toBe(texto);
  expect(mensagemErro({ code, message }, "Erro genérico da tela"), `mensagemErro(${code}, ${message})`).toBe(texto);
  expect(texto).not.toMatch(/cq_pcp|conflito_versao|sem_permissao_pagina/);
}

describe("mensagemBackend / mensagemErro — CQ do PCP (os 9 erros da tabela do brief)", () => {
  it("cq_pcp_expedicao_pendente", () => {
    confere("P0001", "cq_pcp_expedicao_pendente", "Este produto ainda não foi recebido e confirmado na Expedição.");
  });
  it("cq_pcp_ja_confirmado", () => {
    confere("P0001", "cq_pcp_ja_confirmado", "Este CQ já foi confirmado. Reabra para alterar as medidas.");
  });
  it("cq_pcp_nao_confirmado", () => {
    confere("P0001", "cq_pcp_nao_confirmado", "Este CQ não está confirmado.");
  });
  it("cq_pcp_linhas_invalidas: <detalhe> → o texto genérico da medida ou linha inválida", () => {
    for (const detalhe of ["formato", "item", "chave", "chave_padrao", "rotulo", "manual", "medidas", "medida", "tam", "cm"]) {
      confere("P0001", `cq_pcp_linhas_invalidas: ${detalhe}`, GENERICO);
    }
    // detalhe novo ou ausente: o mesmo texto genérico, nunca o código cru
    confere("P0001", "cq_pcp_linhas_invalidas: detalhe_novo", GENERICO);
    confere("P0001", "cq_pcp_linhas_invalidas", GENERICO);
  });
  it("cq_pcp_linhas_invalidas: limite → o texto próprio (mais de 80 linhas OU pacote acima de 128 KB: as duas recusas do banco levantam `limite`)", () => {
    confere("P0001", "cq_pcp_linhas_invalidas: limite", LIMITE);
    const sql = readFileSync("supabase/migrations/20261231999900_cq_pcp_config_e_medidas.sql", "utf8");
    // o texto vale para as DUAS condições que levantam `limite` na migration (e só para elas)
    expect(sql).toMatch(/jsonb_array_length\(_linhas\) > 80 THEN\s+RAISE EXCEPTION 'cq_pcp_linhas_invalidas: limite'/);
    expect(sql).toMatch(/pg_column_size\(_linhas\) > 131072 THEN\s+RAISE EXCEPTION 'cq_pcp_linhas_invalidas: limite'/);
    // medidas demais numa linha é OUTRO detalhe (`medidas`): texto genérico, sem prometer limite de linhas
    expect(sql).toMatch(/jsonb_array_length\(v_it -> 'medidas'\) > 40 THEN\s+RAISE EXCEPTION 'cq_pcp_linhas_invalidas: medidas'/);
    confere("P0001", "cq_pcp_linhas_invalidas: medidas", GENERICO);
  });
  it("conflito_versao: cq_pcp (P0409)", () => {
    confere("P0409", "conflito_versao: cq_pcp", "Outra pessoa alterou este CQ. Recarregue para ver a versão atual.");
  });
  it("cq_pcp_desativado", () => {
    confere("P0001", "cq_pcp_desativado", "O CQ do PCP está desligado no momento.");
  });
  it("cq_pcp_duplicado", () => {
    confere("P0001", "cq_pcp_duplicado", "Este produto já tem um CQ do PCP. Recarregue a página.");
  });
  it("cq_pcp_config_invalida: <coluna> → qualquer das 4 colunas", () => {
    for (const coluna of ["cq_pcp_pp", "cq_pcp_pa", "cq_pcp_pi", "cq_pcp_acessorios", "null"]) {
      confere("P0001", `cq_pcp_config_invalida: ${coluna}`, "Valor inválido na configuração do CQ do PCP.");
    }
  });
  it("sem_permissao_pagina: producao_cq_pcp → o texto padrão de sem permissão, com o nome da página (nunca a chave técnica)", () => {
    const texto = mensagemErro({ code: "42501", message: "sem_permissao_pagina: producao_cq_pcp" }, "Erro genérico da tela");
    expect(texto).toBe(textoSemPermissaoPagina(["producao_cq_pcp"]));
    expect(texto).not.toContain("producao_cq_pcp");
    expect(texto).not.toContain("sem_permissao_pagina");
    expect(texto).toMatch(/^Você não tem permissão para editar .*CQ.*\. Peça ao administrador da loja\.$/);
    // é o MESMO formato das outras páginas (o texto padrão que já existia), não um texto novo
    expect(texto).toBe(MENSAGENS_SEG_S3.sem_permissao_pagina(texto.slice("Você não tem permissão para editar ".length, -". Peça ao administrador da loja.".length)));
  });
});

describe("mensagemBackend / mensagemErro — as 2 traduções a mais (decisões do coordenador)", () => {
  it("cq_pcp_sem_medida → pede ao menos uma medida (decisão do dono: confirmar sem medida é recusado)", () => {
    confere("P0001", "cq_pcp_sem_medida", "Preencha pelo menos uma medida antes de confirmar.");
  });
  it("cq_pcp_rotulo_repetido → duas linhas com o mesmo nome (o servidor não diz qual)", () => {
    confere("P0001", "cq_pcp_rotulo_repetido", "Duas linhas têm o mesmo nome. Renomeie uma delas e salve de novo.");
  });
});

describe("anti-drift: todo `RAISE EXCEPTION 'cq_pcp_…'` das migrations do CQ do PCP tem tradução", () => {
  const ARQUIVOS = [
    "supabase/migrations/20261231999900_cq_pcp_config_e_medidas.sql",
    "supabase/migrations/20261231999920_cq_pcp_rebaixa_expedicao.sql",
    // o NEUTRO (o inverso deixa as funções devolvendo `cq_pcp_desativado`)
    "supabase/rollback/20261231999900_cq_pcp_config_e_medidas_down.sql",
  ];
  const codigos = new Set<string>();
  for (const f of ARQUIVOS) for (const m of readFileSync(f, "utf8").matchAll(/RAISE EXCEPTION '(cq_pcp_[a-z_]+)(:[^']*)?'/g)) codigos.add(m[1]);

  it("a lista de códigos que o banco levanta é a esperada (código novo no banco reprova aqui até alguém traduzir)", () => {
    expect([...codigos].sort()).toEqual([
      "cq_pcp_config_invalida", "cq_pcp_desativado", "cq_pcp_duplicado", "cq_pcp_expedicao_pendente", "cq_pcp_ja_confirmado", "cq_pcp_linhas_invalidas",
      "cq_pcp_nao_confirmado", "cq_pcp_rotulo_repetido", "cq_pcp_sem_medida",
    ]);
  });
  it("cada código sai em português, sem o código cru (com e sem o detalhe depois dos dois-pontos)", () => {
    for (const c of codigos) {
      for (const msg of [c, `${c}: detalhe`]) {
        const texto = mensagemErro({ code: "P0001", message: msg }, "Erro genérico da tela");
        expect(texto, msg).not.toMatch(/cq_pcp/);
        expect(texto, msg).not.toBe("Erro genérico da tela");
        expect(texto, msg).toMatch(/[ÁÉÍÓÚÂÊÔÃÕÇáéíóúâêôãõç]|CQ|Preencha|Duas/);
      }
    }
  });
});

describe("outros erros não mudam", () => {
  it("o P0409 de outro domínio segue no texto genérico e o P0001 de outro assunto segue passando", () => {
    expect(mensagemErro({ code: "P0409", message: "conflito_versao: modelos" })).toBe(
      "Outra pessoa salvou este registro agora há pouco. A tela foi atualizada — confira suas alterações e salve de novo.",
    );
    expect(mensagemBackend("P0001", "outro_codigo: x")).toBeNull();
    expect(mensagemBackend("P0409", "conflito_versao: config_loja")).toBeNull();
  });
});
