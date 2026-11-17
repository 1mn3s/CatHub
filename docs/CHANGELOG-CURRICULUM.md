# Arquivos — currículo alpha.2

## Adicionados

- `server/src/persistence/migrations/002-curriculum.ts`: esquema aditivo, restrições e áreas iniciais para contas existentes.
- `server/src/modules/curriculum/{types,validation,repository,service,routes}.ts`: contratos, API autenticada, hierarquia, CRUD, cópia, ordem e progresso.
- `server/src/modules/curriculum/default-areas.ts`: 18 áreas e marcador de inicialização por conta.
- `server/src/modules/curriculum/backup.ts`: exportação e restauração com remapeamento de vínculos.
- `server/src/curriculum.test.ts`: nove cenários de integração do módulo.
- `web/src/features/curriculum/{types.ts,CurriculumWorkspace.tsx,CurriculumTree.tsx,CurriculumEditor.tsx,ItemDialog.tsx,curriculum.css}`: interface completa, reutilizando o editor V1.
- `scripts/verify-curriculum.mjs`: navegador com instância temporária e capturas desktop/celular.
- `docs/CURRICULUM.md`, `docs/CHANGELOG-CURRICULUM.md`: manual, esquema, API, migração e relatório.

## Atualizados

- `server/src/app.ts`: registra as rotas do módulo atrás do middleware de autenticação existente.
- `server/src/modules/auth/service.ts`: semeia áreas para contas novas na mesma transação do setup.
- `server/src/persistence/migrations/index.ts`: registra a migração 002.
- `server/src/modules/backup/{service,repository,validation}.ts`: JSON V2, importação V1/V2 e transação conjunta.
- `server/src/{app,migrations}.test.ts`: contratos atualizados e preservação da V1/seed único.
- `server/src/version.ts`, manifests dos três workspaces e `package-lock.json`: versão `2.0.0-alpha.2`; Playwright de desenvolvimento e comando `test:browser`.
- `web/src/App.tsx`: entrada no currículo, carregamento sob demanda e descrição/resultado do backup.
- `.gitignore`, `.dockerignore`: capturas de verificação excluídas.
- `README.md`, `AMBIENTE.md`, `docs/{ARCHITECTURE-V2,VALIDATION,CHANGELOG-V2}.md`: estado atual e referências ao currículo.

Nenhuma tabela V1 foi apagada ou reconstruída. `EditorPane.tsx`, `content.ts`, autenticação por cookie e arquivos de imagens continuam sendo reutilizados.
