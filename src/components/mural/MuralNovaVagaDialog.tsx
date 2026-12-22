// Mural — "Nova vaga" (Task 10; desenho § 5.5): o "+ vaga" do quadro abre este Dialog (criar = Dialog, `docs/regras/ui-edicao.md`). A vaga é um lugar reservado que depois vira card.
//  · O "+ vaga" da FILA traz o tecido (fixo: a vaga entra na fila dele); o "+ vaga" do GRUPO pede o tecido (lista dos tecidos da loja, por nome) e só cria com um escolhido. O nome provisório é opcional
//    (vazio = o card nasce "Novo — <tecido>").
//  · O lugar (coleção, subcoleção, lançamento e grupo) vem do quadro: aparece em texto para a pessoa conferir antes de criar.
//  · Criar → `mural_criar_vaga` (`useMuralAcoes().criarVaga`). Sucesso: toast e fecha (a vaga aparece pela releitura do quadro). Erro: toast com o texto em PT (`mensagemMural`) e o Dialog CONTINUA aberto.
//  · Montagem condicional (`pedido` nulo = nada montado): cada abertura nasce com o formulário limpo. Clique duplo cria UMA vaga só (`emVoo`).
import { useRef, useState } from "react";
import { toast } from "sonner";
import type { PedidoNovaVaga } from "@/components/mural/mural-vagas-contexto";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useMuralAcoes } from "@/hooks/useMuralAcoes";
import { useMuralTecidos } from "@/hooks/useMuralVagas";
import { mensagemErro } from "@/lib/erro-mensagem";
import { diaMes } from "@/lib/mural/formatar";
import type { EntradaMural, MuralVaga } from "@/lib/mural/tipos";
import { lugarDaVaga } from "@/lib/mural/vagas";

const MAX_NOME = 200;

function Conteudo({ pedido, entrada, onFechar }: { pedido: PedidoNovaVaga; entrada: EntradaMural; onFechar: () => void }) {
  const { criarVaga } = useMuralAcoes();
  const [nome, setNome] = useState("");
  const [tecidoId, setTecidoId] = useState("");
  const tecidoFixo = pedido.artigoId !== null;
  const tecidos = useMuralTecidos(!tecidoFixo);
  const criando = criarVaga.isPending;
  const emVoo = useRef(false);

  const artigoId = tecidoFixo ? pedido.artigoId : tecidoId || null;
  // o "lugar" é lido pelo mesmo caminho da vaga que já existe (mesmos nomes, mesma data do lançamento)
  const modelo: MuralVaga = { id: "", colecaoId: pedido.colecaoId, subcolecaoId: pedido.subcolecaoId, semana: pedido.semana, grupo: pedido.grupo, artigoId: pedido.artigoId, nomeProvisorio: null, criadoPor: null, criadoPorNome: null };
  const lugar = lugarDaVaga(modelo, entrada);
  const data = diaMes(lugar.data);

  async function criar() {
    if (criando || emVoo.current || !artigoId) return;
    emVoo.current = true;
    try {
      await criarVaga.mutateAsync({
        colecaoId: pedido.colecaoId, subcolecaoId: pedido.subcolecaoId, semana: pedido.semana, grupo: pedido.grupo, artigoId, nomeProvisorio: nome.trim() || null,
      });
      toast.success("Vaga criada.");
      onFechar();
    } catch (e) {
      toast.error(mensagemErro(e, "Não foi possível criar a vaga."));
    } finally {
      emVoo.current = false;
    }
  }

  return (
    // enquanto a vaga vai, Esc e clique fora não fecham (o pedido já está a caminho)
    <Dialog open onOpenChange={(aberto) => { if (!aberto && !criando) onFechar(); }}>
      <DialogContent data-mural-nova-vaga-dialog>
        <DialogHeader>
          <DialogTitle>Nova vaga</DialogTitle>
          <DialogDescription>Um lugar reservado no Mural para um card que ainda não existe. Depois é só clicar na vaga para criar o card.</DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted-foreground">Coleção</dt><dd>{lugar.colecaoNome}</dd>
          <dt className="text-muted-foreground">Subcoleção</dt><dd>{lugar.subcolecaoNome}</dd>
          <dt className="text-muted-foreground">Lançamento</dt><dd>{lugar.lancamentoTitulo}{data ? ` (${data})` : ""}</dd>
          <dt className="text-muted-foreground">Grupo</dt><dd>{lugar.grupoNome}</dd>
          {tecidoFixo && (<><dt className="text-muted-foreground">Tecido</dt><dd>{lugar.tecidoNome}</dd></>)}
        </dl>
        {!tecidoFixo && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="mural-nova-vaga-tecido">Tecido</Label>
            <Select value={tecidoId} onValueChange={setTecidoId} disabled={criando || !tecidos.tecidos}>
              <SelectTrigger id="mural-nova-vaga-tecido" aria-label="Tecido da vaga"><SelectValue placeholder={tecidos.erro ? "Não foi possível ler os tecidos" : tecidos.tecidos ? "Escolha o tecido" : "Carregando os tecidos…"} /></SelectTrigger>
              <SelectContent>
                {(tecidos.tecidos ?? []).map((t) => <SelectItem key={t.id} value={t.id}>{t.nome}</SelectItem>)}
              </SelectContent>
            </Select>
            {tecidos.erro && (
              <p className="text-[11px] text-destructive">
                Não foi possível ler os tecidos. <button type="button" className="underline" onClick={tecidos.tentarDeNovo}>Tentar de novo</button>
              </p>
            )}
          </div>
        )}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="mural-nova-vaga-nome">Nome provisório (opcional)</Label>
          <Input
            id="mural-nova-vaga-nome"
            value={nome}
            maxLength={MAX_NOME}
            onChange={(e) => setNome(e.target.value)}
            disabled={criando}
            placeholder={`Se ficar vazio, o card nasce "Novo — ${tecidoFixo ? lugar.tecidoNome : "tecido"}"`}
          />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onFechar} disabled={criando}>Cancelar</Button>
          <Button type="button" className="ml-auto" onClick={() => void criar()} disabled={criando || !artigoId} aria-busy={criando}>Criar vaga</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function MuralNovaVagaDialog({ pedido, entrada, onFechar }: { pedido: PedidoNovaVaga | null; entrada: EntradaMural | null; onFechar: () => void }) {
  if (!pedido || !entrada) return null;
  return <Conteudo pedido={pedido} entrada={entrada} onFechar={onFechar} />;
}
