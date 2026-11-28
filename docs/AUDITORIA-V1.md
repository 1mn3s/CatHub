# Análise técnica do CatHub 1.0.0

Data: 28/11/2026. Base analisada: `55a34b7`, mais as correções desta consolidação na `main`.

## Escopo e conclusão

O fluxo central é biblioteca/editor → API autenticada ou estritamente local → SQLite e arquivos → resposta e atualização da interface. O sistema também oferece planejamento, aprendizagem, IA e integrações opcionais. A análise incluiu estrutura, contratos, persistência, migrações, isolamento, backup, navegação, dependências, empacotamento e publicação.

O núcleo web/local passou nas verificações automatizadas executadas. A V1 é uma base pessoal de estudos funcional; não representa uma certificação de todos os ambientes, segurança independente ou compatibilidade com qualquer modelo de IA. Linux e Android físico não foram executados nesta auditoria. A compilação dos instaladores é responsabilidade dos jobs da release, cujo resultado deve ser consultado no GitHub Actions.

## Arquitetura e persistência

| Camada | Implementação e análise |
| --- | --- |
| Interface | React 19, TypeScript e Vite; Tiptap; módulos em `web/src/features`; rotas por hash em `web/src/navigation/router.ts`. Biblioteca, plano, painel, chat, flashcards e grafo possuem rotas próprias. |
| API | Hono em `server/src/app.ts`; organização por routes/services/repositories; middleware central de autenticação, origem e limite de corpo; respostas de API sem cache por padrão. |
| Banco | SQLite via better-sqlite3; 19 migrações sequenciais, transacionais e com validação de identidade. Testes cobrem adoção de bancos legados e rollback em falhas. |
| Arquivos | Uploads no disco e acompanhamento local em `.cathub`; operações de escrita atômica e controle de concorrência possuem testes. Não há transação única entre banco e filesystem. |
| Desktop | Tauri extrai runtime Node + API + frontend + módulos nativos e inicia backend em loopback/porta dinâmica; encerra processo filho ao fechar. Usa `PERSONAL_LOCAL`. |
| Android | Kotlin/WebView com seletor de servidor, cookies e importação de arquivos. Depende de backend acessível; não executa SQLite/Node localmente. |
| Distribuição | Workflow multiplataforma, assets, manifesto e hashes; portal opcional consulta GitHub Releases. O verificador oferece download, sem aplicar atualizações automaticamente. |

## Análise por módulo

| Módulo | Fluxos e evidências |
| --- | --- |
| Acesso | Senha única no padrão local; modo sem senha restrito ao loopback; conta/sessão no modo AUTHENTICATED. Testes cobrem senha incorreta, cookies, logout, proprietário legado e proteção da API. |
| Biblioteca | CRUD, árvore, organização em lote, favoritos, metadados, importação, backlinks e busca FTS5. Testes de propriedade, ciclos, atomicidade de lotes, persistência e interface. |
| Editor | JSON Tiptap normalizado no servidor; autosave serializado; revisão, lixeira, tabelas, listas, blocos e prévias. Testes de sanitização, falha de gravação e navegação com edições pendentes. |
| Uploads | Validação de formato/conteúdo e acesso por proprietário; testes de anexação, referências, exportação/restauração e arquivos órfãos. |
| Currículo/Planner | Hierarquia, status, domínio, progresso, filtros, prioridades, lista/Kanban, colunas, estimativas e CSV. Testes de movimentos, duplicação, conflitos, isolamento, keyboard/drag e cinco resoluções. |
| Exercícios/Avaliações | Tentativas, revisões, correção objetiva/manual, snapshots, pontuação, prazos e revisão. Testes de histórico e integração com backup. |
| Flashcards | Cartões básicos/cloze, decks, agenda SM-2, estatísticas e exportação/importação. Testes de cálculo de intervalos, facilidade mínima, lapsos e API. |
| Painel/Aprendizagem | Sessões, Pomodoro, metas, tarefas, heatmap e gráficos; arquivos locais e agregações SQLite. Testes de pausa, concorrência, retomada, datas, ano bissexto, fusos e edição opt-in. |
| IA/Chat | Consentimento, OFF, endpoints locais aprovados, Ollama, compatibilidade OpenAI, streaming/cancelamento, conversas, perfis, fontes e contexto FTS5. API e navegador usam provedores simulados, incluindo erros e timeouts. |
| PDF/OCR/Visão | PDF.js e Tesseract no cliente; texto extraído pode ser salvo e pesquisado. Testes verificam armazenamento/FTS5 e payload de visão; não validam reconhecimento de todos os PDFs, imagens ou modelos reais. |
| Sync | Handshake, bearer temporário, pull/push, notas, imagens, tombstones, conflitos e vault cifrado. Teste real HTTP entre dois bancos isolados, com conflitos e AES-GCM. Escopo e privacidade limitados conforme abaixo. |
| Aparência/Navegação | Temas, cores, preferências e URLs por hash; testes de contraste, sanitização de preferências, parsing/formatting e navegação nos fluxos de navegador. |
| Atualizações | Comparação SemVer, configuração, classificação de assets, preferência de plataforma e fallback portal/GitHub cobertos por testes simulados. |
| Backup | JSON V6 por adição e cópia local com verificação SQLite/hashes. JSON e cópia integral têm escopos diferentes; ver limites abaixo. |

## Evidências executadas

Todas as verificações funcionais usaram bancos/diretórios temporários. Os dados pessoais de `data/` não foram migrados, apagados ou enviados ao GitHub.

| Verificação | Resultado |
| --- | --- |
| Testes de servidor | 89 aprovados, incluindo subtestes; nenhum ignorado. |
| Testes de frontend | 14 aprovados. |
| Teste de release | 1 aprovado: versões estável/pré-release, npm, locks, Cargo, Tauri, servidor, Android e rejeição de entrada inválida. |
| Build de produção | Frontend e API aprovados, incluindo TypeScript; avisos de chunks grandes. |
| `cargo check --manifest-path src-tauri/Cargo.toml --locked` | Aprovado no Windows; não equivale a instalar/testar os binários de distribuição. |
| `npm audit --omit=dev` | Zero vulnerabilidades reportadas no momento da consulta; não é prova de ausência de vulnerabilidades. |
| actionlint | Workflow aprovado após correção; originalmente identificava contexto `secrets` inválido em `if`. |

Scripts de navegador aprovados individualmente ou pela suíte:

1. `verify-curriculum.mjs`: biblioteca, currículo, exercícios, avaliações, IA, temas e celular.
2. `verify-personal-local.mjs`: proprietário legado, home, modo sem login e IA desligada.
3. `verify-model-manager.mjs`: consentimento, detecção, download/cancelamento/retry, padrão, exclusão e foco.
4. `verify-local-workspace.mjs`: autosave, reload, tags legadas, foco e temas.
5. `verify-full-workspace.mjs`: cinco resoluções, abas, toolbar, fontes, leitura/foco e overflow.
6. `verify-editor-blocks.mjs`: tabelas, checklist, detalhes, código, LaTeX, Mermaid, gráficos, exportação e reload.
7. `verify-hybrid.mjs`: organização, importação, sessões, heatmap, tarefas, concorrência e comportamento offline dos fluxos cobertos.
8. `verify-planner.mjs`: título, lista/Kanban, status, colunas, filtros, reordenação e teclado.
9. `verify-local-access.mjs`: senha única, erro, APIs protegidas, persistência e bloqueio.
10. `verify-library-organization.mjs`: seleção, lotes, breadcrumbs, drag, destinos e celular.
11. `verify-chat-workspace.mjs`: conectar provedor simulado, anexar código, citar nota, Markdown, regenerar e central de IA. As capturas/asserções extras de tema e mobile desse script dependem de `CHAT_SCREENSHOT_DIR`.

Logs locais ficam em `artifacts/audit-v1-*` e são ignorados pelo Git. Esta tabela registra o resultado; não inclui credenciais, dados pessoais ou todos os logs no repositório.

## Problemas corrigidos nesta entrega

1. **Release não iniciava:** dois runs anteriores falharam sem jobs. `actionlint` confirmou referência proibida a `secrets` em `if`. O segredo passou para `env`, conforme [GitHub Docs](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets).
2. **Publicação ambígua:** pushes na main geravam números de versão artificiais e alpha podia ser marcado como release estável. Main agora valida/empacota sem publicar uma versão nova; tag ou despacho manual publica a versão explícita; sufixo de pré-release é reconhecido.
3. **Sem barreira de testes na release:** adicionado job de typecheck e testes antes dos builds.
4. **Toolchain Android divergente:** AGP 8.9.1 estava com Gradle 9.3.1 e compileSdk 36. Alinhados Gradle 8.11.1, API 35 e JDK 17 ao [suporte documentado do AGP 8.9](https://developer.android.com/build/releases/agp-8-9-0-release-notes).
5. **Versões inconsistentes:** sincronizador agora atualiza os lockfiles npm/Cargo; todos os manifestos indicam 1.0.0. Um teste de saúde continha versão alpha fixa e foi ajustado ao contrato atual.
6. **Teste de chat desatualizado:** o input genérico correspondia a dois elementos. O seletor agora identifica o anexo de código pelo tipo aceito.
7. **Cobertura de navegador incompleta no comando principal:** incorporados os scripts de acesso, organização e chat.
8. **README desatualizado:** removidas declarações de funcionalidades apenas planejadas que já existem; documentados funcionamento e limites atuais.

## Limites e prioridades pendentes

### Alta: o modo denominado E2E não é zero knowledge

Em `server/src/modules/sync/service.ts`, `runClientSync` usa a senha de sync para cifrar e também a envia ao servidor no handshake. O servidor que recebe essa senha pode derivar a chave das mensagens; AES-GCM não muda essa propriedade. Não considerar o vault sigiloso contra o operador do servidor. Evolução recomendada: segredo de cifragem independente, que nunca saia dos clientes, separado da autenticação e com estratégia de recuperação/rotação.

### Alta para uso remoto: proteção do endpoint de handshake

`handleServerHandshake` verifica senhas com scrypt, sem limitador específico de tentativas no protocolo de sync. A senha mínima configurável é de quatro caracteres; o protocolo aceita HTTP. Não tratar isso como prontidão para um serviço público irrestrito. Uma próxima versão deve adicionar limite de tentativas, exigência de senha forte e uma política explícita de HTTPS. Os modos pessoais continuam restritos ao próprio computador.

### Média: senha de sync armazenada é recuperável com o banco

Em `sync/crypto.ts`, a chave de proteção local deriva de `userId` e `deviceId`, ambos disponíveis no SQLite. Isso evita texto puro, mas não protege contra alguém com a cópia do banco e do código. Evolução: cofre do sistema operacional ou segredo externo ao banco.

### Média: sync e backup JSON são parciais

Sync cobre notas, imagens e metadados da biblioteca, não currículo, exercícios, flashcards, estudo, todos os históricos e configurações. O JSON V6 não exporta todo o estado novo, como documentos OCR, conversas de IA, revisões/lixeira e `.cathub`. Há limites de quantidade e tamanho; imports adicionam registros. Para recuperação integral, usar cópia consistente de SQLite + uploads + `.cathub` e guardar as configurações necessárias.

O cursor de sync usa timestamps e a transferência de imagens possui teto por lote. Grandes bibliotecas, relógios divergentes e edições concorrentes prolongadas precisam de testes adicionais; não inferir garantia de convergência universal dos testes atuais.

### Média: Android e privacidade do WebView

Android é cliente conectado. Permite HTTP, conteúdo misto, cookies de terceiros, acesso a arquivos e bridge JavaScript para páginas carregadas. A comparação de navegação interna usa host, sem exigir a mesma origem completa. Recomenda-se restringir origem, esquemas e exposição da bridge e testar com dispositivos reais antes de ampliar o uso a servidores não confiáveis. APK sem keystore oficial usa chave de debug; builds diferentes podem exigir reinstalação e não são uma assinatura estável de distribuição.

### Média: desktop e distribuição

O launcher reutiliza runtime por hash, guarda dados persistentes e inicia sem senha. Isso é adequado ao perfil local, mas não oferece isolamento de usuários do próprio sistema operacional. A migração inicial de dados é cópia de arquivos; falhas de cópia são ignoradas em alguns pontos e exigem melhor diagnóstico. O processo extrai/prune runtimes e não possui teste de concorrência de duas instâncias. Assinatura de código, instalação, upgrade e recuperação precisam de validação específica de plataforma.

### Média: OCR e primeiro uso offline

Tesseract é instanciado sem caminhos locais explícitos de worker/core/idiomas. Pode precisar baixar recursos e usar cache do navegador. PDF limita extração em lote a 250 páginas; a qualidade varia com a fonte. Não há garantia de primeiro uso totalmente offline ou de reconhecimento de todo documento. A análise com visão exige modelo compatível.

### Baixa: desempenho e manutenção

O build acusa chunks superiores a 500 kB; o módulo ELK supera 1,5 MB antes de gzip. Imports sob demanda ajudam, mas convém medir carregamento e memória em celular e otimizar diagramas/editor. Alguns arquivos de UI concentram muitas responsabilidades. A documentação histórica ainda possui nomes V1/V2/fases anteriores; README e este relatório são a referência desta consolidação.

## Versionamento e publicação

O usuário solicitou a primeira versão: `1.0.0` foi adotada em todos os manifestos. O histórico Git e as 19 migrações não foram reescritos. Uma instalação identificada como `2.0.0-alpha.6` considera 1.0.0 anterior pelo SemVer; essa transição requer instalação manual. A tag `v1.0.0` identifica o mesmo código da main desta entrega. Instaladores só devem ser considerados entregues quando os jobs e os assets correspondentes estiverem disponíveis.
