// OC Tecido › campo "Entrada" (T4): a recusa ASCII do banco (`salvar_oc_tecido` → `_salvar_oc_tecido_core`, migration 20261231250000) vira o texto PT da tela.
//   P0001 + prefixo `entrada_colecao_invalida:` → "A coleção escolhida na Entrada não existe mais nesta loja. Escolha de novo nas sugestões."
//   outro P0001 (ou o prefixo em outro código / no meio da frase) NÃO casa — cai no fluxo normal de `mensagemErro`.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { mensagemEntradaOc, mensagemErro, TEXTO_ENTRADA_COLECAO_INVALIDA } from "@/lib/erro-mensagem";

const TEXTO = "A coleção escolhida na Entrada não existe mais nesta loja. Escolha de novo nas sugestões.";
const MSG_BANCO = "entrada_colecao_invalida: colecao de outra loja ou inexistente";

describe("erro-mensagem — Entrada da OC de Tecido", () => {
  it("o prefixo entrada_colecao_invalida: (P0001) → o texto exato da tela", () => {
    expect(TEXTO_ENTRADA_COLECAO_INVALIDA).toBe(TEXTO);
    expect(mensagemEntradaOc("P0001", MSG_BANCO)).toBe(TEXTO);
    expect(mensagemEntradaOc("P0001", "entrada_colecao_invalida:")).toBe(TEXTO);
    expect(mensagemErro({ code: "P0001", message: MSG_BANCO }, "Erro ao salvar")).toBe(TEXTO);
    // o erro do supabase-js chega como objeto { code, message }; o fallback da tela não vence a tradução
    expect(mensagemErro({ code: "P0001", message: MSG_BANCO }, "fallback")).toBe(TEXTO);
  });

  it("outro P0001 não casa (função nova devolve null; o `mensagemErro` segue o fluxo de sempre)", () => {
    expect(mensagemEntradaOc("P0001", "oc_recebida_so_desmarcar: a OC ja foi recebida")).toBeNull();
    expect(mensagemEntradaOc("P0001", "entrada_outra_coisa: x")).toBeNull();
    expect(mensagemEntradaOc("P0001", "")).toBeNull();
    expect(mensagemErro({ code: "P0001", message: "Informe o fornecedor." }, "fallback")).toBe("Informe o fornecedor."); // P0001 já em PT passa direto
    expect(mensagemErro({ code: "P0001", message: "entrada_outra_coisa: x" }, "fallback")).not.toBe(TEXTO);
  });

  it("só vale com o código P0001 e com o prefixo no COMEÇO da mensagem", () => {
    expect(mensagemEntradaOc("42501", MSG_BANCO)).toBeNull();
    expect(mensagemEntradaOc("P0409", MSG_BANCO)).toBeNull();
    expect(mensagemEntradaOc("", MSG_BANCO)).toBeNull();
    expect(mensagemEntradaOc("P0001", `erro: ${MSG_BANCO}`)).toBeNull();
    expect(mensagemErro({ code: "42501", message: MSG_BANCO }, "fallback")).not.toBe(TEXTO);
  });

  it("anti-drift: o prefixo é o que a migration 20261231250000 levanta (ASCII, P0001)", () => {
    const sql = readFileSync(resolve(__dirname, "../../supabase/migrations/20261231250000_oc_tecido_entrada.sql"), "utf8");
    expect(sql).toContain(`RAISE EXCEPTION '${MSG_BANCO}' USING ERRCODE = 'P0001'`);
    expect(MSG_BANCO).toMatch(/^[\x20-\x7e]+$/); // só ASCII (regra "RAISE 5xx só ASCII")
  });
});
