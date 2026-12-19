/**
 * ExplosaoAviamentosSection — bloco "Aviamentos necessários" da Explosão.
 *
 * Espelha a estrutura do ExplosaoMetragemSection (tecido), mas para aviamentos: agrega por
 * AVIAMENTO × VARIANTE (`variante_aviamento_id`) e mostra a quantidade total necessária =
 * Σ (consumo por peça × (1 + perda)) × grade total do modelo (a perda é a `loss_percent` do BOM; sem perda
 * é a conta que o `_enviar_modelo_para_cad_core` usa ao copiar o BOM p/ o CAD, `consumo * grade_total`).
 * A necessária é só leitura: não preenche nem muda o "a separar/enviar" (que é o que dá baixa).
 * O "a separar/enviar" NASCE VAZIO e vazio é diferente de 0 (decisões E1–E4 do dono, 18/dez; `src/lib/explosao-conferencia.ts`):
 * campo em branco = ninguém conferiu ("—" na leitura); "0" digitado = conferido (nada deste item). Grupo sem linha no CAD não tem
 * onde gravar: campo desabilitado com a explicação.
 * "Usar planejada" (T15, decisões E2/E3): o ÚNICO jeito de o campo ganhar a necessária — por linha e "em tudo" (mesmo desenho do bloco do tecido). Depois da 1ª
 * tentativa de envio (`destacarVazias`) a linha ainda vazia fica âmbar com `aria-invalid`.
 *
 * Fonte = `modelo_aviamentos` (BOM), pois é onde a variante do aviamento é preenchida.
 * A ÚNICA coluna editável é "A separar/enviar" (gate `editing`, mesmo lápis do painel) —
 * espelha o `metragem_enviada` do tecido; grava em `cad_aviamentos.quantidade_separar` por
 * aviamento×variante (RPC `salvar_explosao`). Aviamento legado SEM variante
 * aparece como linha "Sem variante" — nunca some; editá-la grava na(s) entrada(s) sem variante.
 */
import { Package } from "lucide-react";
import { VarianteSwatch } from "@/components/shared/VarianteSwatch";
import { NumberInput } from "@/components/shared/NumberInput";
import { InfoHover } from "@/components/shared/InfoHover";
import { conferidoDeTexto, planejadaParaUsar, type Conferido } from "@/lib/explosao-conferencia";
import { BotaoUsarPlanejadaLinha, BotaoUsarPlanejadaTudo, CAMPO_VAZIO_DESTACADO } from "@/components/producao/explosao/BotoesUsarPlanejada";
import { focarProximoInput } from "@/lib/explosao-teclado";
import { fmtNum, fmtNumEdit } from "@/lib/format";
import { cn } from "@/lib/utils";
import { chaveVarianteAviamento, type AviGrupo } from "@/lib/explosao-aviamentos";

type Props = {
  grupos: AviGrupo[];
  /** Grade total do modelo (Σ das grades planejadas) — exibida no cabeçalho como base do cálculo. */
  gradeTotalGeral: number;
  /** Modo de edição do painel (lápis). Fora dele, "A separar/enviar" fica read-only. */
  editing: boolean;
  /** Grava a nova "a separar" de um aviamento×variante (`null` = campo apagado: volta a "ninguém conferiu"; 0 = conferido). */
  onSepararChange: (aviamentoId: string, varianteId: string | null, valor: Conferido) => void;
  /** "Usar planejada" de UMA linha: recebe a chave do grupo (`chaveVarianteAviamento`). Só em edição. */
  onUsarPlanejadaLinha: (chave: string) => void;
  /** "Usar planejada em tudo": todas as linhas conferíveis do bloco (sobrescreve, como o tecido). Só em edição. */
  onUsarPlanejadaTudo: () => void;
  /** Depois da 1ª tentativa de envio: a linha conferível ainda vazia fica âmbar com `aria-invalid`. */
  destacarVazias?: boolean;
  /** Produto JÁ enviado (Deploy B, RF-4): fora da edição, a linha conferível ainda vazia diz "falta conferir" em vez de só "—" (quem salvar mexendo em estoque vai ter de conferi-la). */
  marcarFalta?: boolean;
};

export function ExplosaoAviamentosSection({ grupos, gradeTotalGeral, editing, onSepararChange, onUsarPlanejadaLinha, onUsarPlanejadaTudo, destacarVazias = false, marcarFalta = false }: Props) {
  // Algo a preencher? (necessária conhecida em alguma linha com linha no CAD) — senão o botão do cabeçalho fica desabilitado.
  const haOQueUsar = grupos.some((g) => g.linhas.some((l) => !l.semLinhaCad && planejadaParaUsar(l.quantidade) !== null));
  return (
    <div className="border rounded-[11px] overflow-hidden">
      <div className="flex items-center gap-2.5 flex-wrap px-3.5 py-2.5 border-b bg-muted/30">
        <Package className="h-4 w-4 text-muted-foreground shrink-0" />
        <b className="font-display text-sm">Aviamentos necessários</b>
        <span className="text-[11px] text-muted-foreground">
          necessária = consumo por peça × grade total ({fmtNum(gradeTotalGeral)}) × (1 + perda); só "a separar" é editável
        </span>
        {editing && grupos.length > 0 && <BotaoUsarPlanejadaTudo className="ml-auto" onClick={onUsarPlanejadaTudo} disabled={!haOQueUsar} />}
      </div>

      {grupos.length === 0 && (
        <p className="text-sm text-muted-foreground p-4">Nenhum aviamento neste modelo.</p>
      )}

      {grupos.map((g, i) => (
        <div key={g.aviamento_id} className={cn("p-3.5", i < grupos.length - 1 && "border-b")}>
          <div className="flex items-center gap-3 flex-wrap mb-2">
            <Package className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
            <span className="font-display font-semibold text-sm">{g.aviamento_nome}</span>
            <span className="ml-auto text-[11px] text-muted-foreground">
              Necessário <b className="text-foreground num">{fmtNum(g.totalQtd)}</b>
            </span>
            <span className="text-[11px] text-muted-foreground">
              A separar <b className="text-foreground num">{g.linhas.every((l) => l.aSeparar == null) ? "—" : fmtNum(g.totalSeparar)}</b>
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs border card-table">
              <thead className="bg-muted/50">
                <tr>
                  <th className="px-2 py-1 text-left">Variante</th>
                  <th className="px-2 py-1 text-right">Consumo/peça</th>
                  <th className="px-2 py-1 text-right">Qtd necessária</th>
                  <th className="px-2 py-1 text-right bg-primary/10 text-primary rounded-t">A separar/enviar</th>
                </tr>
              </thead>
              <tbody>
                {g.linhas.map((l) => (
                  <tr key={l.key} className="border-t">
                    <td className="px-2 py-1">
                      {l.variante_aviamento_id ? (
                        <>
                          <VarianteSwatch nome={l.cor ?? undefined} className="mr-1" />
                          {l.label}
                        </>
                      ) : (
                        <span className="text-muted-foreground">Sem variante</span>
                      )}
                    </td>
                    <td className="px-2 py-1 num text-muted-foreground" data-label="Consumo/peça">
                      {fmtNumEdit(l.consumo) || "0"}
                    </td>
                    <td className="px-2 py-1 num text-muted-foreground" data-label="Qtd necessária">
                      {fmtNum(l.quantidade)}
                    </td>
                    <td className="px-2 py-1 bg-primary/5" data-label="A separar/enviar">
                      {editing && l.semLinhaCad ? (
                        // sem linha no CAD não há onde gravar: sem data-colab-path (o Enter/Tab pula este campo) e o "Usar planejada" também fica desabilitado
                        <div className="flex flex-wrap items-center justify-end gap-1">
                          <InfoHover ariaLabel="Por que não dá para preencher">Salve o card no Planejamento para criar esta linha.</InfoHover>
                          <NumberInput
                            keepEmpty
                            disabled
                            placeholder="—"
                            className="w-24 max-md:w-28 bg-card text-right font-semibold num"
                            value=""
                            onChange={() => {}}
                          />
                          <BotaoUsarPlanejadaLinha disabled motivo="Salve o card no Planejamento para criar esta linha." onClick={() => {}} />
                        </div>
                      ) : editing ? (
                        <div className="flex flex-wrap items-center justify-end gap-1">
                          <BotaoUsarPlanejadaLinha
                            disabled={planejadaParaUsar(l.quantidade) === null}
                            motivo="A quantidade necessária ainda não foi calculada."
                            onClick={() => onUsarPlanejadaLinha(chaveVarianteAviamento(g.aviamento_id, l.variante_aviamento_id))}
                          />
                          <NumberInput
                            keepEmpty
                            placeholder="—"
                            className={cn("w-24 max-md:w-28 bg-card text-right font-semibold num", destacarVazias && l.aSeparar == null && CAMPO_VAZIO_DESTACADO)}
                            aria-invalid={destacarVazias && l.aSeparar == null ? true : undefined}
                            data-colab-path={`expl-avi-sep:${chaveVarianteAviamento(g.aviamento_id, l.variante_aviamento_id)}`}
                            onKeyDown={(e) => {
                              if ((e.key !== "Enter" && e.key !== "Tab") || e.ctrlKey || e.metaKey || e.altKey) return;
                              const tabela = e.currentTarget.closest("table");
                              if (!tabela) return;
                              const foco = focarProximoInput(e.currentTarget, tabela, e.key as "Enter" | "Tab", e.shiftKey);
                              if (foco || e.key === "Enter") e.preventDefault(); // Enter nunca "submete"; Tab só intercepta se achou alvo
                            }}
                            value={l.aSeparar ?? ""}
                            onChange={(e) => onSepararChange(g.aviamento_id, l.variante_aviamento_id, conferidoDeTexto(e.target.value))}
                          />
                        </div>
                      ) : (
                        l.aSeparar == null && marcarFalta && !l.semLinhaCad ? (
                          <span className="block text-right text-[var(--tone-warning-fg)] text-xs font-medium">— falta conferir</span>
                        ) : (
                          <span className="block text-right num font-semibold">{l.aSeparar == null ? "—" : fmtNum(l.aSeparar)}</span>
                        )
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  );
}
