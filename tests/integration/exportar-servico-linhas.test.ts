// Exportar dados > Produto: colunas de servico (Task 1 = base). Roda SO na copia local (DDL/migration nunca em producao).
// As 4 chaves novas entram no catalogo ainda INERTES (null); a Task 2 preenche a expansao.
import { describe, it, expect } from "vitest";
import { withTx, comoUsuario, um, USER_TESTE, ehBancoLocal } from "./db";

describe.skipIf(!ehBancoLocal())("exportar_produtos — colunas de serviço (base)", () => {
  it("aceita as 4 chaves de serviço no catálogo", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const campos = ["nome", "servico_nome", "servico_fornecedor", "servico_valor", "servico_status"];
      const r = await um<{ j: any }>(c,
        "select exportar_produtos(null, null, $1::text[], $2::text[], 3) as j", [campos, ["1"]]);
      expect(r.j.colunas).toEqual(expect.arrayContaining(campos));
    });
  });
});
