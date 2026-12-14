// Anti-drift do RUIDO do Histórico (T4 do lote 61, 20261231120000): a RPC `historico_modelo` omite o "Editou Modelo" GEMEO de um movimento de etapa quando
// não sobra nenhuma chave fora do ruído técnico — e esse ruído tem de ser o MESMO que a tela esconde (`ehCampoOculto`, src/lib/audit-legivel.ts):
//   SQL  v_ruido = {status_desenvolvimento, tenant_id, rev, ref_auto}  +  `k NOT LIKE '%\_at'`
//   TS   CAMPOS_OCULTOS = {tenant_id, rev, ref_auto}  +  /_at$/       (+ status_desenvolvimento, que o movimento já mostra)
// Mexeu na lista de um lado, mexe no outro (e regere a migration pelo gerador). O teste lê a migration MAIS NOVA que define `historico_modelo`: se uma
// migration futura a redefinir sem o `v_ruido`, FALHA ALTO em vez de comparar com uma antiga.
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { CAMPOS_OCULTOS, ehCampoOculto } from "@/lib/audit-legivel";

const DIR = resolve(__dirname, "../../supabase/migrations");
const RE_DEF = /CREATE OR REPLACE FUNCTION public\.historico_modelo\b/;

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

/** Converte um padrão LIKE do Postgres (escape padrão `\`) em RegExp ancorada: `%` = qualquer coisa, `_` = 1 caractere, `\x` = x literal. */
function likeParaRegex(p: string): RegExp {
  let re = "";
  for (let i = 0; i < p.length; i++) {
    const ch = p[i];
    if (ch === "\\" && i + 1 < p.length) re += p[++i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    else if (ch === "%") re += ".*";
    else if (ch === "_") re += ".";
    else re += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`, "s");
}

describe("anti-drift: ruído do Histórico (SQL v_ruido ≡ TS CAMPOS_OCULTOS + status_desenvolvimento)", () => {
  const { arquivo, sql } = migracaoMaisNova();
  const corpo = corpoSemComentarios(sql);

  it("a migration mais nova de historico_modelo é a do lote (20261231120000) e declara v_ruido", () => {
    expect(arquivo).toBe("20261231120000_historico_quem_moveu.sql");
    expect(corpo).toMatch(/v_ruido\s+constant\s+text\[\]\s*:=\s*ARRAY\[/);
  });

  it("v_ruido ≡ [...CAMPOS_OCULTOS, 'status_desenvolvimento'] (mesmo conjunto, sem repetição)", () => {
    const m = corpo.match(/v_ruido\s+constant\s+text\[\]\s*:=\s*ARRAY\[([^\]]+)\]/);
    expect(m, "v_ruido não achado").not.toBeNull();
    const itens = [...m![1].matchAll(/'([^']*)'/g)].map((x) => x[1]);
    expect(new Set(itens).size).toBe(itens.length);
    expect([...itens].sort()).toEqual([...CAMPOS_OCULTOS, "status_desenvolvimento"].sort());
  });

  it("a omissão do gêmeo usa o ruído + o LIKE com underscore ESCAPADO ('%\\_at' ≡ /_at$/ de ehCampoOculto)", () => {
    // a cláusula inteira, como o brief a define (NOT EXISTS sobre as chaves do próprio dado do evento)
    expect(corpo).toMatch(/NOT EXISTS \(SELECT 1 FROM jsonb_object_keys\(a\.dados\) k WHERE NOT \(k = ANY \(v_ruido\)\) AND k NOT LIKE '%\\_at'\)/);
    expect(corpo.split("NOT LIKE").length - 1).toBe(1); // a única regra de sufixo
  });

  it("espelho comportamental: 'é ruído' no SQL (v_ruido OU LIKE) = ehCampoOculto OU status_desenvolvimento, para chaves de verdade e de borda", () => {
    const m = corpo.match(/v_ruido\s+constant\s+text\[\]\s*:=\s*ARRAY\[([^\]]+)\]/)!;
    const ruido = [...m[1].matchAll(/'([^']*)'/g)].map((x) => x[1]);
    const like = likeParaRegex(corpo.match(/k NOT LIKE '([^']*)'/)![1]);
    const ruidoSql = (k: string) => ruido.includes(k) || like.test(k);
    const chaves = [
      "tenant_id", "rev", "ref_auto", "status_desenvolvimento", // lista
      "created_at", "updated_at", "data_entrega_at", "foo_at", "_at", // sufixo _at (inclui o nome só "_at")
      "lat", "at", "chat", "data_atual", "atual", "status_planejamento", "custo_peca_previsto", "nome", "ref", "revisao", "tenant", // NÃO são ruído
    ];
    for (const k of chaves) expect(ruidoSql(k), `chave ${k}`).toBe(ehCampoOculto(k) || k === "status_desenvolvimento");
  });
});
