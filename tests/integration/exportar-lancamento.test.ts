// Exportar dados > Produto: coluna "Lancamento" (= modelos.semana como texto; vazio = null) no _exportar_produtos_core (7 args).
// Migration 20261226100000_exportar_lancamento. Roda SO na copia local (DDL/migration nunca em producao).
// O teste PRESSUPOE a migration ja aplicada na copia (psql -v ON_ERROR_STOP=1 -f ...): NAO aplica a ida dentro da txn
// (\i/COMMIT vazaria). Tudo que ele semeia (semana de modelos da Loja Teste) fica dentro da txn revertida (withTx).
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { withTx, comoUsuario, um, USER_TESTE, TENANT_TESTE, ehBancoLocal } from "./db";

const SIG_CORE = "public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)";

// As 54 chaves do catalogo ANTES da migration (_exportar_produtos_core pos-coluna-Versao, md5 9184788f...) - na ordem do v_catalogo.
const CATALOGO_ANTES = [
  "nome", "ref_sku", "preco_anterior", "preco_venda", "preco_atacado", "preco_custo",
  "peso", "ncm", "titulo", "descricao", "keywords", "metatag", "comprimento", "largura", "altura", "foto", "colecao",
  "categoria_tecido", "linha", "subcolecao", "origem", "grupo", "categoria", "subcategoria1", "subcategoria2",
  "cor_base", "cor_apelido", "tamanho",
  "versao",
  "servicos", "servicos_fornecedores", "servicos_status", "servico_status_geral", "servicos_total", "status_kanban", "lancado", "status_cq",
  "direcionamento", "data_desenho_tecnico", "data_piloto", "data_aprovacao", "data_lancamento", "custo_previsto", "custo_real", "mao_obra_total",
  "servico_nome", "servico_fornecedor", "servico_valor", "servico_status",
  "grade_qtd_planejada", "grade_qtd_real",
  "tecido", "shooting_status", "shooting_data",
];

type Linha = Record<string, any>;
type Ret = { colunas: string[]; total: number; niveis: Record<string, Linha[]> };

async function exporta(c: Client, campos: string[], niveis: string[], limite = 500): Promise<Ret> {
  const r = await um<{ j: Ret }>(
    c,
    "select exportar_produtos(null, null, $1::text[], $2::text[], $3) as j",
    [campos, niveis, limite],
  );
  return r.j;
}

describe.skipIf(!ehBancoLocal())("exportar_produtos - coluna lancamento", () => {
  it("a migration esta aplicada: o catalogo do _core tem 'lancamento' logo depois de 'lancado' e as outras 54 chaves intactas", async () => {
    await withTx(async (c) => {
      const def = (await um<{ d: string }>(c, `select pg_get_functiondef('${SIG_CORE}'::regprocedure) as d`)).d;
      const m = def.match(/v_catalogo constant text\[\] := ARRAY\[([\s\S]*?)\];/);
      expect(m, "v_catalogo nao encontrado no corpo vivo").toBeTruthy();
      const chaves = [...m![1].replace(/--[^\n]*/g, "").matchAll(/'([a-z0-9_]+)'/g)].map((x) => x[1]);
      const i = chaves.indexOf("lancado");
      expect(i).toBeGreaterThan(-1);
      expect(chaves[i + 1], "lancamento tem de vir logo depois de lancado").toBe("lancamento");
      expect(chaves.filter((k) => k === "lancamento")).toHaveLength(1);
      // sem a nova, e exatamente o catalogo de antes (mesma ordem, nada removido/duplicado)
      // (a frente Status/Lacrado/Molde, 20261230110000, acrescenta status_planejamento/lacrado/molde; Deploy C Item 2, 20261231830000, acrescenta tonalidade; Deploy C Item 4, 20261231850000, acrescenta data_lancamento_real; Deploy D Item 4, 20261231930000, acrescenta as 9 chaves de movimentações ao v_catalogo: aqui só importa o resto)
      expect(chaves.filter((k) => k !== "lancamento" && ![
        "status_planejamento", "lacrado", "molde", "tonalidade", "data_lancamento_real",
        "tempo_total_etapas_dias", "qtd_movimentacoes",
        "mov_etapa", "mov_entrou_em", "mov_saiu_em", "mov_dias", "mov_quem_moveu", "mov_tipo", "mov_em_aberto",
      ].includes(k))).toEqual(CATALOGO_ANTES);
      expect(CATALOGO_ANTES).toHaveLength(54);
      // o WHEN existe uma unica vez
      expect(def.match(/WHEN 'lancamento' THEN/g) ?? []).toHaveLength(1);
    });
  });

  it("ACL preservada: o _core nao e executavel por PUBLIC/anon/authenticated (so service_role)", async () => {
    await withTx(async (c) => {
      const r = await um<{ anon: boolean; auth: boolean; pub: boolean; svc: boolean }>(
        c,
        `select has_function_privilege('anon', '${SIG_CORE}', 'EXECUTE') as anon,
                has_function_privilege('authenticated', '${SIG_CORE}', 'EXECUTE') as auth,
                exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                         where p.oid = '${SIG_CORE}'::regprocedure and a.grantee = 0 and a.privilege_type = 'EXECUTE') as pub,
                has_function_privilege('service_role', '${SIG_CORE}', 'EXECUTE') as svc`,
      );
      expect(r).toEqual({ anon: false, auth: false, pub: false, svc: true });
    });
  });

  it("devolve o semana do modelo (texto) nos niveis 1, 2 e 3; vazio ('') e NULL viram null; as outras colunas nao mudam", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      // 1) acha produtos da Loja Teste com nome UNICO no nivel 1 e com linhas nos niveis 2 e 3
      const base = await exporta(c, ["nome"], ["1", "2", "3"]);
      const n1 = base.niveis["1"] ?? [];
      const conta = (arr: Linha[]) => {
        const m = new Map<string, number>();
        for (const l of arr) m.set(l.nome, (m.get(l.nome) ?? 0) + 1);
        return m;
      };
      const c1 = conta(n1);
      const c2 = conta(base.niveis["2"] ?? []);
      const c3 = conta(base.niveis["3"] ?? []);
      // so produtos NAO integraveis (a trava da Integracao recusaria mexer em campo marcado) e de nome unico
      const candidatos = n1.filter(
        (l) => l.nome && l._integracao_estado === "nao_integravel" && c1.get(l.nome) === 1 && (c2.get(l.nome) ?? 0) > 0 && (c3.get(l.nome) ?? 0) > 0,
      );
      expect(candidatos.length, "a Loja Teste precisa ter 3 produtos com cores e tamanhos para o teste").toBeGreaterThanOrEqual(3);
      const [a, b, d] = candidatos.slice(0, 3);

      // 2) semeia SO a semana (txn revertida): '4' / '' / NULL. Cada produto e achado pelo proprio nome (unico no nivel 1)
      await c.query("update public.modelos set semana = '4' where id = $1", [a._modelo_id]);
      await c.query("update public.modelos set semana = '' where id = $1", [b._modelo_id]);
      await c.query("update public.modelos set semana = null where id = $1", [d._modelo_id]);

      const so = (arr: Linha[] | undefined, nome: string) => (arr ?? []).filter((l) => l.nome === nome);
      const r = await exporta(c, ["nome", "lancado", "lancamento"], ["1", "2", "3"]);
      expect(r.colunas).toEqual(["nome", "lancado", "lancamento"]);
      for (const nivel of ["1", "2", "3"]) {
        const linhasA = so(r.niveis[nivel], a.nome);
        expect(linhasA.length, `nivel ${nivel}: linhas do produto A`).toBeGreaterThan(0);
        for (const l of linhasA) expect(l.lancamento, `nivel ${nivel} A`).toBe("4");
        for (const nome of [b.nome, d.nome]) {
          const ls = so(r.niveis[nivel], nome);
          expect(ls.length, `nivel ${nivel}: linhas de ${nome}`).toBeGreaterThan(0);
          for (const l of ls) {
            expect(Object.prototype.hasOwnProperty.call(l, "lancamento")).toBe(true);
            expect(l.lancamento, `nivel ${nivel} ${nome}`).toBeNull();
          }
        }
      }
      // a chave nao altera o que as OUTRAS colunas devolvem (mesmas linhas, mesmos valores)
      const sem = await exporta(c, ["nome", "lancado"], ["1", "2", "3"]);
      for (const nivel of ["1", "2", "3"]) {
        const proj = (arr: Linha[]) => arr.map(({ lancamento: _l, ...resto }) => resto);
        expect(proj(r.niveis[nivel] ?? [])).toEqual(proj(sem.niveis[nivel] ?? []));
      }
    });
  });

  it("pedir 'lancamento' junto das 54 outras chaves nao muda nenhuma delas (so acrescenta a coluna)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const outras = CATALOGO_ANTES.filter((k) => !["grade_qtd_planejada", "grade_qtd_real"].includes(k));
      const sem = await exporta(c, outras, ["1", "2", "3"], 40);
      const com = await exporta(c, [...outras, "lancamento"], ["1", "2", "3"], 40);
      expect(com.total).toBe(sem.total);
      expect(com.colunas).toEqual([...sem.colunas, "lancamento"].filter((k, i, arr) => arr.indexOf(k) === i));
      for (const nivel of ["1", "2", "3"]) {
        const a = sem.niveis[nivel] ?? [];
        const b = com.niveis[nivel] ?? [];
        expect(b.length).toBe(a.length);
        b.forEach((l, i) => {
          const { lancamento, ...resto } = l;
          expect(resto, `nivel ${nivel} linha ${i}`).toEqual(a[i]);
          expect(Object.prototype.hasOwnProperty.call(l, "lancamento")).toBe(true);
          expect(lancamento === null || typeof lancamento === "string").toBe(true);
        });
      }
    });
  });

  it("chave invalida continua recusando (exportar_campo_invalido) e 'lancamento' e aceita", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      await c.query("SAVEPOINT recusa");
      await expect(
        um(c, "select exportar_produtos(null, null, $1::text[], $2::text[], 1) as j", [["nome", "lancamento", "chave_que_nao_existe"], ["1"]]),
      ).rejects.toThrow(/exportar_campo_invalido: chave_que_nao_existe/);
      await c.query("ROLLBACK TO SAVEPOINT recusa");
      const ok = await exporta(c, ["lancamento"], ["1"], 3);
      expect(ok.colunas).toEqual(["lancamento"]);
    });
  });

  it("o _core isolado por loja: a coluna so le o modelo da propria loja (TENANT_TESTE) - nenhuma linha de outra loja", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const r = await exporta(c, ["lancamento"], ["1"], 500);
      const ids = (r.niveis["1"] ?? []).map((l) => l._modelo_id).filter(Boolean);
      expect(ids.length).toBeGreaterThan(0);
      const fora = await um<{ n: string }>(
        c,
        "select count(*)::text as n from public.modelos where id = any($1::uuid[]) and tenant_id <> $2",
        [ids, TENANT_TESTE],
      );
      expect(fora.n).toBe("0");
    });
  });
});
