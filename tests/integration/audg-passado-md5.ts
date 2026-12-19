/**
 * md5 (pg_get_functiondef) DEPOIS das 3 funções da 20261231670000_auditoria_passado (Task 5). Escrito À MÃO junto com a migration (não é gerado) e CONFERIDO contra o cabeçalho ACCEPTED-MD5
 * do arquivo e contra o texto vivo pelo teste "registro" de `audg-passado.test.ts`. As 3 funções são NOVAS (ANTES ausente) e NÃO citam o md5 de `fn_audit`/auxiliares: a revisão da base (610000/620000)
 * pode mudá-los sem mexer aqui.
 */
import type { AudgBloco } from "./audg-helpers";

export const MD5_670: Record<string, string> = {
  "public._audit_passado_rodar(integer)": "9b2b38c4a44b79547d29f15d4b97ca03",
  "public._audit_passado_desfazer(integer)": "525b6696d6d6b7012438e811eca97cce",
  "public._audit_passado_resumo()": "6f180bb95797dc4af48484acd035529e",
};

export const REG_670: AudgBloco = {
  sentinela: "public._audit_passado_rodar(integer)",
  MD5: Object.fromEntries(Object.entries(MD5_670).map(([sig, depois]) => [sig, { antes: null, depois }])),
  dropGuc: "app.confirmo_apagar_auditoria_passado",
};
