// Equipe dinamica (Task 4) - Relatorio (eixo 'modelista') e Export (data_piloto) leem o 1o por tipo da filha modelo_colaboradores.
// Migration 20261203130000_relatorio_export_colaboradores.sql. SO na copia local (Docker 54422), txn revertida (withTx).
// "1o do tipo" = ORDER BY ordem, created_at, id com colaborador_id NOT NULL (data_piloto: 1a COM data, sem exigir pessoa).
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, withTx, comoUsuario, um, ehBancoLocal, TENANT_TESTE } from "./db";

const LOCAL = ehBancoLocal();
const T = TENANT_TESTE;
const TAG = "ZZ-EQL-T4";
const SEM = "— (sem modelista)";

const id = async (c: Client, sql: string, p: unknown[] = []) => (await um<{ id: string }>(c, sql, p)).id;
const colab = (c: Client, nome: string, tipo: string) =>
  id(c, "insert into colaboradores(tenant_id,nome,tipo) values ($1,$2,$3) returning id", [T, nome, tipo]);
const modelo = (c: Client, nome: string) =>
  id(c, "insert into modelos(tenant_id,nome,colecao,origem,versao) values ($1,$2,$3,'interno',1) returning id", [T, nome, TAG]);
const linhaEq = (c: Client, m: string, cid: string | null, tipo: string, data: string | null, ordem: number) =>
  c.query("insert into modelo_colaboradores(tenant_id,modelo_id,colaborador_id,tipo,data,ordem) values ($1,$2,$3,$4,$5,$6)", [T, m, cid, tipo, data, ordem]);

describe.skipIf(!hasDb || !LOCAL)("equipe dinamica: relatorio + export leem o 1o por tipo da filha", () => {
  it("relatorio: eixo modelista = 1o modelista (menor ordem, com pessoa); rascunho sem pessoa ignorado; sem linha = '(sem modelista)'", async () => {
    await withTx(async (c) => {
      const ana = await colab(c, "ZZ Modelista Ana", "modelista");
      const bia = await colab(c, "ZZ Modelista Bia", "modelista");
      const m1 = await modelo(c, "ZZ M1 dois modelistas");
      await linhaEq(c, m1, null, "modelista", null, 0); // rascunho sem pessoa (menor ordem) - ignorado
      await linhaEq(c, m1, bia, "modelista", null, 5); // maior ordem inserida ANTES
      await linhaEq(c, m1, ana, "modelista", null, 2); // menor ordem com pessoa => vence
      const m2 = await modelo(c, "ZZ M2 so piloteiro");
      await linhaEq(c, m2, ana, "piloteiro", null, 1); // tipo errado: nao conta como modelista
      await modelo(c, "ZZ M3 sem equipe");

      await comoUsuario(c);
      const cfg = {
        v: 1,
        eixos: ["modelista"],
        medidas: ["n_produtos"],
        filtros: { colecoes: [TAG], incluir_reprovados: false },
        periodo: { base: "mes_ano_card" },
        grafico: { tipo: "barras" },
        opcoes: { subtotais: false },
      };
      const r = (await um(c, "select public.relatorio_executar($1::jsonb) j", [JSON.stringify(cfg)])).j;
      const folhas = r.linhas.filter((l: any) => l.nivel === 0);
      const por = (rot: string) => folhas.find((l: any) => l.rotulos?.[0] === rot || l.rotulo === rot);
      const nomes = folhas.map((l: any) => l.rotulos?.[0] ?? l.rotulo).sort();
      expect(nomes).toEqual(["ZZ Modelista Ana", SEM].sort());
      expect(por("ZZ Modelista Ana").m.n_produtos).toBe(1); // M1 (Ana, ordem 2) - nao Bia (ordem 5)
      expect(por(SEM).m.n_produtos).toBe(2); // M2 (so piloteiro) + M3
    });
  });

  it("export: data_piloto = data da 1a linha piloteiro COM data (por ordem); sem data nenhuma = null; nao le modelos.data_piloto1", async () => {
    await withTx(async (c) => {
      const p1 = await colab(c, "ZZ Piloteiro 1", "piloteiro");
      const p2 = await colab(c, "ZZ Piloteiro 2", "piloteiro");
      const a = await modelo(c, "ZZ A datas");
      await linhaEq(c, a, p1, "piloteiro", null, 1); // ordem menor, mas SEM data => pula
      await linhaEq(c, a, p2, "piloteiro", "2026-06-20", 3); // maior ordem: perde para a de ordem 2
      await linhaEq(c, a, p1, "piloteiro", "2026-06-10", 2); // menor ordem COM data => vence
      const b = await modelo(c, "ZZ B sem data");
      await linhaEq(c, b, p1, "piloteiro", null, 1);
      // legado em modelos NAO pode vazar: data_piloto1 preenchida, filha sem data => null
      await c.query("update modelos set data_piloto1 = '2026-01-01' where id = $1", [b]);
      const d = await modelo(c, "ZZ D so modelista com data errada");
      await linhaEq(c, d, p1, "modelista", "2026-02-02", 0); // tipo != piloteiro: ignorado

      await comoUsuario(c);
      const r = await um<{ j: any }>(
        c,
        "select exportar_produtos(null, null, $1::text[], $2::text[], null) as j",
        [["nome", "data_piloto"], ["1"]],
      );
      const linhas: any[] = r.j.niveis["1"];
      const f = (n: string) => linhas.find((l) => l.nome === `ZZ ${n}`);
      expect(f("A datas").data_piloto).toBe("10/06/2026");
      expect(f("B sem data").data_piloto).toBeNull();
      expect(f("D so modelista com data errada").data_piloto).toBeNull();
    });
  });
});
