// Exportar dados > Produto: campos de FLUXO (Task 1 = base: catalogo + mascara do preco_custo).
// Roda SO na copia local (DDL/migration nunca em producao). As chaves novas entram no catalogo ainda INERTES (null);
// as Tasks 2-5 preenchem cada WHEN.
import { describe, it, expect } from "vitest";
import { withTx, comoUsuario, semJwt, um, USER_TESTE, TENANT_TESTE, ehBancoLocal } from "./db";

const CHAVES_NOVAS = [
  "servicos",
  "servicos_fornecedores",
  "servicos_status",
  "servico_status_geral",
  "servicos_total",
  "status_kanban",
  "lancado",
  "status_cq",
  "direcionamento",
  "data_desenho_tecnico",
  "data_piloto",
  "data_aprovacao",
  "data_lancamento",
  "custo_previsto",
  "custo_real",
  "mao_obra_total",
];

describe.skipIf(!ehBancoLocal())("exportar_produtos - campos de fluxo", () => {
  it("aceita as 16 chaves novas no catalogo (sem exportar_campo_invalido)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const campos = ["nome", ...CHAVES_NOVAS];
      const r = await um<{ j: any }>(
        c,
        "select exportar_produtos(null, null, $1::text[], $2::text[], 5) as j",
        [campos, ["1"]],
      );
      const resp = r.j;
      expect(Array.isArray(resp.colunas)).toBe(true);
      expect(resp.colunas).toEqual(campos);
      const linhas: any[] = resp.niveis?.["1"] ?? [];
      // toda linha traz TODAS as chaves pedidas (as novas ainda null nesta task: WHENs inertes)
      for (const l of linhas) {
        for (const k of campos) expect(Object.prototype.hasOwnProperty.call(l, k)).toBe(true);
      }
    });
  });

  it("rejeita chave fora do catalogo (guarda anti-drift continua valendo)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      await expect(
        um(c, "select exportar_produtos(null, null, $1::text[], $2::text[], 1) as j", [["nome", "chave_que_nao_existe"], ["1"]]),
      ).rejects.toThrow(/exportar_campo_invalido: chave_que_nao_existe/);
    });
  });

  it("preco_custo: coerente com o perfil do USER_TESTE (super admin: ve custos => numero ou null)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const ve = await um<{ ok: boolean }>(c, "select public._pode_ver_custos() as ok");
      const r = await um<{ j: any }>(
        c,
        "select exportar_produtos(null, null, $1::text[], $2::text[], 3) as j",
        [["nome", "preco_custo"], ["1"]],
      );
      const linhas: any[] = r.j.niveis?.["1"] ?? [];
      expect(linhas.length).toBeGreaterThan(0);
      for (const l of linhas) expect(Object.prototype.hasOwnProperty.call(l, "preco_custo")).toBe(true);
      if (ve.ok) {
        // perfil que ve custos: o valor sai como numero JSON ou null (sem custo calculavel)
        expect(linhas.every((l) => l.preco_custo === null || typeof l.preco_custo === "number")).toBe(true);
      } else {
        expect(linhas.every((l) => l.preco_custo === null)).toBe(true);
      }
    });
  });

  it("preco_custo MASCARADO (null em toda linha) quando _pode_ver_custos() e false (sem JWT)", async () => {
    await withTx(async (c) => {
      // com permissao: referencia (para provar que ha custo calculavel que a mascara esconde)
      await comoUsuario(c, USER_TESTE);
      const ref = await um<{ j: any }>(
        c,
        "select public._exportar_produtos_core($1::uuid, null, null, $2::text[], $3::text[], null) as j",
        [TENANT_TESTE, ["nome", "preco_custo"], ["1"]],
      );
      const linhasRef: any[] = ref.j.niveis["1"];
      expect(linhasRef.length).toBeGreaterThan(0);
      // ha custo calculavel para quem pode ver (senao o teste da mascara nao provaria nada)
      expect(linhasRef.some((l) => typeof l.preco_custo === "number")).toBe(true);

      await semJwt(c, async () => {
        const ve = await um<{ ok: boolean }>(c, "select public._pode_ver_custos() as ok");
        expect(ve.ok).toBe(false); // sem JWT nao ha usuario => sem permissao de custos
        const r = await um<{ j: any }>(
          c,
          "select public._exportar_produtos_core($1::uuid, null, null, $2::text[], $3::text[], null) as j",
          [TENANT_TESTE, ["nome", "preco_custo"], ["1"]],
        );
        const linhas: any[] = r.j.niveis["1"];
        expect(linhas.length).toBe(linhasRef.length);
        for (const l of linhas) {
          expect(Object.prototype.hasOwnProperty.call(l, "preco_custo")).toBe(true);
          expect(l.preco_custo).toBeNull();
        }
      });
    });
  });
});
