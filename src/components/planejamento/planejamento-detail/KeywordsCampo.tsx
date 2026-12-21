// Campo "Keywords (SEO)" da seção 1 do Sheet do Planejamento (frente keywords por produto, task 4). Molde: "Título para a página"
// (`InfoGeraisSecao`). `draft.keywords` NULL = o produto HERDA, AO VIVO, o padrão da loja (`tenant_config.keywords`); texto = próprias.
// A linha do rótulo (Label + InfoHover + selo) fica FORA do fieldset para o "i" abrir mesmo com o campo travado (um <button> dentro de
// <fieldset disabled> não recebe foco/clique). Review Focus 2: o campo NUNCA destrava antes de o padrão da loja chegar (senão
// digitar "igual ao padrão" gravaria o padrão como "próprio" e o produto deixaria de acompanhar a loja).
import type { Dispatch, SetStateAction } from "react";
import { RotateCcw } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { FalhaVersaoAnterior } from "@/components/shared/FalhaVersaoAnterior";
import { Textarea } from "@/components/ui/textarea";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { InfoHover } from "@/components/shared/InfoHover";
import { keywordsAoDigitar, keywordsAoSair, keywordsExibido } from "@/lib/keywords-produto";
import type { Draft } from "@/components/planejamento/modelo-shared";

export function KeywordsCampo({
  draft, setDraftTracked, keywordsLoja, keywordsLojaPronto, keywordsLojaErro, keywordsLojaTentando = false, onRecarregarKeywordsLoja,
  compartilhadoBloqueado, travado,
}: {
  draft: Draft;
  setDraftTracked: Dispatch<SetStateAction<Draft>>;
  /** Padrão da loja (já aparado; null = a loja não tem). Só vale com `keywordsLojaPronto`. */
  keywordsLoja: string | null;
  keywordsLojaPronto: boolean;
  keywordsLojaErro: boolean;
  /** Releitura do padrão em andamento (botão "Tentando…"). */
  keywordsLojaTentando?: boolean;
  onRecarregarKeywordsLoja?: () => void;
  /** Campo compartilhado Planejamento/Desenvolvimento (P-53 A): trava quem não edita nenhum dos dois. */
  compartilhadoBloqueado: boolean;
  /** Produto integrável/integrado com Keywords marcado (`trava.has("keywords")`). */
  travado: boolean;
}) {
  const herdado = draft.keywords === null;
  const carregando = !keywordsLojaPronto && !keywordsLojaErro;
  return (
    <div className="grid gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <Label htmlFor="keywords-seo">Keywords (SEO)</Label>
        <InfoHover ariaLabel="Como funcionam as Keywords?">
          <p>Vêm do padrão da Config da Loja. Digite para ter keywords só deste produto; ↺ volta ao padrão da loja.</p>
        </InfoHover>
        {travado && (
          <InfoHover ariaLabel="Keywords travadas pela Integração">
            <p>Travadas pela Integração (produto integrável/integrado). Sem keywords próprias, o produto segue o padrão da loja.</p>
          </InfoHover>
        )}
        {herdado && keywordsLojaPronto && keywordsLoja !== null && (
          <StatusBadge tone="neutral" className="rounded-full px-2 py-0.5 normal-case tracking-normal">padrão da loja</StatusBadge>
        )}
        {/* Loja sem padrão + produto sem próprias: não mente com o selo "padrão da loja" — só avisa que não há. */}
        {herdado && keywordsLojaPronto && keywordsLoja === null && (
          <span className="text-xs text-muted-foreground">A loja não tem keywords padrão</span>
        )}
        {carregando && <span className="text-xs text-muted-foreground">Carregando o padrão da loja…</span>}
        {keywordsLojaErro && onRecarregarKeywordsLoja && (
          <FalhaVersaoAnterior
            texto="Não foi possível carregar as keywords da loja."
            tentando={keywordsLojaTentando}
            onTentar={onRecarregarKeywordsLoja}
          />
        )}
        {keywordsLojaErro && !onRecarregarKeywordsLoja && (
          <span role="alert" className="text-xs text-destructive">Não foi possível carregar as keywords da loja.</span>
        )}
      </div>
      <fieldset disabled={compartilhadoBloqueado || travado || !keywordsLojaPronto} className="contents">
        <div className="flex items-start gap-2">
          <Textarea
            id="keywords-seo"
            rows={2}
            className="min-w-0 flex-1"
            placeholder="Ex.: moda feminina, vestido, linho"
            aria-label="Keywords (SEO)"
            value={carregando ? "…" : keywordsExibido(draft.keywords, keywordsLoja)}
            onChange={(e) => { const v = e.target.value; setDraftTracked((d) => ({ ...d, keywords: keywordsAoDigitar(v, keywordsLoja) })); }}
            onBlur={() => setDraftTracked((d) => ({ ...d, keywords: keywordsAoSair(d.keywords, keywordsLoja) }))}
            data-colab-path="keywords"
            data-corvo-alvo="keywords_preenchidas"
          />
          <Button
            type="button"
            variant="outline"
            size="iconSm"
            className="shrink-0 max-md:min-h-11 max-md:w-11"
            disabled={herdado}
            onClick={() => setDraftTracked((d) => ({ ...d, keywords: null }))}
            aria-label="Keywords: voltar ao padrão da loja"
            title="Voltar ao padrão da loja"
          >
            <RotateCcw className="h-4 w-4" />
          </Button>
        </div>
      </fieldset>
    </div>
  );
}
