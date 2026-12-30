// A tabela digitável "Medidas da Peça (cm)" do Sheet do CQ do PCP (Deploy F, Tarefa 14). Só desenha e avisa: o estado, a validação e as chamadas ao servidor ficam em `CqPcpDetail`.
//  • `travado` (quem só vê, CQ confirmado ou gravação em andamento) = o `fieldset` desabilita toda célula; os valores seguem visíveis.
//  • `editaLinhas` (pendente + quem edita) = "+ Adicionar linha", renomear e remover linha MANUAL. Linha padrão nunca se remove nem se renomeia.
//  • célula inválida e linha de nome repetido ficam marcadas (`aria-invalid` + borda/fundo); o motivo da célula inválida está escrito embaixo da tabela (`ID_AVISO_CELULA_INVALIDA`, ligado por `aria-describedby`) e o rodapé do Sheet repete o bloqueio.
//  • cada célula de medida leva `data-colab-path` (`caminhoColabDaCelula`): é por ele que o anel de presença e as setas ao vivo (Tarefa 15) acham a MESMA célula na tela de outra pessoa. Linha padrão = `cq:<chave>:<tamanho>`
//    (a chave é fixa e pública: `busto`, `cintura`…); linha MANUAL = `cq:m<n>:<tamanho>`, `n` = a posição entre as linhas manuais (1, 2, 3…). O nome que a pessoa digitou NUNCA entra em caminho nenhum. Limite aceito: quem
//    remove uma linha manual sem salvar desloca as seguintes só na própria tela, e o anel/seta dos outros pode cair na vizinha (só visual).
//  • digitar aceita "." ou "," como decimal e o ponto de milhar (`parseCm`); ao SAIR do campo o texto válido passa a aparecer no padrão brasileiro, vírgula decimal e ponto de milhar (`onCelulaSair` → `textoNaSaida`).
//  • alinhamento (pedido do dono na prévia): título do tamanho, célula e número do campo CENTRALIZADOS; "Medida" e o nome da linha à esquerda e fixos. As larguras das colunas são as MESMAS da Grade Real (`ColunasFicha`, layout fixo),
//    para o "PPP" daqui ficar exatamente embaixo do "PPP" de lá.
//  • o campo do nome de uma linha manual tem rótulo ESTÁVEL ("Nome da linha manual N", pela posição entre as manuais): o rótulo antigo trazia o nome digitado e mudava a cada tecla.
import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CQ_PCP_LIMITES } from "@/lib/cq-pcp";
import { chaveDaCelula, type LinhaEdit } from "@/lib/cq-pcp-ficha";
import { cn } from "@/lib/utils";
import { ColunasFicha, LARGURA_COLUNA_REMOVER_REM, larguraDaTabelaRem } from "./ColunasFicha";

/** O caminho colaborativo de uma célula (único na tela): linha padrão = a chave fixa dela; linha manual (`posicaoManual` = 1, 2, 3… entre as manuais) = `m<n>`, nunca o nome nem o slug do nome. */
export const caminhoColabDaCelula = (chave: string, tam: string, posicaoManual: number | null): string =>
  posicaoManual ? `cq:m${posicaoManual}:${tam}` : `cq:${chave}:${tam}`;
export const TEXTO_CELULA_INVALIDA = "Digite de 0 a 9999, com até 2 casas decimais.";
/** O id do texto que explica a célula inválida (as células inválidas o apontam por `aria-describedby`). */
export const ID_AVISO_CELULA_INVALIDA = "cq-pcp-celula-invalida";
export const TEXTO_LIMITE_DE_LINHAS = `Limite de ${CQ_PCP_LIMITES.linhas} linhas atingido. Remova uma linha para adicionar outra.`;
/**
 * Fundo da 1ª coluna FIXA (`sticky`) na linha de nome repetido: o tom vermelho MISTURADO com o `--background`, então é OPACO (Debugger E4). O `bg-destructive/5` de antes era translúcido (alfa 0,05): ao rolar a tabela
 * na horizontal as células passavam por baixo do nome da linha. O mesmo tom vermelho da linha (`bg-destructive/5` sobre o fundo da ficha), só que sem deixar nada aparecer por baixo.
 */
const FUNDO_FIXO_REPETIDA = "bg-[color-mix(in_oklab,var(--destructive)_5%,var(--background))]";

export function TabelaMedidas({
  linhas, colunas, rotuloTam, invalidas, repetidas, travado, editaLinhas, onCelula, onCelulaSair, onAdicionar, onRenomear, onRemover,
}: {
  linhas: LinhaEdit[];
  colunas: string[];
  rotuloTam: (tam: string) => string;
  invalidas: ReadonlySet<string>;
  repetidas: ReadonlySet<string>;
  travado: boolean;
  editaLinhas: boolean;
  onCelula: (chave: string, tam: string, texto: string) => void;
  /** A pessoa saiu do campo: quem guarda o estado põe o texto válido no padrão brasileiro (`textoNaSaida`). */
  onCelulaSair: (chave: string, tam: string) => void;
  /** Devolve o texto do erro (nome vazio, longo ou repetido) ou `null` quando a linha entrou. */
  onAdicionar: (nome: string) => string | null;
  onRenomear: (chave: string, nome: string) => void;
  onRemover: (chave: string) => void;
}) {
  const [adicionando, setAdicionando] = useState(false);
  const [nome, setNome] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const noLimite = linhas.length >= CQ_PCP_LIMITES.linhas;
  const posicaoManual = new Map(linhas.filter((l) => l.manual).map((l, i) => [l.chave, i + 1] as const));

  const confirmarNome = () => {
    const e = onAdicionar(nome);
    setErro(e);
    if (e === null) {
      setNome("");
      setAdicionando(false);
    }
  };
  const cancelarNome = () => {
    setNome("");
    setErro(null);
    setAdicionando(false);
  };

  return (
    <section aria-label="Medidas da Peça" className="space-y-2">
      <h3 className="text-sm font-semibold">Medidas da Peça (cm)</h3>
      <fieldset disabled={travado} className="m-0 min-w-0 space-y-2 border-0 p-0">
        <div className="w-fit max-w-full overflow-x-auto rounded-md border">
          <table className="table-fixed text-sm" style={{ width: `${larguraDaTabelaRem(colunas.length, editaLinhas ? LARGURA_COLUNA_REMOVER_REM : 0)}rem` }}>
            <ColunasFicha tamanhos={colunas.length} finalRem={editaLinhas ? LARGURA_COLUNA_REMOVER_REM : null} />
            <thead className="bg-muted/50 text-left">
              <tr>
                <th scope="col" className="sticky left-0 z-10 bg-muted px-3 py-1.5 text-left font-medium">Medida</th>
                {colunas.map((t) => (
                  <th key={t} scope="col" className="px-2 py-1.5 text-center font-medium">{rotuloTam(t)}</th>
                ))}
                {editaLinhas && <th scope="col" className="w-10 px-1 py-1.5"><span className="sr-only">Remover</span></th>}
              </tr>
            </thead>
            <tbody>
              {linhas.length === 0 && (
                <tr>
                  <td colSpan={colunas.length + (editaLinhas ? 2 : 1)} className="px-3 py-4 text-center text-muted-foreground">
                    {editaLinhas ? "Nenhuma linha ainda. Use “+ Adicionar linha” para começar." : "Nenhuma medida registrada."}
                  </td>
                </tr>
              )}
              {linhas.map((l) => {
                const repetida = repetidas.has(l.chave);
                const renomeia = editaLinhas && l.manual;
                return (
                  <tr key={l.chave} data-linha={l.chave} data-repetida={repetida ? "" : undefined} className={cn("border-t", repetida && "bg-destructive/5")}>
                    <th scope="row" className={cn("sticky left-0 z-10 px-3 py-1 text-left font-medium", repetida ? FUNDO_FIXO_REPETIDA : "bg-background")}>
                      {renomeia ? (
                        <Input
                          value={l.rotulo}
                          onChange={(e) => onRenomear(l.chave, e.target.value)}
                          aria-label={`Nome da linha manual ${posicaoManual.get(l.chave)}`}
                          aria-invalid={repetida || undefined}
                          title={repetida ? "Duas linhas têm o mesmo nome." : undefined}
                          maxLength={CQ_PCP_LIMITES.rotulo}
                          className={cn("h-9 min-w-[8rem]", repetida && "border-destructive focus-visible:ring-destructive")}
                        />
                      ) : (
                        <span className={cn(repetida && "text-destructive")}>{l.rotulo}</span>
                      )}
                    </th>
                    {colunas.map((t) => {
                      const invalida = invalidas.has(chaveDaCelula(l.chave, t));
                      return (
                        <td key={t} className="px-1 py-1 text-center">
                          {/* `w-full px-1`: a célula tem 5,5 rem (88 px) − 4 px de cada lado = 80 px de campo; com o `px-3` do Input sobravam só 54 px de texto e "9.999,99" (o maior valor, 58 px a 14 px e 67 px a 16 px no celular) cortava.
                              Com `px-1` sobram 70 px: cabe nos dois tamanhos de letra, centralizado, sem mexer na largura das colunas (`ColunasFicha`, igual nas duas tabelas). */}
                          <Input
                            inputMode="decimal"
                            autoComplete="off"
                            data-colab-path={caminhoColabDaCelula(l.chave, t, l.manual ? (posicaoManual.get(l.chave) ?? null) : null)}
                            value={l.celulas[t] ?? ""}
                            onChange={(e) => onCelula(l.chave, t, e.target.value)}
                            onBlur={() => onCelulaSair(l.chave, t)}
                            placeholder="ex. 0,0"
                            aria-label={`${l.rotulo} — ${rotuloTam(t)}`}
                            aria-invalid={invalida || undefined}
                            aria-describedby={invalida ? ID_AVISO_CELULA_INVALIDA : undefined}
                            title={invalida ? TEXTO_CELULA_INVALIDA : undefined}
                            className={cn("mx-auto h-9 w-full px-1 text-center tabular-nums", invalida && "border-destructive focus-visible:ring-destructive")}
                          />
                        </td>
                      );
                    })}
                    {editaLinhas && (
                      <td className="px-1 py-1 text-center">
                        {l.manual && (
                          <Button type="button" variant="ghost" size="icon" aria-label={`Remover linha ${l.rotulo}`} onClick={() => onRemover(l.chave)}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {invalidas.size > 0 && <p id={ID_AVISO_CELULA_INVALIDA} className="text-xs text-destructive">{TEXTO_CELULA_INVALIDA}</p>}

        {editaLinhas && !adicionando && (
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="sm" disabled={noLimite} onClick={() => setAdicionando(true)} aria-describedby={noLimite ? "cq-pcp-limite-linhas" : undefined}>
              + Adicionar linha
            </Button>
            {noLimite && <span id="cq-pcp-limite-linhas" className="text-xs text-muted-foreground">{TEXTO_LIMITE_DE_LINHAS}</span>}
          </div>
        )}
        {editaLinhas && adicionando && (
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Input
                autoFocus
                value={nome}
                onChange={(e) => { setNome(e.target.value); setErro(null); }}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); confirmarNome(); } }}
                placeholder="Nome da linha (ex.: Cós)"
                aria-label="Nome da nova linha"
                aria-invalid={erro ? true : undefined}
                maxLength={CQ_PCP_LIMITES.rotulo}
                className="h-9 w-64"
              />
              <Button type="button" size="sm" onClick={confirmarNome}>Adicionar</Button>
              <Button type="button" size="sm" variant="ghost" onClick={cancelarNome}>Cancelar</Button>
            </div>
            {erro && <p role="alert" className="text-xs text-destructive">{erro}</p>}
          </div>
        )}
      </fieldset>
    </section>
  );
}
