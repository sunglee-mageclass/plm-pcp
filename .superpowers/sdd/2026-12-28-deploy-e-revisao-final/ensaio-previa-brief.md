# Ensaio do roteiro da prévia (no navegador) + setas na Explosão e na OC de Tecido

Worktree `/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/deploy-e`. Leia nesta pasta: `roteiro-previa-deploy-e.md` (o que o dono vai seguir) e `palco-previa-report.md` (os dados já criados).

Objetivo: o dono não pode tropeçar num roteiro quebrado. Você percorre o roteiro no navegador, ANTES dele, e acerta dados e texto.

## 1. Completar o palco das setas
- A loja "Loja Debugger 20261227-2101" (tenant `ca1b0a6f-1a51-496c-a349-9d98c154e579`) não tem OC de Tecido nem Explosão.
- Crie 1 OC de Tecido e 1 card com Explosão aberta, com o lápis ligado (ainda NÃO enviada ao corte), para o passo 6 do roteiro.
- Use as RPCs da tela como `authenticated` (claims do dbg-editor-a) ou a própria tela na 5199. Siga os helpers de `tests/integration/` como modelo.
- Só nesta loja. Só criar, nunca apagar. Nomes "PREVIA (e) …".

## 2. Ensaio no navegador
- Suba o Debugger com `"/Users/sunglee/PLM + Criação/debugger/servidor.sh" subir "/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/deploy-e"` (porta 5199; mesmo banco e mesmo código da prévia). No fim, `servidor.sh descer`.
- NUNCA toque em 5190, 5173 ou 5191.
- Usuários: os do palco em `debugger/palco/atual.json`. Não imprima senhas.
- O bloco "Campos obrigatórios da loja" exige super admin. Se nenhum usuário de teste for super admin, NÃO promova ninguém: confira esse bloco pelo código e pelo banco e diga isso.
- Percorra cada passo do roteiro: nomes de cards, colunas, botões e textos esperados batem?
- **Não gaste os cards de uso único que o dono vai usar.** São todos os do bloco 1 e qualquer card cujo passo grave algo que não volta. Para esses, faça a ação num card GÊMEO que você mesmo cria (nome "ENSAIO …") no mesmo estado, ou pare antes do Salvar.
- O que ver no Salvar da OC (preocupação 3 do palco): se o diálogo exige fornecedor ou datas, complete as OCs PRV-* para o dono não tropeçar.
- Prints em `ensaio-prints/` só dos passos que divergirem.

## 3. Acertar o roteiro
- Corrija o texto onde o ensaio divergiu: nome, botão, mensagem.
- Se a divergência parecer DEFEITO do sistema, e não do roteiro, NÃO conserte. Descreva com print em `ensaio-previa-report.md` e marque como possível defeito.
- Inclua o passo 6 com os dados novos.
- Mantenha o tamanho.

## Regras duras
- Banco SÓ na cópia local `postgresql://postgres:postgres@127.0.0.1:54422/postgres`. `/tmp/dburl.txt` PROIBIDO; `~/.sistrama/` nunca.
- Nada em `supabase/`, `src/` ou `tests/`. Não despache subagentes. Não mate processo que você não subiu.
- Commits: `git add -f -- <arqs> && git commit --only -m "docs(deploy-e): …" -- <arqs>`, rodapé `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Entregue
`ensaio-previa-report.md` com:
- passo a passo PASSOU/DIVERGIU;
- os possíveis defeitos;
- os dados criados (ids);
- o roteiro atualizado.

Para o coordenador: status, hash e preocupações.
