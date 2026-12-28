# SideAgent - Regras do projeto

## Fluxo de branches

1. **`dev`** - toda nova funcionalidade e correcao e desenvolvida aqui. Nenhuma alteracao e
   commitada direto em `master`.
2. **`release/x.x.x`** - quando `dev` estiver validada (funcionando no Chrome), cria-se a
   branch de release a partir de `dev` com o numero da versao (ex.: `release/0.2.0`). Ajustes
   finis de release (versao no manifest, docs) acontecem so nessa branch.
3. **`master`** - a release so entra em `master` apos validacao final. `master` reflete sempre
   o ultimo estado estavel e publicavel.

Na pratica:

- Comecar qualquer trabalho a partir de `dev` atualizada (`git checkout dev && git pull`).
- Ao concluir e validar o trabalho em `dev`, fazer push de `dev`.
- Para promover: `git checkout -b release/x.x.x dev` (ajustes de release) e depois
  `git checkout master && git merge release/x.x.x`.
- Bumps de versao no `manifest.json` acontecem na branch de release, nunca em `dev`.

## Commits

- Mensagens em pt-BR, sem emojis e sem rodape de atribricao (regra global do usuario).