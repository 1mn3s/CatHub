# LM Study Hub · V2 alpha

**Planejamento de estudos — Fase 1:** home Study Planner com lista/Kanban,
criação por título, colunas configuráveis e status separado de domínio.
Veja o [diagnóstico e plano incremental](docs/STUDY-PLANNER-AUDIT.md) e a
[entrega, testes e limites da Fase 1](docs/STUDY-PLANNER-PHASE-1.md).

**CatHub Biblioteca e Aprendizagem 2.0:** biblioteca dinâmica com pastas,
grade/lista e importação; painel Hybrid com sessões locais, Pomodoro, heatmap,
gráficos e widgets personalizáveis. Consulte [uso, armazenamento, backups e testes](docs/LIBRARY-LEARNING-2.md).

**CatHub — Editor Full Workspace:** editor em largura total por padrão, modos
Leitura/Foco, fonte de 14–28px, abas, status compacto e extensões Tiptap com
prévia local. Consulte [implementação, limites e testes](docs/EDITOR-FULL-WORKSPACE.md).

Uma plataforma **self-hosted**, privada e pessoal para notas de estudo, páginas em árvore, editor rico, imagens e exportação. Inspirada em Notion/Trilium, construída com **React + TypeScript + Vite**, **Tiptap**, **Hono + Node.js** e **SQLite**.

**Evolução CatHub local-first:** auditoria e início da Fase 1 em
`feat/local-first-workspace`. Etiquetas retiradas da interface com dados legados
preservados, IA acessível pelas configurações, editor sem contorno retangular,
favoritos e painéis redimensionáveis. Ctrl+P abre a busca; o explorador pode ser
recolhido e os detalhes começam fechados. Consulte a
[auditoria, arquitetura e evidências](docs/LOCAL-FIRST-WORKSPACE.md).
O acompanhamento novo persiste em arquivos JSON/JSONL. A migração integral dos
documentos para arquivos e o desktop autônomo continuam planejados.

Interface atual: **Biblioteca como home**, menu lateral compartilhado entre Biblioteca,
Plano de ensino e Painel, temas claro/escuro, atalhos documentados no menu e editor
carregado sob demanda. As mudanças, testes e limitações estão em
[Refinamento de UI/UX](docs/UI-UX-2026-11-17.md); URLs diretas estão somente
[planejadas](docs/NAVEGACAO-URLS.md).

**CatStudy AI — Fase 1:** painel opcional com OFF por padrão, Ollama em endpoint
aprovado, streaming/cancelamento e prévia de ações sobre seleção. BROWSER e
EXTERNAL continuam indisponíveis. Veja [configuração, privacidade e limites de
validação](docs/CATSTUDY-AI.md) e o [plano da Fase 2](docs/CATSTUDY-AI-FASE-2.md).
O backup principal permanece V6; preferências/histórico de IA usam exportação separada.

**Gerenciador de modelos — Etapa B:** disponível em Configurações → IA · Modelos,
com catálogo revisado, download confirmado, progresso/cancelamento, modelo padrão
e exclusão confirmada. Veja [funcionalidades, testes e limites](docs/MODELOS-OLLAMA.md).

> Estado: **2.0.0-alpha.6 — Importador de currículo CSV**. Biblioteca V1 preservada. Hierarquia de áreas, disciplinas, cursos/trilhas, módulos, aulas e tópicos/atividades com edição rica, progresso e backup V2. Exercícios e correções já estão disponíveis; avaliações e revisão espaçada também estão disponíveis. Veja [manual e API](docs/ASSESSMENTS.md). Veja [manual e API do currículo](docs/CURRICULUM.md), [arquitetura V2](docs/ARCHITECTURE-V2.md) e [validação PowerShell](docs/VALIDATION.md).

## Recursos implementados

- **Importador de currículo:** CSV UTF-8 da MATRIZ DE ENSINO, prévia, validação, IDs externos, proteção de alterações locais, transação e exportações CSV/JSON. [Manual e mapeamento](docs/CURRICULUM-IMPORT.md).

- **Dashboard:** indicadores e seis gráficos a partir do SQLite, estudos do dia, agenda de revisões, metas mensais, horas registradas, prioridades e registros de projetos/certificações. Acessível pelo menu; a Biblioteca permanece como home. [Metodologia e API](docs/DASHBOARD.md).

- **Avaliações e revisão espaçada:** simulados, snapshots, prazo opcional, notas objetivas/manuais, histórico e revisão D+1/7/30/90 configurável. [Manual](docs/ASSESSMENTS.md).

- **Exercícios e correções:** sete tipos, tentativas com revisões preservadas, avaliação objetiva ou manual, biblioteca de erros e backup V3. [Manual e API](docs/EXERCISES.md).

- **Currículo e plano de ensino:** 18 áreas iniciais; CRUD de seis níveis; tópicos e atividades com cinco status; prioridades, dificuldades, tags e carga horária; duplicação recursiva, mudança de pai/ordem, busca/filtros e progresso; aulas com Tiptap e vínculo com notas. Acesse pelo menu lateral.

- **Acesso local:** apenas uma senha, sem usuário ou cadastro. Senha padrão: `catstudy`; altere com `CATSTUDY_LOCAL_PASSWORD` no `.env`. O perfil interno preserva a biblioteca existente.
- **Sessão:** o desbloqueio é lembrado neste navegador por até 14 dias; “Bloquear biblioteca” encerra a sessão. O modo com conta continua disponível por configuração explícita `CATSTUDY_MODE=AUTHENTICATED`.
- **Biblioteca de páginas:** títulos, páginas e subpáginas, ordenação por destaque e nome, etiquetas, fixação e pesquisa por títulos/conteúdo/tags.
- **Editor Tiptap:** títulos, negrito, itálico, sublinhado, listas, citações, links, trechos de código, blocos de código, divisórias e imagens.
- **Imagens protegidas:** PNG/JPEG/GIF/WEBP de até 5 MB, armazenadas no disco e servidas apenas ao usuário autenticado. É possível inserir pela barra ou colar uma imagem da área de transferência.
- **Salvamento automático:** alterações são agrupadas após cerca de 750 ms, enviadas ao servidor e salvas em SQLite. A interface avisa quando há falha; as requisições por página são serializadas.
- **Exportar/Importar:** página individual em Markdown; biblioteca, currículo e exercícios em JSON V6 com anexos base64 (importa V1–V6), com importação por adição. Limite de 40 MB de imagens para exportação JSON.
- **Estatísticas:** número de páginas, etiquetas, páginas modificadas na semana e imagens anexadas.
- **Tema escuro/claro e layout responsivo:** desktop, notebook e celular.
- **Páginas iniciais:** Bem-vindo, Programação, Infraestrutura, Redes, IoT, Português, Matemática, Inglês, Alemão, Japonês, Certificações.

## Requisitos

Para uso somente neste computador, com apenas uma senha: `npm run backup:local`,
`npm run build` e `npm run start:local`. Abra `http://127.0.0.1:8787`.
O modo padrão PERSONAL_PASSWORD preserva o proprietário existente e recusa acesso de rede. Use `CATSTUDY_MODE=PERSONAL_LOCAL` para abrir diretamente, sem senha.
Veja [configuração, segurança e relatório da Etapa A](docs/PERSONAL-LOCAL.md).

- **Node.js 22.12+** e npm 10+, ou Docker com Docker Compose.
- Aproximadamente 1 GB livre para projeto + dependências + seus arquivos; o consumo efetivo depende dos anexos e logs.
- Para acesso remoto, recomendamos proxy reverso HTTPS com autenticação e atualizações periódicas.

## Desenvolvimento no Linux, Windows ou WSL

No terminal, dentro da pasta extraída:

```bash
npm ci
cp .env.example .env
npm run dev
```

No Windows/PowerShell, copie `.env.example` para `.env` com o Explorer ou `Copy-Item .env.example .env`.

Acesse **http://localhost:5173** e digite a senha padrão **`catstudy`**. Não há cadastro nem nome de usuário no modo local padrão. O backend funciona em `http://127.0.0.1:8787` e o Vite encaminha `/api` até ele. **No desenvolvimento, use a origem configurada em `PUBLIC_ORIGIN`**, que no exemplo é `http://localhost:5173`.

Testes e build, após instalar dependências:

```bash
npm run typecheck
npm test
npm run build
```

Para executar o build diretamente, ajuste `.env` para `PUBLIC_ORIGIN=http://localhost:8787` e:

```bash
npm run build
npm start
```

Acesse **http://localhost:8787**.

### Estrutura

A API está dividida em `http/`, `persistence/` e `modules/{auth,library,uploads,backup,curriculum}/`. O frontend começa a separar componentes em `components/` e `features/`. O editor, os contratos das notas e os arquivos locais continuam compatíveis com a V1. A árvore completa e a proposta de módulos educacionais estão em [ARCHITECTURE-V2.md](docs/ARCHITECTURE-V2.md).

Antes do primeiro uso da nova versão, pare o aplicativo e faça uma cópia integral do diretório `DATA_DIR`. As migrações são aplicadas ao iniciar o servidor ou pelo comando `npm run db:migrate`. A primeira registra o esquema existente sem alterar suas linhas. A migração 002 cria somente tabelas novas do currículo e semeia áreas por conta. O JSON de backup agora usa a versão 6 e importa os formatos anteriores. Veja [os comandos de backup e migração](docs/VALIDATION.md).

## Docker / homelab

Copie o projeto para seu servidor e execute, depois de configurar as variáveis:

```bash
cp .env.example .env
# Para acessar pelo próprio servidor, mude PUBLIC_ORIGIN para http://localhost:8787
# Para produção: use domínio HTTPS e COOKIE_SECURE=true.
docker compose up -d --build
```

O Compose padrão publica a porta `8787` **somente no loopback** (`127.0.0.1`), uma configuração intencionalmente conservadora.

### Acesso por proxy reverso (recomendado)

Para hospedar no homelab com Nginx Proxy Manager, Caddy ou outro proxy HTTPS:

1. Configure um domínio ou subdomínio com TLS.
2. No `.env`, defina `PUBLIC_ORIGIN=https://seu-dominio.example` e `COOKIE_SECURE=true`.
3. No Compose, defina `BIND_ADDRESS=127.0.0.1` se proxy e container compartilham o host; se estiverem em hosts diferentes, organize uma rede privada dedicada com firewall em vez de expor indiscriminadamente.
4. Encaminhe o proxy para a porta interna `8787`, mantenha cabeçalho `Host`, e ajuste o tamanho máximo de upload para permitir pelo menos 6 MB.
5. Faça `docker compose up -d --build` após alterações.

**Atenção:** HTTP simples em rede não confiável expõe credenciais e cookies ao tráfego. Não abra essa aplicação na internet antes de configurar HTTPS, políticas de firewall, backup e testes de segurança. A autenticação implementada é adequada como começo de uma ferramenta pessoal, mas não foi auditada.

## Galaxy A21s / Android

A melhor configuração inicial é usar o celular como **cliente web**: basta abrir o endereço seguro do seu servidor pelo navegador. Há um manifesto para instalação como aplicativo web, mas **sincronização offline e service worker ainda não fazem parte da V1**.

A API Node.js também pode ser experimentada pelo Termux, mas a dependência nativa `better-sqlite3` precisa ser compilada para o Android, e o sistema pode suspender processos. **Não é um alvo de instalação oficialmente testado nesta V1**.

## E se eu quiser usar na Vercel?

Este repositório entrega a versão **self-hosted** com SQLite e armazenamento em disco. A interface React pode ser hospedada na Vercel, mas a API SQLite + imagens locais não deve ser usada diretamente em Functions sem adaptar o armazenamento. Uma versão cloud precisará de banco remoto persistente (ex.: PostgreSQL ou libSQL remoto), armazenamento de imagens em objeto, rotas serverless apropriadas e validação de autenticação/sessões.

**Não publique esta versão como se os dados fossem persistentes na Vercel.**

## Backup e recuperação

### Interface

No menu de Configurações, clique **Exportar backup**. Para conjuntos de até 40 MB de imagens, o JSON contém páginas, currículo, hierarquia, tags, vínculos e imagens. Para restaurar, use **Importar backup**; a importação **adiciona** páginas e pode gerar duplicações, não substitui o conteúdo existente.

### Backup de verdade no homelab

Pare o serviço para obter uma cópia consistente de SQLite e dos arquivos associados:

```bash
docker compose down
tar -czf lm-study-backup-$(date +%F).tar.gz data/
docker compose up -d
```

Guarde cópias criptografadas em outro dispositivo. O diretório `data/` contém a senha hash, sessões, notas e imagens: trate como dado sensível. **Não envie `data/` para GitHub.**

## API resumida

| Método e rota                               | Finalidade                                                  |
| ------------------------------------------- | ----------------------------------------------------------- |
| `GET /api/auth/status`                      | Verifica se há conta e login                                |
| `POST /api/auth/setup`                      | Configura usuário único no primeiro acesso                  |
| `POST /api/auth/login` / `/api/auth/logout` | Sessão                                                      |
| `GET /api/pages`                            | Lista e busca páginas (`search`, `tag`)                     |
| `GET /api/pages/:id`                        | Obtém nota completa                                         |
| `POST /api/pages`                           | Cria nota                                                   |
| `PATCH /api/pages/:id`                      | Edita título, conteúdo, tags, árvore e destaque             |
| `DELETE /api/pages/:id`                     | Exclui nota; move filhas diretamente vinculadas para a raiz |
| `POST /api/uploads`                         | Faz upload de imagem                                        |
| `GET /api/uploads/:id`                      | Serve imagem com autenticação                               |
| `GET /api/backup`                           | Exporta arquivo JSON completo                               |
| `POST /api/backup/import`                   | Importa páginas e imagens sem apagar as existentes          |
| `GET /api/pages/:id/markdown`               | Exporta uma página em `.md`                                 |
| `GET /api/stats`                            | Estatísticas da biblioteca                                  |
| `/api/curriculum/items`                     | Currículo: [contratos completos](docs/CURRICULUM.md)        |

## Limitações atuais

- Não é um clone integral de Notion nem Trilium. Não inclui blocos com arrastar-e-soltar, backlinks, Kanban, histórico de versões, comentários colaborativos, banco de dados de Notion ou colaboração multiusuário.
- Exercícios, correções, avaliações e revisão espaçada já estão implementados. Questões abertas exigem correção manual; sugestões de correção por IA ainda pertencem à Fase 2 planejada.
- Uploads de imagens não são excluídos automaticamente quando uma imagem é retirada de uma nota. Uma futura limpeza de arquivos órfãos será útil.
- Markdown de páginas com imagens contém URLs internas `/api/uploads/...`; para transferência completa use backup JSON ou a pasta `data/`.
- Não há sync offline nem aplicativo Android nativo.
- Busca é por texto, não semântica por IA.
- O importador da matriz está disponível por CSV UTF-8; não abre arquivos XLSX diretamente.
- URLs diretas, FTS5/RAG, embeddings e modelos no navegador continuam planejados. A IA local exige Ollama configurado pelo operador; testes automatizados usam um servidor compatível simulado.
- A validação inclui typecheck, build, 52 testes de servidor, quatro testes de fila/contexto do frontend e navegador desktop/celular no Windows, incluindo PERSONAL_LOCAL e gerenciador de modelos. Linux/Node 22 e Docker ainda precisam de validação própria.

## Próximas etapas recomendadas

1. Validar a base V2 na sua máquina: `npm ci`, `npm run typecheck`, `npm test`, `npm run build`; conferir os fluxos visuais da biblioteca.
2. Subir no homelab em ambiente privado, configurar backup e HTTPS.
3. Validar um Ollama real no hardware escolhido antes de iniciar a [Fase 2 de IA](docs/CATSTUDY-AI-FASE-2.md).
4. Adicionar offline-first no navegador e sincronização entre dispositivos, com tratamento de conflitos.

Veja a [revisão de estabilidade e pendências](docs/ESTABILIZACAO.md) para as correções
mais recentes de salvamento, navegação, exportação e interface de IA.

## Licença

MIT. Código fornecido para uso e adaptação pessoal. Licenças das bibliotecas utilizadas permanecem independentes.
