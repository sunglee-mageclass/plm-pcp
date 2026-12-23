# Mural com permissão própria por usuário — design curto

**Data:** 23/dez/2026 · **Branch:** `mural/integra` (base = código no ar do 68º, `7619d737`) · **Pedido do dono:** "não tem permissionamento por usuário do mural, aprovação, etc".

## Por quê
Hoje o Mural não aparece na tela de permissões do usuário: quem tem "Planejamento de Produto" vê e mexe no Mural inteiro, e "Aprovar troca de lançamento" fica escondida dentro do Planejamento de Produto. O admin da loja não consegue deixar alguém só olhar o Mural, nem dar o Mural sem dar o Planejamento, nem controlar cada ação.

## Decidido pelo dono
0. **Começa fechado (correção do dono ao desenho, 23/dez):** "ninguém tem acesso ao mural, somente quem tiver admin, e ele poderá dar acesso aos demais". O deploy NÃO copia nada do Planejamento de Produto: depois dele só o admin da loja (e o super admin) vê e usa o Mural, inclusive aprovar troca, até conceder o item "Mural" e as opções a cada pessoa. A seção antiga `criacao_planejamento:aprovar_troca_lancamento` sai do catálogo (as linhas antigas ficam no banco, sem uso, para a volta ser simples). Usuário sem nenhuma linha de permissão também NÃO vê o Mural (ver o padrão de `_seg_exige_pagina` no plano).
1. **Opção A:** o Mural vira um **item próprio** na tela de permissões (módulo Estilo & Engenharia), com **Ver** e **Editar** separados do Planejamento de Produto.
2. **Ver** abre o Mural sem mexer em nada. **Editar** cobre o uso normal: arrastar card, pedir e cancelar troca, Duplicar.
3. **5 opções dentro do Mural:**
   1. **Aprovar troca de lançamento** (já existe; muda de lugar);
   2. **Vagas** (criar, excluir, concluir o "+ vaga", virar card);
   3. **Adesivos** (colar, mudar, apagar). Mexer no adesivo de outra pessoa continua só para o autor e o admin;
   4. **Fotos de referência** (adicionar, tirar, mudar a ordem);
   5. **Aparência** (cores e fontes da coleção e da subcoleção).

## Decisões minhas (aceitas pelo dono: "o restante concordo")
- **Admin da loja e super admin** continuam podendo tudo, como hoje.
- **O servidor confere** cada ação com a chave nova (as funções `mural_*` trocam a chave que conferem). A tela só esconde ou desliga os botões.
- **Opções de ação** valem só pelo "Editar" (botão liga/desliga, como "Aprovar M.O."). Quem vê o Mural vê os adesivos, as vagas, as fotos e as cores.
- **Abrir o card** a partir do Mural continua exigindo o Planejamento de Produto. Quem tem só o Mural vê o card no quadro, mas não abre a ficha; o aviso explica o motivo.
- **Duplicar e "virar card"** criam card do Planejamento: passam a aceitar a permissão do Mural (Editar ou Vagas) quando chamados do Mural, sem abrir outras portas do Planejamento.
- Mudança de permissão já vai para a Auditoria pelo caminho atual (`admin_trocar_acesso`). Manual, `docs/regras/mural.md` e `modulos-e-papeis.md` são atualizados junto.

## Regra final do dono (23/dez ~17h20-17h30) — PREVALECE sobre os itens acima
"quem não tem planejamento de produto ou desenvolvimento, não poderá editar nada além de mover o card para outro lançamento (que deve ter permissionamento próprio), ou seja, não poderá criar vaga e nem duplicar e nem excluir." + "aprovar a troca seria apenas pra quem tem permissionamento também".
- **6 opções** no Mural: (1) **Mover card para outro lançamento** (= pedir/cancelar troca, inclusive arrastar; opção própria), (2) **Aprovar troca de lançamento**, (3) Vagas, (4) Adesivos, (5) Fotos de referência, (6) Aparência.
- (1) e (2) valem SÓ pela própria opção (+ ver o Mural): NÃO exigem Planejamento/Desenvolvimento (leitura minha de "apenas pra quem tem permissionamento também").
- (3)–(6), **Duplicar** e **excluir** exigem a opção (Duplicar = Editar do Mural) **E** poder EDITAR `criacao_planejamento` OU `criacao_desenvolvimento`. Sem um dos dois, os botões ficam desligados com aviso, e o servidor recusa.
- Duplicar segue pelo caminho de hoje (gatilho de `modelos`): exige Editar do Planejamento no servidor; quem só tem Desenvolvimento vê o Duplicar desligado com aviso, salvo se o plano achar caminho seguro sem abrir DELETE.

## O que a leitura em dupla do código mostrou (23/dez ~17h10) e como fica
Relatórios: scratchpad `recon-mural-perm-batedor.md` e `recon-mural-perm-conferente.md` (as duas buscas batem).
- `_seg_exige_pagina` confere só EDITAR (OU entre chaves; admin/super admin passam; sem linha nem papel = bloqueado; herda de `papel_permissoes` via `_perm_efetiva`). Ver = `user_can_view` (como `peca_teste_modelo`). Chave nova sem linha nenhuma = fechada para todos, menos admin: é exatamente o "começa fechado" do dono, sem backfill.
- 14 wrappers `mural_*` conferem `criacao_planejamento` (`mural_decidir_troca` confere a seção de aprovar). Trocam para as chaves novas (Editar do Mural ou a seção da ação).
- **Ver no servidor (decisão minha):** hoje as 6 tabelas `mural_*` deixam qualquer usuário da loja ler pela API. Como o dono quer o Mural FECHADO, as policies de SELECT passam a exigir `user_can_view('criacao_mural')` (admin passa). Conferir antes quem mais lê essas tabelas (Auditoria, Planejamento) para não quebrar.
- **Seções liga/desliga:** `SectionDef` ganha `soEdicao` (hoje só a página tem), para as 5 opções mostrarem um botão único.
- **Menu:** o Mural continua em `LINKS_EXTRAS` (com o bloqueio de celular), só troca a chave para `criacao_mural`; não entra em `PAGE_URLS` (senão aparece 2× no menu).
- **Manual:** a página nova vira tela do Manual sozinha (`estrutura.ts`) — resolve o PARK "Mural sem item no menu do Manual".
- **Virar card** (core DEFINER) pode aceitar a opção Vagas sem abrir porta. **Duplicar NÃO:** é feito pela tela com INSERT direto em `modelos`, guardado pelo gatilho `fn_seg_pagina_modelos` (mesmo ramo do DELETE). Aceitar o Mural ali deixaria todo editor do Mural criar e APAGAR card pela API. **Pergunta ao dono** (muda a decisão 5).
- Testes que mudam: `mural-troca-tela`, `cadastro-exige-peca-teste`, `preco-permissao`, `mural-nav`, `mural-aprovacoes` + `mural-helpers.ts` e 7 suítes de integração. `docs/regras/mural.md` está no teto de 8 KB: a parte de permissão vai enxuta ou para `modulos-e-papeis.md`.

## Fora do escopo
- Mudar quem aprova (continua valendo "quem pediu pode aprovar o próprio").
- Permissão por coleção ou por loja de destino.
- Qualquer outra tela além do Mural e da tela de permissões.

## Caminhos considerados
- **A (escolhida pelo dono):** página própria + 5 opções. Fácil de achar e separa Ver de Editar.
- **B:** mais seções dentro do Planejamento de Produto. Mais rápida, mas continua escondida e sem separar Ver de Editar.

## Entrega
Construção → revisão do banco (Opus) e das telas (Sonnet) → prévia 5190 para o dono conferir → deploy pequeno próprio (69º), **antes** dos campos obrigatórios do Deploy E, com liberação do dono.
