# LM Study Hub — base V2

> Registro histórico da refatoração alpha.1/alpha.2. As versões, contagens de testes
> e etapas futuras descritas abaixo retratam aquela entrega. Exercícios, avaliações,
> revisão espaçada, painel, importador e a Fase 1 de IA já estão implementados na
> base atual. Consulte [README](../README.md), [CatStudy AI](CATSTUDY-AI.md) e
> [estabilização](ESTABILIZACAO.md) para o estado vigente. Não reutilize a numeração
> de migrações proposta neste registro; as migrações publicadas chegam à 007.

Versão atual: **2.0.0-alpha.2**. Currículo e plano de ensino implementado sobre a base modular alpha.1. A biblioteca V1 continua operacional. O contrato, esquema e comportamento do novo módulo estão em [CURRICULUM.md](CURRICULUM.md).

## Diagnóstico da V1

Inspeção realizada antes das alterações: código completo do servidor e frontend, testes, configurações TypeScript/Vite, manifests, pacotes/workspaces, documentação e arquivos Docker. Não foram lidos conteúdos privados do banco ou credenciais do `.env`.

| Área         | Estrutura anterior                      | Diagnóstico                                                                                                                        |
| ------------ | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| HTTP         | `server/src/index.ts`                   | Inicialização, middleware, SQL, validação e arquivos no mesmo arquivo; difícil testar sem abrir servidor                           |
| Persistência | `server/src/db.ts`                      | Conexão global, criação de esquema, hashes, sessões, páginas e seed acoplados; sem histórico de migrações                          |
| Segurança    | Cookie `lmsh_session`                   | Scrypt com salt; token aleatório com hash SHA-256; validade de 14 dias; HttpOnly e SameSite Strict; origem verificada nas mutações |
| Conta        | Setup único                             | Uma conta criada no primeiro acesso; login com limitação de tentativas em memória                                                  |
| Notas        | `users`, `sessions`, `pages`, `uploads` | UUIDs TEXT; hierarquia por `parent_id`; conteúdo Tiptap JSON, texto de busca e tags JSON; filtros por usuário                      |
| SQLite       | better-sqlite3                          | WAL, foreign keys e busy timeout; adequado ao uso pessoal self-hosted                                                              |
| Imagens      | Disco e tabela `uploads`                | Arquivos locais até 5 MB; assinatura validada; leitura autenticada                                                                 |
| Interface    | `App.tsx`                               | Login, árvore, dashboard, estado de notas, autosave e configurações juntos                                                         |
| Editor       | `EditorPane.tsx`                        | Tiptap separado; conteúdo JSON, toolbar, upload e colagem de imagens                                                               |
| Transporte   | `api.ts`                                | Fetch same-origin, upload e download; tipos misturados ao cliente HTTP                                                             |
| Recuperação  | JSON versão 1 e Markdown                | Backup aditivo com remapeamento de IDs; imagens base64; não é snapshot de conta/sessões                                            |
| Testes       | `content.test.ts`                       | Três testes de sanitização, Markdown/busca e tags; sem regressão da API ou migração                                                |

Limitações ainda existentes: busca carrega notas e filtra em memória; backup carrega JSON e imagens em memória; não há histórico de versões nem colaboração; tentativas de login não persistem entre reinícios. O estado/autosave e o dashboard completo ainda são coordenados por `App.tsx`. Não houve auditoria completa de segurança nem teste visual de navegador nesta etapa.

## Arquitetura implementada

Fluxo: **rota HTTP → serviço → repositório → SQLite/disco**. Validações independentes cuidam de credenciais, hierarquia, envelope de backup e assinaturas de imagem. `content.ts` mantém a sanitização e conversão de documentos existentes.

```text
server/src/
  index.ts                       # somente inicialização HTTP
  app.ts                         # createApp(), composição de rotas e estáticos
  config.ts                      # .env, diretórios e configuração
  version.ts                     # versão reportada pela API
  db.ts                          # fachada de compatibilidade dos exports V1
  content.ts                     # validação de rich text e Markdown
  http/
    types.ts                     # contexto autenticado Hono
    middleware.ts                # sessão, origem e cabeçalhos
    errors.ts                    # erros de domínio com status HTTP
  persistence/
    connection.ts                # conexão SQLite e pragmas
    migrate.ts                   # comando de migração
    migrations/
      types.ts
      index.ts                   # executor e histórico transacional
      001-v1.ts                  # baseline aditiva do esquema V1
      002-curriculum.ts          # tabelas, restrições e áreas iniciais
  modules/
    auth/                        # routes, service, repository, validation,
                                 # passwords e nome do cookie
    library/                     # routes, service, repository, validation
    uploads/                     # routes, service, repository, validation
    backup/                      # routes, service, repository, validation
    curriculum/                  # árvore, aulas, tópicos, links, progresso e backup
  app.test.ts                    # regressão de contratos HTTP com dados isolados
  migrations.test.ts             # adoção, idempotência e rollback
  content.test.ts                # testes originais
web/src/
  App.tsx                        # composição e coordenação da biblioteca
  EditorPane.tsx                 # editor V1 preservado
  api.ts                         # transporte; reexporta tipos para compatibilidade
  types.ts                       # contratos existentes do cliente
  components/Logo.tsx
  features/
    auth/Login.tsx
    library/PageTree.tsx
    library/presentation.ts
    dashboard/StatCard.tsx
    curriculum/                  # workspace, árvore, formulários, editor e estilos
```

Os novos módulos devem seguir `modules/<domínio>/{routes,service,repository,validation,types}.ts` no servidor e `features/<domínio>/` no cliente, criando apenas arquivos que tenham responsabilidade concreta. Serviços não recebem o contexto Hono; rotas não executam SQL. O módulo backup usa os repositórios de biblioteca/imagens e uma transação própria para restauração.

`createApp()` não abre portas. A conexão ainda é única por processo, aberta pelos repositórios; testes definem `DATA_DIR` antes de importar a aplicação. Uma futura injeção de conexão poderá permitir múltiplas instâncias no mesmo processo, se houver necessidade. Não foram adicionadas dependências nem funcionalidades de IA.

## Contratos HTTP preservados

| Rotas em `/api`                                  | Acesso e finalidade                                       |
| ------------------------------------------------ | --------------------------------------------------------- |
| `GET /health`, `GET /auth/status`                | Públicas; saúde/versão e estado do primeiro acesso        |
| `POST /auth/setup`, `POST /auth/login`           | Públicas, com validação de origem                         |
| `POST /auth/logout`, `GET /me`                   | Sessão atual                                              |
| `GET/POST /pages`, `GET/PATCH/DELETE /pages/:id` | Biblioteca, busca por `search`/`tag`, edição e hierarquia |
| `GET /tags`, `GET /stats`                        | Etiquetas e estatísticas existentes                       |
| `POST /uploads`, `GET /uploads/:id`              | Imagens autenticadas                                      |
| `GET /pages/:id/markdown`                        | Exportação individual                                     |
| `GET /backup`, `POST /backup/import`             | JSON V1 e restauração aditiva                             |

Payloads e nomes de campos existentes foram mantidos. Corpo inválido na criação de página agora recebe 400. Rotas API desconhecidas retornam JSON 404 antes do fallback da SPA. A raiz dos arquivos estáticos é absoluta, dispensando `process.chdir()` e mantendo execução pela raiz, workspace, Windows e Linux.

## Migrações e preservação de dados

1. `001-v1` reproduz os `CREATE TABLE/INDEX IF NOT EXISTS` da V1. Não altera nem elimina linhas ou tabelas existentes.
2. `schema_migrations(version, name, applied_at)` registra as execuções. Um banco V1 sem histórico é adotado; banco novo recebe o mesmo esquema.
3. Migrações são ordenadas e executadas em transação `BEGIN IMMEDIATE`. Esquema e histórico são confirmados juntos; falhas impedem a inicialização. Uma segunda execução não reaplica etapas.
4. Histórico com lacunas, nomes divergentes ou versões desconhecidas é rejeitado. Não há downgrade automático. Migrações publicadas são imutáveis; toda alteração posterior exige um novo número.
5. A aplicação aplica pendências ao abrir a conexão. `npm run db:migrate` permite executá-las explicitamente sem iniciar HTTP.
6. O histórico valida número/nome, sem checksum SQL. A baseline assume o esquema oficial V1; não tenta reparar bancos alterados manualmente.

Antes de migrar dados reais, encerre todos os processos que escrevem no banco e copie **todo o diretório configurado em `DATA_DIR`**, incluindo imagens e possíveis arquivos WAL/SHM. Para recuperar: pare o aplicativo, restaure a cópia integral e use a versão de código correspondente. Não remova a tabela de histórico nem faça rollback destrutivo de migrações.

O JSON de backup agora é `version: 2`, incluindo currículo e vínculos. A importação aceita versões 1 e 2. A migração 002 é aditiva e não modifica tabelas da V1. Veja [o esquema e as regras de restauração](CURRICULUM.md). O snapshot integral de `data/` continua sendo a recuperação de SQLite, usuários, sessões e imagens.

## Plano incremental dos módulos V2

**002 está implementada** com a hierarquia completa, conteúdo, progresso e vínculos. O modelo final usa uma entidade normalizada para os campos comuns e tabelas de extensão, conforme [CURRICULUM.md](CURRICULUM.md). As etapas abaixo de exercícios, avaliações e revisões continuam propostas; os números futuros serão definidos na implementação, sem modificar migrações publicadas.

| Etapa                                    | Modelo e responsabilidades propostas                                                                   | Critério de aceite                                                                                         |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| 002 — Currículo (implementado)           | `curriculum_items`, aulas, tópicos, tags, vínculos e inicialização                                     | CRUD, árvore, progresso, propriedade, backup V2 e testes implementados                                     |
| Conteúdo/progresso (implementado em 002) | Aulas com conteúdo próprio e notas vinculadas; progresso derivado de tópicos                           | Editor V1 reutilizado, vínculos independentes e notas preservadas                                          |
| 004 — Exercícios/correções               | `exercises`, `exercise_attempts`, `corrections`; enunciado, tipo, resposta, gabarito e feedback manual | Guardar tentativas imutáveis e correções datadas; validar formatos; testar cálculo e restauração           |
| 005 — Avaliações                         | `assessments`, `assessment_items`, `assessment_attempts`, respostas por item                           | Congelar enunciados e pesos da tentativa; pontuação determinística; manter histórico após editar exercício |
| 006 — Revisões                           | `review_items`, `review_events`; próxima revisão, resultado e histórico                                | Agenda por data, conclusão explícita, política documentada e testada; sem IA                               |
| 007 — Dashboard educacional              | Consultas de progresso, desempenho e revisões; índices adicionais conforme consultas reais             | Mostrar apenas métricas calculadas de dados persistidos; vazios e erros explícitos                         |

Regras de modelagem para essas etapas:

- Notas V1 continuam como conteúdo livre. Não usar títulos ou tags para inferir disciplinas e mover dados automaticamente.
- Relações novas devem garantir o mesmo proprietário: chaves estrangeiras compostas `(id,user_id)` com restrição UNIQUE no pai quando necessário, além de autorização no serviço.
- Relações com tabelas V1 precisam validar propriedade no serviço e prever migração aditiva apropriada para a restrição escolhida. Não reconstruir `pages` nesta etapa.
- `NOT NULL`, `CHECK` para estados/posições/pontuações e índices por proprietário, pai e vencimento conforme o módulo. Definir semântica de exclusão explicitamente; histórico de tentativas e avaliações deve ser preservado, preferindo arquivamento.
- Conteúdo rico passa por `normalizeDoc`; respostas e gabaritos têm validação própria, com limites de tamanho. Não tratar toda resposta como documento Tiptap.
- Datas de eventos usam UTC ISO; revisões por dia exigem política explícita de fuso do usuário.
- Backup JSON V2 implementado com importação V1/V2 e remapeamento de IDs/vínculos. Novos domínios precisam estender esse contrato e os testes de restauração.

O domínio de catálogo/aprendizagem já existe em `modules/curriculum` e `features/curriculum`. Pastas futuras de exercícios, avaliações, revisões e dashboard serão criadas quando houver implementação concreta.

## Validação e limites desta entrega

Ambiente validado: Windows, Node.js 24.18.1, npm 11.16.0. O projeto usa APIs de Node, caminhos resolvidos e scripts npm sem comandos exclusivos de Unix. Node 22.12+ é o mínimo configurado; a execução em Linux/Node 22 e a imagem Docker ainda precisam de validação própria.

Foram executados typecheck, build, 22 testes de conteúdo/API/migrações, auditoria npm e um teste real de navegador desktop/celular. A suíte usa SQLite/arquivos temporários. O teste de navegador também usa conta temporária e inclui editor, vínculo, status/progresso, ordem, duplicação, busca e temas. Nenhuma migração foi aplicada ao banco pessoal durante esses testes. O bundle principal do editor ainda produz aviso de tamanho; o currículo é carregado sob demanda. Linux e Docker ainda precisam de validação própria.

Comandos PowerShell e cópia de segurança estão em [VALIDATION.md](VALIDATION.md). Relação de arquivos em [CHANGELOG-V2.md](CHANGELOG-V2.md).
