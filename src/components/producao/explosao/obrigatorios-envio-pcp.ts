/**
 * CAMPOS OBRIGATÓRIOS EM 2 NÍVEIS (Deploy E, Task 9, item D) — a PRÉVIA do "Enviar para PCP" / "Reenviar para PCP" da Explosão.
 *
 * O banco é quem decide (`enviar_explosao_pcp` recusa com `obrigatorios_faltando_envio`); a tela só AVISA antes, com a MESMA conta do Sheet (`exigidosDoCard(…, "envio")` + `faltasEnvioPcp`),
 * e NUNCA bloqueia no escuro: configuração não pronta, leitura que falhou, que veio sem o card ou que passou do prazo = a janela de confirmação abre como sempre e o banco julga.
 * O Salvar da Explosão NÃO passa por aqui (R5: salvar nunca cobra os campos do card; só o botão de envio).
 *
 * Só o texto e a leitura moram aqui; a conta (`faltasEnvioPcp`) e a posição do card (`posicaoEnvioParaObrig`) são as do Sheet — não reescreva nenhuma das duas.
 * Zero React.
 */
import { supabase } from "@/integrations/supabase/client";
import { lerKanbanAutoConfig } from "@/lib/kanban-auto";
import { faltasDoErro } from "@/lib/obrigatorios/erro";
import type { ObrigConfig } from "@/lib/obrigatorios/regra";
import type { ModeloObrig } from "@/lib/obrigatorios/saida-kanban";
import { exigidosDoCard, faltasEnvioPcp, type ContextoObrig } from "@/components/planejamento/planejamento-detail/ficha/obrigatorios-ficha";

/** O que a prévia leu do banco AGORA (nada disto vem de cache: o card pode ter mudado no Sheet depois que a Explosão abriu). */
export type LeituraDoEnvio = {
  /** As condições do card (`avaliar_condicoes_kanban`) — só o mapa DELE. */
  cond: Record<string, boolean>;
  /** O card como o banco o vê no envio (origem, coluna gravada, ordem de criação, lançado) + o status do Planejamento (Reprovado no Planejamento = nada exigido). */
  modelo: ModeloObrig;
  /** `tenant_config` inteira (a config do kanban da loja sai dela); `null` = a loja ainda não tem linha (padrões do banco). */
  tenantConfig: Record<string, unknown> | null;
};

/** O que a tela sabe da config dos obrigatórios da loja (`useObrigConfig`). */
export type EstadoObrigDaLoja = { cfg: ObrigConfig; pronto: boolean; erro: boolean };

/** Tempo máximo da leitura: vencido, a janela de confirmação abre (o banco decide). Uma leitura pendurada nunca deixa o botão morto. */
export const PRAZO_LEITURA_ENVIO_MS = 6000;

/**
 * A prévia só vale a pena (e só vai ao servidor) quando a loja PODE exigir algo no envio: config lida sem erro, "Exigir também ao enviar" ligado, ao menos um campo permitido E ao menos
 * uma coluna escolhida. Fora disso o `handleEnviar` segue SÍNCRONO, sem nenhuma leitura (loja sem a regra = nenhum custo e nenhum atraso).
 */
export function precisaChecarEnvio(o: EstadoObrigDaLoja, tenantId: string | null | undefined): boolean {
  if (!tenantId || !o.pronto || o.erro || !o.cfg.exigeEnvio) return false;
  if (o.cfg.permitidos.length === 0) return false;
  return Object.keys(o.cfg.colunas.proprio ?? {}).length > 0 || Object.keys(o.cfg.colunas.comprado ?? {}).length > 0;
}

const ehObjeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Lê o que a conta precisa, na hora do clique: as condições do card, a linha do card e a config do kanban da loja (as 3 em paralelo, com prazo).
 * `null` = não decide (qualquer erro, exceção, resposta sem o card ou prazo vencido): quem chama NÃO bloqueia. Nunca lança.
 * ⚠️ `{ data: null }` ou um mapa sem o card NÃO é "tudo vazio" (o `?? {}` do Sheet transformaria isto em "bloqueie"): é "não sei".
 */
export async function lerParaPrevia(modeloId: string, tenantId: string, prazoMs = PRAZO_LEITURA_ENVIO_MS): Promise<LeituraDoEnvio | null> {
  let relogio: ReturnType<typeof setTimeout> | undefined;
  const prazo = new Promise<null>((resolve) => { relogio = setTimeout(() => resolve(null), prazoMs); });
  const leitura = (async (): Promise<LeituraDoEnvio | null> => {
    try {
      const [c, m, t] = await Promise.all([
        supabase.rpc("avaliar_condicoes_kanban" as any, { _ids: [modeloId] }),
        (supabase.from("modelos") as any)
          .select("origem, status_desenvolvimento, status_planejamento, ordem_criacao_enviada, lancado")
          .eq("id", modeloId)
          .maybeSingle(),
        (supabase.from("tenant_config") as any).select("*").eq("tenant_id", tenantId).maybeSingle(),
      ]);
      if (c?.error || m?.error || t?.error) return null;
      const mapa = c?.data as unknown;
      const cond = ehObjeto(mapa) && Object.hasOwn(mapa, modeloId) ? mapa[modeloId] : null;
      if (!ehObjeto(cond)) return null;
      const linha = m?.data as Record<string, unknown> | null | undefined;
      if (!ehObjeto(linha)) return null;
      return {
        cond: cond as Record<string, boolean>,
        modelo: {
          origem: (linha.origem as string | null | undefined) ?? null,
          status_desenvolvimento: (linha.status_desenvolvimento as string | null | undefined) ?? null,
          status_planejamento: (linha.status_planejamento as string | null | undefined) ?? null,
          ordem_criacao_enviada: linha.ordem_criacao_enviada === true,
          lancado: linha.lancado === true,
        },
        tenantConfig: ehObjeto(t?.data) ? t.data : null,
      };
    } catch {
      return null;
    }
  })();
  try {
    return await Promise.race([leitura, prazo]);
  } finally {
    if (relogio !== undefined) clearTimeout(relogio);
  }
}

/**
 * Os campos do card que o envio exige e que estão vazios AGORA (chaves do catálogo; `[]` = pode abrir a janela). `leitura = null` ou a config não pronta = `[]` (não bloqueia).
 * A posição do card é a do ENVIO (`posicaoEnvioParaObrig`, a mesma do banco), com o `status_planejamento` do card (Reprovado = nada exigido).
 */
export function faltasDoEnvioNoCard(o: EstadoObrigDaLoja, leitura: LeituraDoEnvio | null): string[] {
  if (!leitura || !o.pronto || o.erro) return [];
  const ctx: ContextoObrig = { pronto: o.pronto, erro: o.erro, cfg: o.cfg, kanbanCfg: lerKanbanAutoConfig(leitura.tenantConfig), modelo: leitura.modelo, cond: leitura.cond, condProntas: true };
  return faltasEnvioPcp(o.cfg, exigidosDoCard(ctx, "envio"), leitura.cond);
}

/**
 * A recusa do banco (`obrigatorios_faltando_envio`) → as chaves a avisar: as do PRÓPRIO card; se o banco não citou este card, as de todos os que citou (nunca esconde o motivo).
 * `null` = o erro não é essa recusa (o chamador segue o tratamento de sempre). Lista vazia (só o "+N" do banco) devolve `[]`: o aviso aparece sem campos, nunca some.
 */
export function chavesDaRecusaDoEnvio(e: unknown, modeloId: string): string[] | null {
  const f = faltasDoErro(e);
  if (!f || f.tipo !== "envio") return null;
  const dele = Object.hasOwn(f.porCard, modeloId) ? f.porCard[modeloId] : null;
  return [...new Set(dele ?? Object.values(f.porCard).flat())];
}
