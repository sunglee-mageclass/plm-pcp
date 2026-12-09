// Prévia do Importar fotos por cor: o que vai receber foto (uma linha por cor, com miniatura) e o que fica de fora
// (agrupado pelo motivo). É só apresentação: o plano vem pronto de `montarPlano` e toda ação sobe por callback, então
// quem guarda o estado (`escolhido`, `desmarcados`) e recalcula o plano é a tela (`ImportarFotosPorCor`).
// Todo texto de tela (motivos, rótulos, resumos, plural) vem de `textos.ts`, a fonte única: nada de texto escrito aqui.
import { useEffect, useMemo, useState, type JSX } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import type { Catalogo } from "@/lib/import/fotos-cor/catalogo";
import {
  TEXTO_IMPORTAR,
  TEXTO_NENHUMA_FOTO,
  TEXTO_USAR_OUTRA_FOTO,
  textoDesmarcadaDe,
  textoFicamDeFora,
  textoImportarArquivo,
  textoLinhaCatalogo,
  textoMotivo,
  textoRefCorSku,
  textoUsarOutraFotoPara,
  textoVaoReceberFoto,
} from "@/lib/import/fotos-cor/textos";
import type { PlanoFotos } from "@/lib/import/fotos-cor/tipos";

export type PreviaFotosPorCorProps = {
  plano: PlanoFotos;
  /** Os arquivos do lote por id (o mesmo `arquivoId` do plano): as miniaturas saem daqui. */
  arquivos: Map<string, File>;
  contagem: Catalogo["contagem"];
  /** Cores com SKU até a cor no catálogo (`catalogo.itens.length`); `contagem.produtos` conta produtos, não cores. */
  nCoresComSku: number;
  /** Ids que a pessoa mandou não importar: define o estado da caixa "importar". */
  desmarcados: Set<string>;
  onEscolher: (chaveAlvo: string, arquivoId: string) => void;
  onAlternarImportar: (arquivoId: string) => void;
};

type ArquivoDeFora = PlanoFotos["deFora"][number];
type Grupo = { codigo: ArquivoDeFora["motivo"]["codigo"]; arquivos: ArquivoDeFora[] };

/** Ordem alfabética do português, com números pelo valor (a mesma do plano, para o select não mudar de ordem). */
const compararNomes = (a: string, b: string): number =>
  a.localeCompare(b, "pt-BR", { numeric: true, sensitivity: "base" });

/**
 * Agrupa os arquivos de fora pelo motivo: um grupo por código de motivo, na ordem em que o plano os traz (já ordenado por
 * código, depois por nome). Dentro do grupo, uma linha por arquivo, cada uma com o texto do SEU motivo.
 */
function agruparPorMotivo(deFora: ArquivoDeFora[]): Grupo[] {
  const grupos = new Map<string, Grupo>();
  for (const f of deFora) {
    const g = grupos.get(f.motivo.codigo);
    if (g) g.arquivos.push(f);
    else grupos.set(f.motivo.codigo, { codigo: f.motivo.codigo, arquivos: [f] });
  }
  return [...grupos.values()];
}

/**
 * Miniatura de 56 px feita do próprio arquivo escolhido (sem subir nada). A URL é criada ao montar e revogada ao
 * desmontar (ou quando o arquivo da linha muda), então nenhuma fica presa na memória.
 */
function Miniatura({ arquivo, nome }: { arquivo: File | undefined; nome: string }): JSX.Element {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!arquivo) {
      setUrl(null);
      return;
    }
    const nova = URL.createObjectURL(arquivo);
    setUrl(nova);
    return () => URL.revokeObjectURL(nova);
  }, [arquivo]);
  return (
    <div className="h-14 w-14 shrink-0 overflow-hidden rounded-md border bg-muted">
      {url && (
        <img
          src={url}
          alt={nome}
          loading="lazy"
          decoding="async"
          className="h-14 w-14 object-cover"
        />
      )}
    </div>
  );
}

export function PreviaFotosPorCor({
  plano,
  arquivos,
  contagem,
  nCoresComSku,
  desmarcados,
  onEscolher,
  onAlternarImportar,
}: PreviaFotosPorCorProps): JSX.Element {
  const { aGravar, deFora } = plano;
  const grupos = useMemo(() => agruparPorMotivo(deFora), [deFora]);

  return (
    <div className="space-y-6">
      <p className="text-xs text-muted-foreground" data-info-catalogo>
        {textoLinhaCatalogo({ nCoresComSku, semRef: contagem.semRef, semSigla: contagem.semSigla })}
      </p>

      <section className="space-y-2" data-secao="a-gravar">
        <h3 className="text-sm font-semibold">
          {aGravar.length > 0 ? textoVaoReceberFoto(aGravar.length) : TEXTO_NENHUMA_FOTO}
        </h3>
        {aGravar.length > 0 && (
          <ul className="space-y-2">
            {aGravar.map((l) => {
              // A vencedora e as outras do mesmo lote que casaram com a MESMA cor, em ordem alfabética estável.
              const opcoes = [{ arquivoId: l.arquivoId, nome: l.nome }, ...l.alternativas].sort(
                (a, b) => compararNomes(a.nome, b.nome),
              );
              return (
                <li
                  key={l.chaveAlvo}
                  data-linha-a-gravar={l.arquivoId}
                  className="flex flex-wrap items-center gap-3 rounded-md border p-2"
                >
                  <Miniatura key={l.arquivoId} arquivo={arquivos.get(l.arquivoId)} nome={l.nome} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{l.item.nome}</p>
                    <p className="text-xs text-muted-foreground">{textoRefCorSku(l.item)}</p>
                    <p className="truncate text-xs text-muted-foreground">{l.nome}</p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-3">
                    {l.alternativas.length > 0 && (
                      <label className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span>{TEXTO_USAR_OUTRA_FOTO}</span>
                        <select
                          aria-label={textoUsarOutraFotoPara(l.nome)}
                          className="h-8 max-w-56 rounded-md border bg-card px-2 text-xs text-foreground"
                          value={l.arquivoId}
                          onChange={(e) => onEscolher(l.chaveAlvo, e.target.value)}
                        >
                          {opcoes.map((o) => (
                            <option key={o.arquivoId} value={o.arquivoId}>
                              {o.nome}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <label className="flex items-center gap-2 text-sm">
                      <Checkbox
                        aria-label={textoImportarArquivo(l.nome)}
                        checked={!desmarcados.has(l.arquivoId)}
                        onCheckedChange={() => onAlternarImportar(l.arquivoId)}
                      />
                      {TEXTO_IMPORTAR}
                    </label>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {deFora.length > 0 && (
        <section className="space-y-2" data-secao="de-fora">
          <h3 className="text-sm font-semibold">{textoFicamDeFora(deFora.length)}</h3>
          <div className="space-y-3">
            {grupos.map((g) => (
              <div key={g.codigo} data-motivo={g.codigo} className="rounded-md border p-3">
                <ul className="space-y-2">
                  {g.arquivos.map((f) => {
                    const m = f.motivo;
                    return (
                      <li key={f.arquivoId} className="flex items-start gap-2 text-sm">
                        {m.codigo === "desmarcada" && (
                          // R15: quem foi desmarcado volta pela mesma caixa (marcar de novo devolve a cor à lista de cima).
                          <Checkbox
                            className="mt-0.5"
                            aria-label={textoImportarArquivo(f.nome)}
                            checked={!desmarcados.has(f.arquivoId)}
                            onCheckedChange={() => onAlternarImportar(f.arquivoId)}
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium">{f.nome}</p>
                          <p className="text-xs text-muted-foreground">{textoMotivo(m)}</p>
                          {m.codigo === "desmarcada" && (
                            <p className="truncate text-xs text-muted-foreground">
                              {textoDesmarcadaDe(m.item)}
                            </p>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
