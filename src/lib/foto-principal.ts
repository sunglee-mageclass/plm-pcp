/**
 * FONTE ÚNICA da foto que representa um produto/modelo nas TELAS e IMPRESSÕES internas (hierarquia do DONO, 16/dez): foto do modelo > croqui > desenho técnico > referência.
 * Tela/componente novo NÃO monta essa ordem à mão: passa as 4 colunas (`FontesFoto`) ou o caminho já escolhido (`string`) aos componentes compartilhados
 * (`ModeloResumoFoto`, `ModeloThumb`, `EtapaPlCard`…), que resolvem tudo por aqui + `useFotoUrl` (PDF = imagem-irmã). O anti-drift `foto-hierarquia-antidrift.test.ts`
 * falha se alguém escolher foto à mão.
 *
 * ⚠️ Integração/API/Gerar JSON/Exportar (coluna Foto) ficam SÓ com a foto do MODELO (`fotos_modelo`) — decisão do dono, 17/dez (é a foto da loja/e-commerce); não passam por aqui.
 *
 * As 4 colunas (`modelos.fotos_modelo/croqui_url/desenho_tecnico_url/fotos_referencia`) e `plan_tecido_slots.referencia_paths` moram no bucket `modelos` (as telas assinam com
 * `useSignedUrl(path, "modelos")` — via `useFotoUrl`). Vazio, só espaços, nulo ou tipo torto pulam para a próxima posição; nas listas vale a 1ª foto NÃO vazia.
 */
export type FontesFoto = {
  fotos_modelo?: string[] | null;
  croqui_url?: string | null;
  desenho_tecnico_url?: string | null;
  fotos_referencia?: string[] | null;
};

/** O que um componente de foto aceita: objeto = aplica a hierarquia; string = caminho já escolhido (ex.: PA/PI via `fontesDeProduto`); nulo = sem foto. */
export type FonteFoto = FontesFoto | string | null | undefined;

const caminho = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const primeiraDaLista = (v: unknown): string | null => (Array.isArray(v) ? v.map(caminho).find((p) => p !== null) ?? null : null);

export function fotoPrincipal(m: FontesFoto): string | null {
  return primeiraDaLista(m.fotos_modelo) ?? caminho(m.croqui_url) ?? caminho(m.desenho_tecnico_url) ?? primeiraDaLista(m.fotos_referencia);
}

/** `FonteFoto` → o caminho a assinar: string = o próprio caminho (aparado); objeto = `fotoPrincipal`; nulo/tipo torto = null. */
export const fonteParaCaminho = (f: FonteFoto): string | null => (typeof f === "string" ? caminho(f) : f && typeof f === "object" ? fotoPrincipal(f) : null);

/**
 * `foto_url` do PA/PI no bucket ANTIGO (`<loja>/produto-acabado/…` ou `<loja>/produto-importado/…`, `oc-tecido`, set/2026): o card subiu assim até 15/set (commits c28362fd/d7fca871 →
 * d826b54e) e depois passou a subir em `modelos`; nenhuma migration moveu os objetos — assinar esse caminho em `modelos` falha. Conta como AUSENTE (cai na hierarquia do espelho =
 * o que o card já mostrava) — F4 (PA) e F10 (PI), 17/dez; mover os objetos = backlog. A regra olha o SEGMENTO da pasta, nunca o nome do arquivo.
 */
const ehFotoLegadaDoProduto = (p: string): boolean => /(^|\/)produto-(acabado|importado)\//i.test(p);

/**
 * O espelho de foto de um produto comprado (PA/PI): as 4 colunas do embed `modelo:modelo_id(…)` — nada além delas (preço, kanban… não vão junto). `null` = produto SEM card.
 * Só leitura: nunca entra em `chaveDirty` nem no payload de salvar.
 */
export const espelhoFotoDoModelo = (m: FontesFoto | null | undefined): FontesFoto | null =>
  m
    ? {
        fotos_modelo: m.fotos_modelo ?? null,
        croqui_url: m.croqui_url ?? null,
        desenho_tecnico_url: m.desenho_tecnico_url ?? null,
        fotos_referencia: m.fotos_referencia ?? null,
      }
    : null;

/**
 * A foto do PRODUTO comprado (PA/PI) — card, picker e OC mostram a MESMA: a `foto_url` do próprio produto vence; sem ela (vazia ou legada), a hierarquia do card espelho
 * (`modelos.*`). `fotoUrl` é `unknown` porque vem de colunas/embeds sem tipo estrito. Sem espelho e sem foto própria = null (placeholder).
 */
export const fontesDeProduto = (fotoUrl: unknown, espelho: FontesFoto | null | undefined): string | null => {
  const propria = caminho(fotoUrl);
  return (propria && !ehFotoLegadaDoProduto(propria) ? propria : null) ?? (espelho ? fotoPrincipal(espelho) : null);
};

/**
 * A foto da VAGA do Plan. Tecido: COM card, a hierarquia do card (a referência da VAGA não entra); SEM card, a referência da vaga (`plan_tecido_slots.referencia_paths`).
 */
export const fontesDaVaga = (slot: { referencia_paths?: string[] | null }, modelo: FontesFoto | null | undefined): string | null =>
  modelo ? fotoPrincipal(modelo) : fotoPrincipal({ fotos_referencia: slot.referencia_paths });

/**
 * [DEPRECADO — sai com a última tela que ainda passa `fontes={[…]}` (T5)] converte a lista legada dos componentes compartilhados (`fontes: (string|null|undefined)[]`,
 * "a 1ª não vazia") no `FonteFoto` novo. Tela NOVA nunca usa isto: passa `fonte`.
 */
export const fonteDeFontesLegado = (fontes: ReadonlyArray<string | null | undefined> | null | undefined): FonteFoto =>
  fontes?.find((f) => typeof f === "string" && f.trim() !== "") ?? null;
