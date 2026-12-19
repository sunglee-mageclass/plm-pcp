import type { QueryClient, QueryKey } from "@tanstack/react-query";

/**
 * C-050/C-051 (Debugger 2ª rodada, 17/dez): `await qc.refetchQueries(...)` seguido de `qc.getQueryData(...)` NÃO garante um dado fresco: (1) se a leitura FALHA o `refetchQueries` engole o erro e o cache segue com o dado de ANTES
 * (o retry do P0409 mesclava e reenviava com a árvore/o `plan_rev`/a lista de cards velhos); (2) o aviso do Realtime (`invalidateQueries`) cancela a busca em andamento e começa outra — na versão instalada (5.101) a promessa
 * antiga acompanha a substituta, mas isso é detalhe da biblioteca (medido na rodada; não é contrato): `esperarOciosas` não depende dele.
 */

/** Espera até NENHUMA das queries estar buscando: a busca que outro refetch cancelou deixa a SUBSTITUTA em andamento, e esta se junta a ela (`cancelRefetch: false` devolve a busca já em curso). */
export async function esperarOciosas(qc: QueryClient, keys: readonly QueryKey[], maxVoltas = 5): Promise<void> {
  for (let i = 0; i < maxVoltas; i++) {
    if (!keys.some((k) => qc.isFetching({ queryKey: k }) > 0)) return;
    await Promise.all(keys.map((k) => qc.refetchQueries({ queryKey: k, fetchStatus: "fetching" }, { cancelRefetch: false })));
  }
}

/**
 * Refaz as queries e SÓ devolve `true` quando TODAS terminaram com um dado lido DEPOIS desta chamada (o contador `dataUpdateCount` andou) e nenhuma está buscando. A hora sozinha
 * não serve: uma leitura antiga que terminou no MESMO milissegundo da chamada passaria por nova. `false` = alguma falhou ou
 * ficou com o dado de antes: quem chama NÃO deve decidir nada sobre ele (o retry do P0409 cai no "salve de novo", com o rascunho intacto).
 */
export async function refazerAteFresco(qc: QueryClient, keys: readonly QueryKey[]): Promise<boolean> {
  const desde = Date.now();
  const antes = keys.map((k) => qc.getQueryState(k)?.dataUpdateCount ?? 0);
  await Promise.all(keys.map((k) => qc.refetchQueries({ queryKey: k })));
  await esperarOciosas(qc, keys);
  return keys.every((k, i) => {
    const st = qc.getQueryState(k);
    return !!st && st.fetchStatus === "idle" && (st.dataUpdateCount > antes[i] || st.dataUpdatedAt > desde);
  });
}
