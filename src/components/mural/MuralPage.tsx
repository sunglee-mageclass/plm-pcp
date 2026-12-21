// Mural em Estilo & Engenharia: a coleção "na parede" (peças por lançamento e tecido). Casca da página (Task 1) + o QUADRO (Task 4): cabeçalho com o filtro de coleção
// e os interruptores, e as faixas › painéis › lançamentos › filas › peças, numa janela com zoom e arrastar (Task 5; a vista é guardada por pessoa e por conjunto de coleções).
// Clicar numa peça abre o painel lateral (Task 6; só leitura); "Aprovações" fica "Em construção" até a Task 16.
// Sem permissão própria: quem vê o Planejamento de Produto vê o Mural (a rota usa `criacao_planejamento`).
import { useCallback, useEffect, useMemo, useState } from "react";
import { MuralCabecalho } from "@/components/mural/MuralCabecalho";
import { MuralPecaSheet } from "@/components/mural/MuralPecaSheet";
import { MuralQuadro, type EstadoQuadro } from "@/components/mural/MuralQuadro";
import { Breadcrumb } from "@/components/shared/Breadcrumb";
import { EmptyState } from "@/components/shared/EmptyState";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useMuralColecoes } from "@/hooks/useMuralColecoes";
import { useMuralDados } from "@/hooks/useMuralDados";
import { useUserPref } from "@/hooks/useUiPrefs";
import { filtroComTodas } from "@/lib/mural/filtro";
import type { MuralCard } from "@/lib/mural/tipos";
import { chaveDaVista } from "@/lib/mural/vista";

export type AbaMural = "quadro" | "aprovacoes";

/**
 * A aba do quadro. O filtro de coleção é guardado por usuário (`filtro:mural:colecoes`, as CHAVES das coleções) e pode ter coleção que não existe mais: só o que está nas
 * opções vai para a leitura, e a pref NUNCA é regravada com o resultado (só quando a própria pessoa muda o filtro).
 * Nada marcado = TODAS as coleções que o filtro oferece (uma faixa por coleção, na ordem do filtro); o convite só existe para a loja sem coleção nenhuma.
 */
function AbaQuadro() {
  const colecoes = useMuralColecoes();
  const [guardadas, setGuardadas] = useUserPref("filtro", "mural", "colecoes", []);
  const [mostrarDatas, setMostrarDatas] = useState(true);
  const [mostrarReprovados, setMostrarReprovados] = useState(false);

  const opcoes = colecoes.opcoes;
  const { chaves, filtro } = useMemo(() => filtroComTodas(guardadas, opcoes ?? []), [guardadas, opcoes]);
  // Coleção nova (de outra pessoa) em "todas" muda a chave da leitura, mas não a da vista: o quadro mantém o desenho até a leitura nova chegar (sem "carregando", sem desmontar).
  const chaveVista = chaveDaVista(chaves);
  const dados = useMuralDados(filtro, mostrarReprovados, chaveVista);

  // A peça aberta guarda só o ID: o card vem SEMPRE da leitura de agora (outra pessoa pode salvar com o painel aberto) e, se ele sumir, o painel fecha.
  // `abrirPeca` é ESTÁVEL de propósito: o quadro é `memo` e a aba re-renderiza a cada gravação da vista; função nova a cada render redesenharia as ~300 peças.
  const [abertaId, setAbertaId] = useState<string | null>(null);
  const abrirPeca = useCallback((card: MuralCard) => setAbertaId(card.id), []);
  const fecharPeca = useCallback(() => setAbertaId(null), []);
  const entrada = dados.entrada;
  const aberta = useMemo(() => (abertaId && entrada ? entrada.cards.find((c) => c.id === abertaId) ?? null : null), [abertaId, entrada]);
  useEffect(() => { if (abertaId && entrada && !aberta) setAbertaId(null); }, [abertaId, entrada, aberta]);

  // Ordem importa: erro e carregamento vêm ANTES do convite. Depois deles `opcoes === null` só quer dizer que a leitura nem foi pedida (loja resolvida e sem loja ativa, ex.: super
  // admin sem loja em visualização): é "loja sem coleção", e não carregamento eterno. `pronto` só com a leitura concluída (`entrada !== null`).
  const lojaSemColecao = (opcoes ?? []).length === 0;
  const estado: EstadoQuadro =
    colecoes.erro || dados.erro ? "erro"
    : colecoes.carregando ? "carregando"
    : lojaSemColecao ? "convite"
    : dados.carregando || dados.entrada === null ? "carregando"
    : "pronto";

  const tentarDeNovo = () => {
    if (colecoes.erro) colecoes.tentarDeNovo();
    if (dados.erro) dados.tentarDeNovo();
  };

  return (
    <div className="space-y-4">
      <MuralCabecalho
        opcoes={opcoes ?? []}
        selecionadas={chaves}
        onSelecionar={setGuardadas}
        mostrarDatas={mostrarDatas}
        onMostrarDatas={setMostrarDatas}
        mostrarReprovados={mostrarReprovados}
        onMostrarReprovados={setMostrarReprovados}
      />
      <MuralQuadro estado={estado} faixas={dados.faixas} mostrarDatas={mostrarDatas} chavePref={chaveVista} onAbrirPeca={abrirPeca} selecionadaId={aberta?.id ?? null} onTentarDeNovo={tentarDeNovo} />
      {entrada && <MuralPecaSheet card={aberta} entrada={entrada} onFechar={fecharPeca} />}
    </div>
  );
}

export function MuralPage({ aba, onAba }: { aba: AbaMural; onAba: (aba: AbaMural) => void }) {
  return (
    <div className="space-y-4">
      <Breadcrumb items={[{ label: "Estilo & Engenharia", to: "/criacao" }, { label: "Mural" }]} />
      <div>
        <h1 className="text-2xl font-semibold">Mural</h1>
        <p className="text-sm text-muted-foreground">A coleção como na parede: peças por lançamento e tecido.</p>
      </div>
      <Tabs value={aba} onValueChange={(v) => onAba(v === "aprovacoes" ? "aprovacoes" : "quadro")}>
        <TabsList>
          <TabsTrigger value="quadro">Quadro</TabsTrigger>
          <TabsTrigger value="aprovacoes">Aprovações</TabsTrigger>
        </TabsList>
        <TabsContent value="quadro">
          <AbaQuadro />
        </TabsContent>
        <TabsContent value="aprovacoes">
          <EmptyState title="Em construção" description="As aprovações do Mural chegam em breve." />
        </TabsContent>
      </Tabs>
    </div>
  );
}
