/**
 * ExplosaoInsumosSection — bloco "Insumos / Etiquetas" da Explosão (set/2026).
 *
 * Espelha o ExplosaoAviamentosSection, mas para etiquetas (cad_etiquetas). Cada linha é uma
 * etiqueta × cor com: consumo por peça, quantidade necessária (consumo × grade total × (1 + perda), só leitura) e a
 * ÚNICA coluna editável — "A separar/enviar" (gate `editing`, mesmo lápis do painel), que grava
 * em `cad_etiquetas.quantidade_enviar` pela `id` (RPC `salvar_explosao`).
 *
 * Aparece para TODOS os modelos que têm etiqueta no CAD. Para a REVENDA é a peça-chave: a troca
 * de etiqueta é separada aqui (a etiqueta é materializada no recebimento da OC — ver
 * _receber_oc_p_acabado_core). Modelo sem etiqueta no CAD ⇒ a seção não aparece (linhas vazias).
 *
 * O "a separar/enviar" NASCE VAZIO e vazio é diferente de 0 (decisões E1–E4 do dono, 18/dez; `src/lib/explosao-conferencia.ts`): campo em
 * branco = ninguém conferiu ("—" na leitura); "0" digitado = conferido (nada deste item).
 * "Usar planejada" (T15, decisões E2/E3): o ÚNICO jeito de o campo ganhar a necessária — por linha e "em tudo" (mesmo desenho do bloco do tecido). Depois da 1ª
 * tentativa de envio (`destacarVazias`) a linha ainda vazia fica âmbar com `aria-invalid`.
 */
import { AlertTriangle, Tag } from "lucide-react";
import { VarianteSwatch } from "@/components/shared/VarianteSwatch";
import { NumberInput } from "@/components/shared/NumberInput";
import { conferidoDeTexto, planejadaParaUsar, type Conferido } from "@/lib/explosao-conferencia";
import { BotaoUsarPlanejadaLinha, BotaoUsarPlanejadaTudo, CAMPO_VAZIO_DESTACADO } from "@/components/producao/explosao/BotoesUsarPlanejada";
import { cn } from "@/lib/utils";
import { focarProximoInput } from "@/lib/explosao-teclado";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { fmtNum, fmtNumEdit } from "@/lib/format";
import { rotuloTamanho } from "@/lib/insumo-tamanho";

export type InsumoLinha = {
  /** id da linha em cad_etiquetas (chave de gravação). */
  id: string;
  etiqueta_nome: string;
  /** Nome da cor (só p/ o swatch — o banco não guarda hex). */
  cor?: string | null;
  cor_label?: string | null;
  /** consumo por peça (cad_etiquetas.consumo). */
  consumo: number;
  /**
   * consumo × grade total do modelo (ou × peças do tamanho vinculado, urg R1) × fator da perda do par (BOM). `null` = os vínculos OU a
   * leitura da perda ainda não carregaram (a tela mostra "—": nunca decide "sem vínculo" nem mostra o número sem perda como se fosse o certo).
   * Só leitura: não preenche nem muda o "a enviar".
   */
  quantidade: number | null;
  /** Tamanho EFETIVO a que o insumo está vinculado (ex. "40|M"); null = sem vínculo. */
  tamanhoVinculado: string | null;
  /** Vinculado a um tamanho que não está na grade do modelo (quantidade 0 + aviso âmbar — P-281 A). */
  foraDaGrade: boolean;
  /** Qtd a enviar/separar (cad_etiquetas.quantidade_enviar). Editável na Explosão. `null` = VAZIO (ninguém conferiu; "—" na leitura); número, inclusive 0 = conferido. */
  aEnviar: number | null;
  /**
   * "Por tamanho" PREENCHIDO (`cad_etiquetas.enviar_por_tamanho` não vazio): o servidor (`_explosao_exige_conferencia`) não conta esta linha como vazia mesmo com o
   * total em branco; a tela espelha (não cobra nem destaca). Hoje nenhum gravador cria essa combinação — é só o espelho da regra do servidor.
   */
  porTamanho?: boolean;
};

type Props = {
  linhas: InsumoLinha[];
  /** Grade total do modelo (Σ das grades planejadas) — exibida no cabeçalho como base do cálculo. */
  gradeTotalGeral: number;
  /** Modo de edição do painel (lápis). Fora dele, "A separar/enviar" fica read-only. */
  editing: boolean;
  /** Grava a nova "a enviar" de uma linha de etiqueta (`null` = campo apagado: volta a "ninguém conferiu"; 0 = conferido). */
  onEnviarChange: (id: string, valor: Conferido) => void;
  /** "Usar planejada" de UMA linha: recebe o id da linha de `cad_etiquetas`. Só em edição. */
  onUsarPlanejadaLinha: (id: string) => void;
  /** "Usar planejada em tudo": todas as linhas do bloco (sobrescreve, como o tecido). Só em edição. */
  onUsarPlanejadaTudo: () => void;
  /** Depois da 1ª tentativa de envio: a linha ainda vazia fica âmbar com `aria-invalid`. */
  destacarVazias?: boolean;
  /** Produto JÁ enviado (Deploy B, RF-4): fora da edição, a linha conferível ainda vazia diz "falta conferir" em vez de só "—". */
  marcarFalta?: boolean;
};

export function ExplosaoInsumosSection({ linhas, gradeTotalGeral, editing, onEnviarChange, onUsarPlanejadaLinha, onUsarPlanejadaTudo, destacarVazias = false, marcarFalta = false }: Props) {
  // Sem etiqueta no CAD: não renderiza nada (não polui a tela dos modelos que não usam insumo).
  if (linhas.length === 0) return null;

  const totalEnviar = linhas.reduce((s, l) => s + (l.aEnviar ?? 0), 0);
  const tudoVazio = linhas.every((l) => l.aEnviar == null);
  // "por tamanho" preenchido: o servidor não cobra o total e a baixa vale o mapa, então "Usar planejada" não age nessa linha (botão desabilitado, como o do aviamento sem linha no CAD)
  const haOQueUsar = linhas.some((l) => !l.porTamanho && planejadaParaUsar(l.quantidade) !== null);
  // a linha que a tela cobra depois da 1ª tentativa de envio: vazia E conferível (o "por tamanho" preenchido o servidor deixa passar)
  const cobrar = (l: InsumoLinha) => destacarVazias && l.aEnviar == null && !l.porTamanho;

  return (
    <div className="border rounded-[11px] overflow-hidden">
      <div className="flex items-center gap-2.5 flex-wrap px-3.5 py-2.5 border-b bg-muted/30">
        <Tag className="h-4 w-4 text-muted-foreground shrink-0" />
        <b className="font-display text-sm">Insumos / Etiquetas</b>
        <span className="text-[11px] text-muted-foreground">
          necessária = consumo por peça × grade total (ou × peças do tamanho vinculado) × (1 + perda); só "a enviar" é editável
        </span>
        <span className="text-[11px] text-muted-foreground">
          Grade total <b className="text-foreground num">{fmtNum(gradeTotalGeral)}</b>
        </span>
        <span className="ml-auto text-[11px] text-muted-foreground">
          A enviar <b className="text-foreground num">{tudoVazio ? "—" : fmtNum(totalEnviar)}</b>
        </span>
        {editing && <BotaoUsarPlanejadaTudo onClick={onUsarPlanejadaTudo} disabled={!haOQueUsar} />}
      </div>

      <div className="overflow-x-auto p-3.5">
        <table className="w-full text-xs border card-table">
          <thead className="bg-muted/50">
            <tr>
              <th className="px-2 py-1 text-left">Etiqueta / Insumo</th>
              <th className="px-2 py-1 text-right">Consumo/peça</th>
              <th className="px-2 py-1 text-right">Qtd necessária</th>
              <th className="px-2 py-1 text-right bg-primary/10 text-primary rounded-t">A separar/enviar</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map((l) => (
              <tr key={l.id} className="border-t">
                <td className="px-2 py-1">
                  {/* Um único bloco na célula: no mobile (card-table) a 1ª td é flex SEM wrap — sem este wrapper o aviso
                      âmbar virava uma coluna estreita ao lado do nome. O aviso fica ABAIXO do nome/chip. */}
                  <div className="min-w-0 text-left">
                    <div className="flex flex-wrap items-center gap-x-1">
                      {l.cor ? <VarianteSwatch nome={l.cor} className="mr-1" /> : null}
                      <span>{l.etiqueta_nome}</span>
                      {l.cor_label ? <span className="text-muted-foreground"> · {l.cor_label}</span> : null}
                      {l.tamanhoVinculado ? (
                        <StatusBadge tone="neutral" className="ml-1 align-middle">
                          Só tam. {rotuloTamanho(l.tamanhoVinculado)}
                        </StatusBadge>
                      ) : null}
                    </div>
                    {l.tamanhoVinculado && l.foraDaGrade ? (
                      <div role="status" className="mt-1 flex items-start gap-1.5 text-[11px] font-normal text-warning">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-px" />
                        <span>O tamanho {rotuloTamanho(l.tamanhoVinculado)} não está na grade deste modelo — quantidade 0.</span>
                      </div>
                    ) : null}
                  </div>
                </td>
                <td className="px-2 py-1 num text-muted-foreground" data-label="Consumo/peça">
                  {fmtNumEdit(l.consumo) || "0"}
                </td>
                <td className="px-2 py-1 num text-muted-foreground" data-label="Qtd necessária">
                  {l.quantidade == null ? "—" : fmtNum(l.quantidade)}
                </td>
                <td className="px-2 py-1 bg-primary/5" data-label="A separar/enviar">
                  {editing ? (
                    <div className="flex flex-wrap items-center justify-end gap-1">
                      <BotaoUsarPlanejadaLinha
                        disabled={l.porTamanho || planejadaParaUsar(l.quantidade) === null}
                        motivo={l.porTamanho ? 'Esta linha vale pelo "por tamanho" da ficha.' : "A quantidade necessária ainda não foi calculada."}
                        onClick={() => onUsarPlanejadaLinha(l.id)}
                      />
                      <NumberInput
                        keepEmpty
                        placeholder="—"
                        className={cn("w-24 max-md:w-28 bg-card text-right font-semibold num", cobrar(l) && CAMPO_VAZIO_DESTACADO)}
                        aria-invalid={cobrar(l) ? true : undefined}
                        data-colab-path={`expl-eti-env:${l.id}`}
                        onKeyDown={(e) => {
                          if ((e.key !== "Enter" && e.key !== "Tab") || e.ctrlKey || e.metaKey || e.altKey) return;
                          const tabela = e.currentTarget.closest("table");
                          if (!tabela) return;
                          const foco = focarProximoInput(e.currentTarget, tabela, e.key as "Enter" | "Tab", e.shiftKey);
                          if (foco || e.key === "Enter") e.preventDefault(); // Enter nunca "submete"; Tab só intercepta se achou alvo
                        }}
                        value={l.aEnviar ?? ""}
                        onChange={(e) => onEnviarChange(l.id, conferidoDeTexto(e.target.value))}
                      />
                    </div>
                  ) : (
                    l.aEnviar == null && marcarFalta && !l.porTamanho ? (
                      <span className="block text-right text-[var(--tone-warning-fg)] text-xs font-medium">— falta conferir</span>
                    ) : (
                      <span className="block text-right num font-semibold">{l.aEnviar == null ? "—" : fmtNum(l.aEnviar)}</span>
                    )
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
