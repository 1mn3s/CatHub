# Exercícios e correções — alpha.3

Abra uma disciplina, curso ou aula no Currículo. A seção Exercícios permite criar, editar, responder e arquivar questões. A visão inicial do currículo oferece acesso global e à biblioteca de erros.

Tipos: `choice`, `boolean`, `short`, `essay`, `code`, `math`, `image`. Somente choice/boolean são avaliados automaticamente por índice da alternativa. Os demais retornam `manual`, mesmo quando o texto coincide com a resposta esperada. Não há correção por IA nem execução de código de alunos.

Enunciado, rubrica, resolução, resposta, correção detalhada e resolução da correção usam Tiptap. Imagens e screenshots usam o upload autenticado existente (PNG/JPEG/GIF/WEBP, 5 MB); anexos arbitrários como PDF/ZIP não são suportados pelo sistema atual. Código pode ser escrito em bloco de código. Documentos são sanitizados e referências de imagens devem pertencer à conta.

Ao editar uma questão é criada uma revisão nova. Tentativas registradas apontam para a revisão original, preservando enunciado, alternativas, gabarito e rubrica. Registrar outra resposta nunca atualiza a anterior. Tempo é medido desde a abertura da questão ou informado em segundos. Cada correção manual também é adicionada ao histórico. Arquivar impede novas tentativas, mantendo acesso ao histórico. Excluir um contexto do currículo não exclui questões ou tentativas; elas continuam na visão global.

Selecione tentativas na lista para compará-las com os respectivos enunciados e respostas esperadas. A biblioteca de erros inclui respostas objetivas incorretas e tentativas com avaliação manual incorreta ou status Revisar. Erros anteriores permanecem consultáveis após atingir Dominado.

## Migração 003

Adiciona `exercises`, `exercise_revisions`, `exercise_attempts`, `exercise_corrections` e índices por proprietário/contexto/questão/tentativa. Não altera tabelas V1. Todas as operações públicas filtram pelo proprietário autenticado. IDs e resultados objetivos são gerados pelo servidor. Tentativas e correções não possuem endpoints de atualização/exclusão.

## API (todas autenticadas)

- GET `/api/exercises?contextId=ID`: questões e revisões atuais, incluindo arquivadas.
- POST `/api/exercises`: cria questão/revisão.
- GET `/api/exercises/:id`: detalhe atual.
- PUT `/api/exercises/:id`: substitui os campos de autoria criando nova revisão.
- DELETE `/api/exercises/:id`: arquiva, preservando histórico.
- GET `/api/exercises/:id/attempts`: tentativas com snapshot da revisão, resposta e correções.
- POST `/api/exercises/:id/attempts`: registra `{answer: RichDoc, selection: índiceOuNull, seconds: inteiro}`.
- POST `/api/exercises/attempts/:id/corrections`: adiciona `{assessment, status, detail, where, why, how}`. assessment: correct/incorrect/partial; status: corrected/review/mastered; detail/how: RichDoc; where/why: texto.
- GET `/api/exercises/errors`: biblioteca de erros da conta.

Campos de autoria obrigatórios: `title`, `contextId` (disciplina/curso/aula própria ou null para questão sem contexto), `type`, `prompt`, `expected`, `solution`, `difficulty` (beginner/intermediate/advanced), `tags` (até 16), `source`. `topicIds` é uma lista opcional de tópicos próprios. Choice exige 2–10 alternativas em `options` e `correctIndex` baseado em zero. Boolean usa automaticamente [Verdadeiro,Falso], com correctIndex 0/1. Tipos abertos ignoram gabarito objetivo. PUT envia o mesmo contrato completo.

Respostas usam envelopes `{exercise}`, `{attempt}`, `{exercises}`, `{attempts}`; criação/tentativa/correção usam HTTP 201. Entrada inválida retorna 400, ausência de sessão 401 e recurso inexistente/de outro proprietário 404. Conteúdos ricos têm limite de 800 KB por documento; corpos de exercícios têm limite de 3 MB. Senhas e dados de outras contas nunca fazem parte do contrato.

## Backup

A exportação agora usa JSON **versão 3**, com exercícios, revisões, respostas e correções. Importa versões 1/2/3. Páginas, currículo e exercícios são restaurados na mesma transação; IDs e imagens são remapeados. Contextos ativos precisam estar no arquivo; tópicos anteriormente excluídos não são vinculados novamente. A importação é aditiva. Versões antigas do aplicativo rejeitam V3, evitando uma restauração que silenciosamente perca exercícios. Para snapshots completos de arquivos e SQLite, copie DATA_DIR com o aplicativo parado.

## Validação

```powershell
npm run typecheck
npm test
npm run build
npm audit
npx playwright install chromium
npm run test:browser
```

O teste de navegador também cria uma questão objetiva, responde incorretamente, registra uma correção e abre a biblioteca de erros. Os dados de teste são temporários. Linux e Docker não foram executados nesta entrega.

Os formulários de autoria/resposta/correção exigem o botão correspondente para registrar os dados; não oferecem recuperação de rascunhos após sair da seção. A proteção do histórico aplica-se aos registros enviados. Não há sincronização de edições concorrentes entre abas nesta etapa.
