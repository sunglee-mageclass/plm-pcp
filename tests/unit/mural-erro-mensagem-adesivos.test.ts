// Mural, adesivos / fotos de referência / aparência (migration 20261231950000): todo erro ASCII que as 5 RPCs levantam tem texto em PT-BR em `src/lib/erro-mensagem.ts`.
// Anti-drift: os códigos são LIDOS do arquivo da migration (um RAISE novo sem texto aqui deixa o teste vermelho).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { TEXTOS_NAO_ENCONTRADO, mensagemErro, mensagemMural } from "@/lib/erro-mensagem";

const erro = (code: string, message: string) => ({ code, message });
const SQL = readFileSync("supabase/migrations/20261231950000_mural_adesivos_referencias.sql", "utf8");

/** `RAISE EXCEPTION '<codigo>[: detalhe]' USING ERRCODE = '<sqlstate>'` do arquivo, por SQLSTATE. */
function recusas(): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const m of SQL.matchAll(/RAISE EXCEPTION '([^'%]+)'(?:,[^;]*?)?\s*USING ERRCODE = '([0-9A-Z]{5})'/g)) {
    const codigo = /^([a-z_]+)/.exec(m[1])?.[1] ?? m[1];
    if (!out.has(m[2])) out.set(m[2], new Set());
    out.get(m[2])!.add(codigo + (m[1].includes(":") ? ":" + m[1].split(":")[1].trim().split(/\s/)[0] : ""));
  }
  return out;
}

describe("mensagemMural — adesivos, fotos de referência e aparência", () => {
  it("todo P0001 `mural_*` da migration tem texto em PT-BR (com acento ou espaço) e nunca devolve o código cru", () => {
    const p0001 = [...(recusas().get("P0001") ?? [])].map((c) => c.split(":")[0]).filter((c) => c.startsWith("mural_") && !/_(dep|pos)$/.test(c)); // `mural_adesivos_dep`/`_pos` sao as guardas da propria migration (quem aplica le), nao erro de tela
    expect(p0001.length).toBeGreaterThanOrEqual(9);
    for (const c of new Set(p0001)) {
      const t = mensagemMural("P0001", c);
      expect(t, c).not.toBeNull();
      expect(t, c).not.toContain("mural_");
      expect(t, c).toMatch(/\s/);
    }
  });

  it("o detalhe depois dos dois pontos não muda o texto (`mural_adesivo_invalido: posicao`)", () => {
    for (const c of ["mural_adesivo_invalido: posicao", "mural_adesivo_invalido: colecao", "mural_referencia_invalida: escondida", "mural_aparencia_invalida: cores", "mural_aparencia_invalida: vazia"]) {
      const t = mensagemMural("P0001", c);
      expect(t, c).not.toBeNull();
      expect(mensagemErro(erro("P0001", c)), c).toBe(t);
    }
    expect(mensagemMural("P0001", "mural_adesivo_invalido: posicao")).toBe(mensagemMural("P0001", "mural_adesivo_invalido: colecao"));
  });

  it("o 42501 `mural_sem_permissao_autor` (o adesivo é de outra pessoa) tem o texto próprio; o P0001 do mesmo nome não", () => {
    expect(SQL).toContain("RAISE EXCEPTION 'mural_sem_permissao_autor' USING ERRCODE = '42501'");
    expect(mensagemErro(erro("42501", "mural_sem_permissao_autor"))).toBe("Só quem criou (ou quem administra a loja) pode fazer isso.");
    expect(mensagemMural("P0001", "mural_sem_permissao_autor")).toBeNull();
  });

  it("o P0002 `nao_encontrado: mural_adesivo` / `mural_referencia` e o P0409 `conflito_versao: mural_*` têm texto", () => {
    expect(SQL).toContain("RAISE EXCEPTION 'nao_encontrado: mural_adesivo' USING ERRCODE = 'P0002'");
    expect(SQL).toContain("RAISE EXCEPTION 'nao_encontrado: mural_referencia' USING ERRCODE = 'P0002'");
    expect(mensagemErro(erro("P0002", "nao_encontrado: mural_adesivo"))).toBe(TEXTOS_NAO_ENCONTRADO.mural_adesivo);
    expect(mensagemErro(erro("P0002", "nao_encontrado: mural_referencia"))).toBe(TEXTOS_NAO_ENCONTRADO.mural_referencia);
    expect(TEXTOS_NAO_ENCONTRADO.mural_adesivo).toMatch(/adesivo/);
    expect(TEXTOS_NAO_ENCONTRADO.mural_referencia).toMatch(/foto/);
    for (const e of ["mural_adesivo", "mural_referencias", "mural_aparencia"]) {
      expect(SQL).toContain(`RAISE EXCEPTION 'conflito_versao: ${e}' USING ERRCODE = 'P0409'`);
      const t = mensagemErro(erro("P0409", `conflito_versao: ${e}`));
      expect(t, e).toMatch(/Outra pessoa salvou/);
    }
  });

  it("`mural_desativado` (o `_down` neutro) tem texto; código de outro código do banco não ganha texto do Mural", () => {
    expect(mensagemMural("P0001", "mural_desativado")).toMatch(/bloqueado/);
    expect(mensagemMural("23505", "mural_cor_invalida")).toBeNull();
    expect(mensagemMural("42501", "mural_cor_invalida")).toBeNull();
    expect(mensagemMural("P0001", "mural_cor_invalida_outra")).toBeNull();
  });

  it("todo texto de erro de dentro do arquivo é ASCII (o PostgREST devolve P0001/P0002 como 5xx e o acento some)", () => {
    for (const m of SQL.matchAll(/RAISE EXCEPTION '([^']+)'/g)) expect(m[1], m[1]).toMatch(/^[\x20-\x7E]+$/);
  });
});
