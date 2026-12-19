// Anti-drift do RUIDO do Histórico (T4 do lote 61, 20261231120000): a RPC `historico_modelo` omite o "Editou Modelo" GEMEO de um movimento de etapa quando
// não sobra nenhuma chave fora de uma LISTA FIXA de ruído técnico. Essa lista tem de ser o ruído que a tela já esconde, sem inventar mais:
//   SQL  v_ruido = {status_desenvolvimento, tenant_id, rev, ref_auto, created_at, updated_at}      (SEM regra de sufixo `_at`)
//   TS   CAMPOS_OCULTOS = {tenant_id, rev, ref_auto}  + status_desenvolvimento (o movimento já o mostra) + created_at/updated_at (colunas de sistema)
// POR QUE SEM `LIKE '%\_at'` (revisão de segurança, 14/dez): `ehCampoOculto` (tela) esconde todo `*_at` SEM rótulo na EXIBIÇÃO (T12: o que tem rótulo em CAMPO_LABEL aparece), mas campo de NEGÓCIO terminado em `_at`
// (ex.: `modelos.ordem_criacao_enviada_at`, quando a Ordem de Criação foi enviada) não pode fazer um registro de auditoria SUMIR: só a lista fixa omite o evento.
// Mexeu na lista de um lado, mexe no outro (e regere a migration pelo gerador). O teste lê a migration MAIS NOVA que define `historico_modelo`: se uma
// migration futura a redefinir sem o `v_ruido`, FALHA ALTO em vez de comparar com uma antiga.
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { CAMPOS_OCULTOS, ehCampoOculto } from "@/lib/audit-legivel";

const DIR = resolve(__dirname, "../../supabase/migrations");
const RE_DEF = /CREATE OR REPLACE FUNCTION public\.historico_modelo\b/;
/** As 2 colunas de sistema que o ruído do histórico soma a CAMPOS_OCULTOS e a `status_desenvolvimento`. */
const COLUNAS_DE_SISTEMA = ["created_at", "updated_at"];
const RUIDO_ESPERADO = [...CAMPOS_OCULTOS, "status_desenvolvimento", ...COLUNAS_DE_SISTEMA];

function migracaoMaisNova(): { arquivo: string; sql: string } {
  const todas = readdirSync(DIR)
    .filter((f) => f.endsWith(".sql") && f >= "20261121100000") // a RPC nasceu na 20261121100000
    .sort()
    .map((f) => ({ arquivo: f, sql: readFileSync(resolve(DIR, f), "utf8") }))
    .filter(({ sql }) => RE_DEF.test(sql));
  expect(todas.length, "nenhuma migration define historico_modelo").toBeGreaterThan(0);
  return todas[todas.length - 1];
}

/** Só o corpo da função (do CREATE até o `$function$;`), SEM os comentários `--` (o cabeçalho e os comentários citam as regras por extenso). */
function corpoSemComentarios(sql: string): string {
  const i = sql.search(RE_DEF);
  const fim = sql.indexOf("$function$;", i);
  expect(fim).toBeGreaterThan(i);
  return sql
    .slice(i, fim)
    .split("\n")
    .map((l) => l.replace(/--.*$/, ""))
    .join("\n");
}

function ruidoDoSql(corpo: string): string[] {
  const m = corpo.match(/v_ruido\s+constant\s+text\[\]\s*:=\s*ARRAY\[([^\]]+)\]/);
  expect(m, "v_ruido não achado").not.toBeNull();
  return [...m![1].matchAll(/'([^']*)'/g)].map((x) => x[1]);
}

describe("anti-drift: ruído do Histórico (SQL v_ruido ≡ CAMPOS_OCULTOS + status_desenvolvimento + created_at + updated_at, sem regra de sufixo)", () => {
  const { arquivo, sql } = migracaoMaisNova();
  const corpo = corpoSemComentarios(sql);

  it("a migration mais nova de historico_modelo é a da leitura da Auditoria (20261231650000: só acrescenta a máscara da ficha do excluído sobre o texto da 20261231120000) e declara v_ruido", () => {
    expect(arquivo).toBe("20261231650000_auditoria_leitura.sql");
    expect(corpo).toMatch(/v_ruido\s+constant\s+text\[\]\s*:=\s*ARRAY\[/);
  });

  it("a lista v_ruido da 20261231650000 é IGUAL à da 20261231120000 (a redefinição da Auditoria não mexeu no ruído)", () => {
    const antiga = readFileSync(resolve(DIR, "20261231120000_historico_quem_moveu.sql"), "utf8");
    expect(ruidoDoSql(corpoSemComentarios(antiga))).toEqual(ruidoDoSql(corpo));
  });

  it("v_ruido ≡ [...CAMPOS_OCULTOS, 'status_desenvolvimento', 'created_at', 'updated_at'] (mesmo conjunto, sem repetição)", () => {
    const itens = ruidoDoSql(corpo);
    expect(new Set(itens).size).toBe(itens.length);
    expect([...itens].sort()).toEqual([...RUIDO_ESPERADO].sort());
  });

  it("a omissão do gêmeo é só 'nenhuma chave fora de v_ruido' — NENHUM LIKE/sufixo `_at` no corpo da função", () => {
    expect(corpo).toMatch(/NOT EXISTS \(SELECT 1 FROM jsonb_object_keys\(a\.dados\) k WHERE NOT \(k = ANY \(v_ruido\)\)\)/);
    expect(corpo).not.toMatch(/\bLIKE\b/i);
    expect(corpo).not.toMatch(/%\\?_at/);
    expect(corpo).not.toMatch(/~\*?\s*'[^']*_at/); // nem regex equivalente
  });

  it("comportamental: 'é ruído' no SQL = a lista fixa; campo de negócio terminado em _at NÃO é ruído (embora a tela o esconda na exibição)", () => {
    const ruido = ruidoDoSql(corpo);
    const ruidoSql = (k: string) => ruido.includes(k);
    // ruído de verdade (lista fixa)
    for (const k of ["tenant_id", "rev", "ref_auto", "status_desenvolvimento", "created_at", "updated_at"]) expect(ruidoSql(k), k).toBe(true);
    // NÃO são ruído: negócio com `_at`, quase-`_at`, e campos comuns
    for (const k of ["ordem_criacao_enviada_at", "foo_at", "data_entrega_at", "_at", "lat", "at", "chat", "data_atual", "status_planejamento", "custo_peca_previsto", "nome", "ref", "revisao", "tenant"])
      expect(ruidoSql(k), k).toBe(false);
    // a tela esconde `*_at` SEM rótulo na exibição (`ehCampoOculto` é MAIS amplo que o ruído que omite evento); o `*_at` de NEGÓCIO que ganhou rótulo
    // em CAMPO_LABEL (T12: `ordem_criacao_enviada_at` = "Ordem de Criação enviada em") APARECE — senão o evento que o SQL manteve sairia sem detalhe.
    expect(ehCampoOculto("foo_at")).toBe(true);
    expect(ehCampoOculto("ordem_criacao_enviada_at")).toBe(false);
    expect(ruidoSql("ordem_criacao_enviada_at")).toBe(false);
    // tudo que o SQL trata como ruído a tela também esconde, exceto status_desenvolvimento (que ela mostra no movimento)
    for (const k of ruido.filter((x) => x !== "status_desenvolvimento")) expect(ehCampoOculto(k), k).toBe(true);
  });
});
