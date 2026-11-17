# Relatório de arquivos — 2.0.0-alpha.1

Este documento registra a entrega inicial da base. Para a entrega atual alpha.2, veja [CHANGELOG-CURRICULUM.md](CHANGELOG-CURRICULUM.md) e [CURRICULUM.md](CURRICULUM.md).

## Modificados

| Arquivo                                                   | Alteração                                                                    |
| --------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `package.json`, `server/package.json`, `web/package.json` | Versão alpha; comando de migração; Node mínimo 22.12                         |
| `package-lock.json`                                       | Metadados dos workspaces sincronizados; sem nova dependência                 |
| `server/src/index.ts`                                     | Inicialização HTTP delega a `createApp()`                                    |
| `server/src/db.ts`                                        | Fachada que preserva exports antigos; responsabilidades movidas para módulos |
| `web/src/App.tsx`                                         | Usa componentes extraídos; identificação V2 alpha                            |
| `web/src/api.ts`                                          | Tipos extraídos e reexportados; transporte preservado                        |
| `README.md`, `AMBIENTE.md`                                | Estado atual e instruções da base V2                                         |
| `.gitignore`, `.dockerignore`                             | Exclusão de cópias locais `data-backup-*`                                    |

## Adicionados

- `server/src/app.ts`, `config.ts`, `version.ts`: composição da aplicação e configuração.
- `server/src/http/{types,middleware,errors}.ts`: contexto, proteção HTTP e erros de domínio.
- `server/src/persistence/{connection,migrate}.ts`: conexão e comando de migração.
- `server/src/persistence/migrations/{types,index,001-v1}.ts`: contrato, executor e baseline.
- `server/src/modules/auth/{routes,service,repository,validation,passwords,session}.ts`: autenticação existente separada em camadas.
- `server/src/modules/library/{routes,service,repository,validation}.ts`: páginas, hierarquia, busca, tags, estatísticas e Markdown.
- `server/src/modules/uploads/{routes,service,repository,validation}.ts`: imagens protegidas e limpeza do arquivo se a inserção SQL falhar.
- `server/src/modules/backup/{routes,service,repository,validation}.ts`: backup V1 e restauração com transação.
- `server/src/{app,migrations}.test.ts`: regressão da API e das migrações.
- `web/src/types.ts`, `components/Logo.tsx`, `features/auth/Login.tsx`, `features/library/{PageTree.tsx,presentation.ts}`, `features/dashboard/StatCard.tsx`: contratos e componentes extraídos.
- `docs/{ARCHITECTURE-V2,VALIDATION,CHANGELOG-V2}.md`: diagnóstico, arquitetura, roadmap, migrações e verificação.

`content.ts`, seus testes originais, `EditorPane.tsx`, `styles.css`, recursos públicos e arquivos de implantação foram preservados nesta etapa, salvo exclusões de backup no contexto Docker. Nenhum arquivo de código foi excluído. Nenhuma tabela V1 foi removida ou reconstruída. Nenhum módulo educacional foi anunciado como pronto.
