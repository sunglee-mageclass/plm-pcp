// Mural — a FAIXA de uma coleção (nome grande + os painéis das subcoleções). Desenho § 5.2 item 1.
// Âncora da faixa = `chavePainel(coleção, null)` ("faixa:<chave da coleção>"). ⚠️ O painel "Sem subcoleção" tem a MESMA chave (organizar.ts): quem procura uma
// âncora por `[data-mural-ancora="…"]` distingue os dois por `data-mural-tipo` ("faixa" | "painel").
// ZONA DE SOLTURA (Task 16E): soltar a peça na faixa, FORA dos painéis, é pedir a troca para esta coleção SEM subcoleção e SEM lançamento. `data-mural-zona` = a chave do "Sem lançamento" do painel
// "Sem subcoleção" (existindo ou não); quem decide se serve é `destinosDeTroca` (coleção só em texto não serve). A moldura azul é posta direto no DOM pelo `useVistaQuadro`.
// APARÊNCIA (Task 12C): a faixa NÃO recebe a aparência por prop (isso redesenharia as peças). Ela leva `data-mural-ap` (a chave que o `<style>` do quadro usa; só a faixa de coleção CADASTRADA tem onde gravar) e as classes `mural-faixa-fundo` e
// `mural-faixa-titulo`, que leem as variáveis do `<style>` e, sem aparência gravada, caem no fundo e na letra de sempre. O pincel que abre a janela fica ao lado do título.
import { MuralPainel } from "@/components/mural/MuralPainel";
import { MuralPincel, type AlvoDaAparencia } from "@/components/mural/MuralPincel";
import { chaveAparencia } from "@/lib/mural/aparencia";
import { chavePainel, chaveSemLancamento } from "@/lib/mural/organizar";
import type { FaixaMural, MuralCard } from "@/lib/mural/tipos";

type FaixaProps = { faixa: FaixaMural; mostrarDatas: boolean; onAbrirPeca?: (card: MuralCard) => void; onAbrirAparencia?: (alvo: AlvoDaAparencia) => void };

export function MuralFaixa({ faixa, mostrarDatas, onAbrirPeca, onAbrirAparencia }: FaixaProps) {
  const ap = faixa.colecaoId ? chaveAparencia("faixa", faixa.colecaoId, null) : undefined;
  return (
    <section
      data-mural-ancora={chavePainel(faixa.chave, null)}
      data-mural-tipo="faixa"
      data-mural-zona={chaveSemLancamento(chavePainel(faixa.chave, null))}
      data-mural-ap={ap}
      className="mural-faixa-fundo flex shrink-0 flex-col gap-3 rounded-xl p-4 data-[mural-destino=true]:ring-2 data-[mural-destino=true]:ring-primary"
    >
      <div className="flex min-w-0 items-center gap-2">
        <h2 className="mural-faixa-titulo tracking-wide">{faixa.nome}</h2>
        {faixa.colecaoId && <MuralPincel alvo={{ alvo: "faixa", colecaoId: faixa.colecaoId, subcolecaoId: null, titulo: faixa.nome }} onAbrir={onAbrirAparencia} />}
      </div>
      {faixa.paineis.length === 0 ? (
        <p className="rounded-lg border border-dashed bg-card/60 px-4 py-6 text-sm text-muted-foreground">
          Esta coleção ainda não tem subcoleção nem peça.
        </p>
      ) : (
        <div className="flex items-start gap-4">
          {faixa.paineis.map((p) => <MuralPainel key={p.chave} painel={p} colecaoId={faixa.colecaoId} mostrarDatas={mostrarDatas} onAbrirPeca={onAbrirPeca} onAbrirAparencia={onAbrirAparencia} />)}
        </div>
      )}
    </section>
  );
}
