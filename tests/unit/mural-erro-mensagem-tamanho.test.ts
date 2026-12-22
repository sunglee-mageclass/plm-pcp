// Mural, tamanho do adesivo (Task 12R; migration 20261231990000): os erros de `mural_redimensionar_adesivo` têm texto em PT-BR em `src/lib/erro-mensagem.ts`.
// `mural_adesivo_invalido: tamanho` tem o texto PRÓPRIO (as outras razões de `mural_adesivo_invalido` seguem na frase geral); o 42501, o P0002 e o P0409 já eram do adesivo e valem iguais.
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { TEXTOS_NAO_ENCONTRADO, mensagemErro, mensagemMural } from "@/lib/erro-mensagem";

const erro = (code: string, message: string) => ({ code, message });
const ARQUIVO = "supabase/migrations/20261231990000_mural_adesivo_tamanho.sql";

describe("mensagemMural — tamanho do adesivo", () => {
  it("`mural_adesivo_invalido: tamanho` diz 'Tamanho fora do limite do adesivo.'; as outras razões seguem na frase geral", () => {
    expect(mensagemMural("P0001", "mural_adesivo_invalido: tamanho")).toBe("Tamanho fora do limite do adesivo.");
    expect(mensagemErro(erro("P0001", "mural_adesivo_invalido: tamanho"), "x")).toBe("Tamanho fora do limite do adesivo.");
    expect(mensagemMural("P0001", "mural_adesivo_invalido: posicao")).toMatch(/posição é inválida/);
    expect(mensagemMural("P0001", "mural_adesivo_invalido")).toBe(mensagemMural("P0001", "mural_adesivo_invalido: colecao"));
    expect(mensagemMural("42501", "mural_adesivo_invalido: tamanho")).toBeNull();   // só o P0001 do Mural
  });

  it("o conflito de versão, o adesivo que sumiu e a falta de permissão do redimensionar usam os textos do adesivo", () => {
    expect(mensagemErro(erro("P0409", "conflito_versao: mural_adesivo"))).toMatch(/Outra pessoa salvou/);
    expect(mensagemErro(erro("P0002", "nao_encontrado: mural_adesivo"))).toBe(TEXTOS_NAO_ENCONTRADO.mural_adesivo);
    expect(mensagemErro(erro("42501", "mural_sem_permissao_autor"))).toBe("Só quem criou (ou quem administra a loja) pode fazer isso.");
  });

  // anti-drift: o servidor só levanta estes erros de tela; um RAISE novo sem texto aqui deixa o teste vermelho (só roda com o arquivo da migration presente)
  it.skipIf(!existsSync(ARQUIVO))("todo erro de tela que a migration do tamanho levanta tem texto em PT-BR", () => {
    const sql = readFileSync(ARQUIVO, "utf8");
    const levantados = [...sql.matchAll(/RAISE EXCEPTION '([^'%]+)'(?:,[^;]*?)?\s*USING ERRCODE = '([0-9A-Z]{5})'/g)]
      .map((m) => ({ msg: m[1], code: m[2] }))
      .filter((r) => !/^mural_tamanho_(dep|pos)\b/.test(r.msg) && r.msg !== "Nao autenticado");   // as guardas de quem aplica a migration não são erro de tela
    expect(levantados.length).toBeGreaterThanOrEqual(4);
    for (const r of levantados) {
      const t = mensagemErro(erro(r.code, r.msg), "SEM_TEXTO");
      expect(t, `${r.code} ${r.msg}`).not.toBe("SEM_TEXTO");
      expect(t, `${r.code} ${r.msg}`).not.toMatch(/mural_|conflito_versao|nao_encontrado/);
    }
  });
});
