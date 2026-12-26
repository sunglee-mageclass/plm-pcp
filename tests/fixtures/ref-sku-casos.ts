/** Ajudantes dos casos `ref_sku` de `tests/fixtures/obrigatorios-casos.json` (999600), compartilhados pelo teste do banco e pelo do espelho TS. */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export interface CasoRefSku { nome: string; quadro: string[]; revenda: string[]; refExibirStatus: string | null; permitidos: string[]; obrigColunas: unknown; comprado: boolean; efetivas: Record<string, string> }

export const casosRefSku = (): CasoRefSku[] =>
  JSON.parse(readFileSync(fileURLToPath(new URL("./obrigatorios-casos.json", import.meta.url)), "utf8")).ref_sku;

/** O fluxo do card como o banco o monta (`_kanban_fluxo`): o quadro inteiro, ou — no comprado — o quadro ∩ `revenda_kanban_colunas` (vazio = todas). */
export const fluxoDoCaso = (c: Pick<CasoRefSku, "quadro" | "revenda" | "comprado">): string[] => (c.comprado && c.revenda.length > 0 ? c.quadro.filter((k) => c.revenda.includes(k)) : c.quadro);

/** A linha de `tenant_config` que o caso descreve (o que `useObrigConfig` lê). */
export const linhaDoCaso = (c: CasoRefSku) => ({
  obrig_colunas: c.obrigColunas,
  status_kanban: c.quadro.map((k) => ({ key: k, label: k.toUpperCase() })),
  ref_exibir_status: c.refExibirStatus,
});
