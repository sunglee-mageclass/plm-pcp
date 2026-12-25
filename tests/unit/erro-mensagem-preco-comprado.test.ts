// Deploy E, Task 9B (turno 2) — as recusas de `salvar_card_comprado_com_preco` (preço do card COMPRADO na mesma transação do Salvar do Sheet) viram texto PT. Os textos do banco são ASCII
// (migration 20261231998900); a tela os traduz aqui. Cada caso usa o texto EXATO que a função levanta.
import { describe, it, expect } from "vitest";
import {
  mensagemErro, mensagemPrecoComprado, textoErroSalvarCard, TEXTO_CARD_SEM_PRODUTO_COMPRADO, TEXTO_PRECO_MARKUP_NO_IMPORTADO, TEXTO_PRECO_FORMATO_INVALIDO, TEXTO_TROQUE_A_LOJA_PARA_O_PRECO,
  TEXTO_SESSAO_EXPIRADA, TEXTO_SALVOU_AO_MESMO_TEMPO, TEXTO_CARD_SALVO_AO_MESMO_TEMPO,
} from "@/lib/erro-mensagem";
import { lerArquivo } from "../integration/audg-helpers";

const erro = (code: string, message: string, extra: Record<string, unknown> = {}) => ({ code, message, ...extra });
const tudoPT = (t: string) => !/[a-z]+_[a-z_]+:|nao |Nao |Modulo /.test(t);

describe("recusas da função do preço do comprado → texto PT", () => {
  it("card_sem_produto_comprado (as 2 formas do banco)", () => {
    for (const m of ["card_sem_produto_comprado: o card nao tem produto comprado ligado", "card_sem_produto_comprado: o card nao e de produto comprado"]) {
      expect(mensagemErro(erro("P0001", m))).toBe(TEXTO_CARD_SEM_PRODUTO_COMPRADO);
    }
  });

  it("as 5 variantes de preco_invalido: o markup no importado tem texto próprio; as 4 de formato dizem a mesma coisa", () => {
    expect(mensagemErro(erro("P0001", "preco_invalido: markup nao se aplica ao produto importado"))).toBe(TEXTO_PRECO_MARKUP_NO_IMPORTADO);
    for (const m of [
      "preco_invalido: esperado um objeto", "preco_invalido: chave desconhecida (preco_venda)",
      "preco_invalido: tocar_varejo deve ser verdadeiro ou falso", "preco_invalido: preco_varejo_fixo deve ser numero ou nulo",
    ]) expect(mensagemErro(erro("P0001", m)), m).toBe(TEXTO_PRECO_FORMATO_INVALIDO);
  });

  it("login e módulo em ASCII da função nova", () => {
    expect(mensagemErro(erro("P0001", "Nao autenticado"))).toBe(TEXTO_SESSAO_EXPIRADA);
    for (const m of ["Modulo criacao nao habilitado para esta loja", "Modulo Produto Acabado nao habilitado para esta loja", "Modulo Produto Importado nao habilitado para esta loja"]) {
      const t = mensagemErro(erro("42501", m));
      expect(t, m).toMatch(/^Esta ação precisa d/);
      expect(tudoPT(t), t).toBe(true);
    }
    expect(mensagemErro(erro("42501", "Modulo Produto Acabado nao habilitado para esta loja"))).toContain("Produto Acabado");
    expect(mensagemErro(erro("42501", "Modulo Produto Importado nao habilitado para esta loja"))).toContain("Produto Importado");
  });

  it("as que já tinham texto seguem com ele: preco_fechado, sem permissão de preço, P0409 e nao_encontrado: modelo", () => {
    expect(mensagemErro(erro("42501", "preco_fechado"))).toMatch(/preço está fechado/);
    const perm = mensagemErro(erro("42501", "sem_permissao_pagina: criacao_planejamento:preco_venda|criacao_planejamento:preco_atacado"));
    expect(tudoPT(perm), perm).toBe(true);
    expect(perm).not.toMatch(/criacao_planejamento:/);
    expect(mensagemErro(erro("P0409", "conflito_versao: card"))).toMatch(/Outra pessoa salvou/);
    const nf = mensagemErro(erro("P0002", "nao_encontrado: modelo"));
    expect(tudoPT(nf), nf).toBe(true);
    expect(nf).not.toMatch(/nao_encontrado/);
  });

  it("outras mensagens não são engolidas: P0001 em PT e outros códigos passam adiante", () => {
    expect(mensagemPrecoComprado("P0001", "O preço precisa ser maior que zero.")).toBeNull();
    expect(mensagemPrecoComprado("42501", "preco_invalido: esperado um objeto")).toBeNull(); // só no código certo
    expect(mensagemErro(erro("P0001", "O preço precisa ser maior que zero."))).toBe("O preço precisa ser maior que zero.");
  });

  it("anti-drift: cada RAISE ASCII da migration que a tela traduz está coberto (a migration não ganha mensagem nova sem texto aqui)", () => {
    const sql = lerArquivo("supabase/migrations/20261231998900_obrig_preco_comprado_card.sql");
    const raises = [...sql.matchAll(/RAISE EXCEPTION '([^'%]*?)(?:%[^']*)?'(?:[^;]*?ERRCODE = '([0-9A-Z]+)')?/g)].map((m) => ({ msg: m[1].trim(), code: m[2] ?? "P0001" }));
    const doBanco = raises.filter((r) => !r.msg.startsWith("obrig9989")); // as `obrig9989` são da guarda da própria migration (nunca chegam à tela)
    expect(doBanco.length).toBeGreaterThan(8);
    for (const r of doBanco) {
      const exemplo = r.msg.replace(/\(\)$/, "").replace(/ \($/, "").replace(/^(preco_invalido: )$/, "$1esperado um objeto");
      const t = mensagemErro(erro(r.code, exemplo));
      expect(t !== exemplo && tudoPT(t), `${r.code} ${exemplo} -> ${t}`).toBe(true); // traduzida (texto diferente do ASCII do banco) e sem sobra técnica
    }
  });
});

describe("Salvar do Sheet — Produto não encontrado só pela via do preço; 40P01 do Salvar", () => {
  it("super admin com outra loja ativa: 'Produto não encontrado' vindo da função do preço pede para trocar a loja ativa", () => {
    const e = erro("P0001", "Produto não encontrado", { viaPrecoComprado: true });
    expect(textoErroSalvarCard(e, () => null)).toBe(TEXTO_TROQUE_A_LOJA_PARA_O_PRECO);
    expect(TEXTO_TROQUE_A_LOJA_PARA_O_PRECO).toBe("Troque a loja ativa para a loja deste card para salvar o preço.");
  });

  it("o MESMO texto vindo de outra via (sem a marca) NÃO ganha esse sentido", () => {
    expect(textoErroSalvarCard(erro("P0001", "Produto não encontrado"), () => null)).toBeNull();
    expect(textoErroSalvarCard(erro("P0001", "Produto não encontrado", { viaPrecoComprado: false }), () => null)).toBeNull();
    expect(mensagemErro(erro("P0001", "Produto não encontrado"))).toBe("Produto não encontrado");
  });

  it("40P01 pela via do preço (a função única foi a vítima do deadlock card × produto): o texto da tarefa; sem a marca (outras vias do Salvar) segue o da Ruling 30", () => {
    expect(textoErroSalvarCard(erro("40P01", "deadlock detected", { viaPrecoComprado: true }), () => null)).toBe(TEXTO_CARD_SALVO_AO_MESMO_TEMPO);
    expect(TEXTO_CARD_SALVO_AO_MESMO_TEMPO).toBe("Outra pessoa estava salvando este card ao mesmo tempo. Tente de novo.");
    expect(textoErroSalvarCard(erro("40P01", "deadlock detected"), () => null)).toBe(TEXTO_SALVOU_AO_MESMO_TEMPO);
  });

  it("card sem produto: o texto manda salvar primeiro SEM o preço (não em círculo)", () => {
    expect(TEXTO_CARD_SEM_PRODUTO_COMPRADO).toMatch(/Salve primeiro sem o preço/);
  });
});
