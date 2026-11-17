# Avaliações e revisão espaçada — alpha.4

Abra a visão inicial de **Currículo e plano de ensino** e localize **Avaliações e revisão espaçada**. O módulo reutiliza questões existentes. Não usa IA e não executa código de programação enviado como resposta.

## Avaliações

Crie uma avaliação em uma disciplina, curso ou módulo, informe quantidade (1–100) e, opcionalmente, prazo em minutos (1–1440). O escopo inclui descendentes do contexto. Selecione questões próprias manualmente ou use filtros de tipo, dificuldade, tag e tópico. Questões arquivadas são excluídas. A seleção automática pega as primeiras correspondências na ordem da biblioteca, sem sorteio. Quantidade superior ao conjunto disponível é rejeitada; seleção manual maior que a quantidade usa as primeiras selecionadas.

Cada início cria uma tentativa nova, com questões e alternativas congeladas a partir das revisões atuais. Editar o exercício depois não modifica a tentativa iniciada. Refazer uma avaliação preserva todas as tentativas anteriores.

Salve cada resposta antes de encerrar. Há edição rica e imagens usando o Tiptap/upload existente. Respostas não enviadas são rascunhos locais e não são recuperadas ao sair. Respostas enviadas podem ser retomadas pelo histórico enquanto houver prazo. A interface mostra o tempo restante; o servidor rejeita respostas enviadas após o limite. A expiração é materializada ao consultar a tentativa/painel ou enviar uma resposta, sem depender de um processo agendador em segundo plano.

Somente múltipla escolha e verdadeiro/falso recebem correção automática por índice da alternativa. Questões abertas respondidas ficam pendentes de avaliação manual de 0 a 1; não há comparação textual para decidir se estão corretas. Itens não respondidos recebem zero ao encerrar. Cada item tem peso igual. Reavaliações manuais guardam data, nota e feedback em histórico separado; a nota mais recente é a utilizada no resultado.

Percentual = soma das notas / quantidade de questões × 100. Enquanto houver correção pendente, a nota é provisória e não aprova nem produz evidência de domínio. O relatório por tópico mostra acertos proporcionais, erros proporcionais e pendências separadamente. Uma questão associada a vários tópicos contribui para todos eles. Questões sem tópico contribuem para a nota geral.

A meta sugerida é 80%. Atingir essa meta em um simulado **não equivale a certificação profissional**. Antes do encerramento, a API da tentativa omite gabarito, rubrica e explicação. Após encerrar, esses campos ficam disponíveis junto com a resposta registrada. Trata-se de uma ferramenta pessoal de estudo, não de um ambiente antifraude: o próprio autor continua podendo consultar sua biblioteca de exercícios.

## Domínio e evidências

O domínio automático exige, para cada tópico:

- ao menos três questões distintas;
- evidências em pelo menos duas tentativas encerradas e integralmente avaliadas;
- aproveitamento agregado de pelo menos 80% nessas evidências.

A política considera todo o histórico avaliado, sem janela de recência. Não basta aprovar uma tentativa. Evidência insuficiente deixa o tópico em Revisar. Uma revisão autorrelatada não promove automaticamente o domínio. Revisão com resultado inferior a 80% coloca o tópico em Revisar, salvo override manual.

O painel permite registrar domínio manual nos mesmos cinco status do currículo. Esse override é persistente e prevalece sobre as atualizações automáticas subsequentes. Pode ser alterado novamente pelo estudante. As notas e os registros de avaliações não são alterados pelo override.

## Revisão espaçada

Os offsets padrão são D+1, D+7, D+30 e D+90, contados desde a data de início do ciclo. Use dias inteiros crescentes para configurar os offsets; até 12 etapas, no máximo 3650 dias por offset. O fuso padrão é `America/Sao_Paulo`, configurável por conta. Datas previstas são dias locais; eventos realizados são timestamps UTC.

O primeiro resultado integralmente avaliado de um tópico cria um plano, ou ele pode ser criado manualmente. Há apenas um plano por tópico/conta: novos resultados não geram cópias nem reiniciam o plano existente.

Só se conclui uma revisão na data prevista ou após ela. Resultado >=80% avança a etapa; resultado menor reinicia o ciclo com D+1. Se uma conclusão atrasada ultrapassar o próximo offset, a etapa seguinte fica para amanhã, evitando várias revisões do mesmo ciclo no mesmo dia. Após a última etapa, o plano fica concluído, sem próxima data. O botão de agendamento é idempotente e não reinicia ciclos concluídos.

Cada conclusão guarda data prevista, data realizada, resultado e próxima data. `eventId` identifica a operação: repetir a mesma requisição devolve o mesmo evento. Reutilizar o identificador com resultado diferente é rejeitado. Transação e avanço da data impedem duas conclusões da mesma etapa mesmo com identificadores diferentes.

Alterar intervalos afeta as etapas futuras, sem mover a revisão já prevista. Alterar o fuso muda a definição do dia atual; as datas previstas já gravadas permanecem iguais. A lista mostra revisões vencidas, de hoje, futuras e histórico. Pontos fracos agregam tópicos abaixo de 80% nas avaliações integralmente corrigidas; evolução por disciplina lista resultados e pendências ao longo das tentativas. Contextos removidos continuam no histórico como sem disciplina atual.

## API autenticada

Todas as rotas usam sessão e validação de proprietário. Corpos limitados a 3 MB. IDs inexistentes/de outra conta retornam 404; entrada inválida retorna 400; prazo expirado ao salvar retorna 409 e encerra a tentativa. Nenhum cliente escolhe início, prazo final ou identidade do proprietário.

| Método e rota                                   | Corpo / resultado                                                |
| ----------------------------------------------- | ---------------------------------------------------------------- | ------ |
| GET `/api/learning/assessments`                 | `{assessments}` com configurações                                |
| POST `/api/learning/assessments`                | `{title,contextId,count,minutes,questionIds?,filters?}` → `{id}` |
| POST `/api/learning/assessments/:id/start`      | Cria tentativa, retorna itens sem gabarito                       |
| GET `/api/learning/runs/:id`                    | Retoma tentativa / relatório após conclusão                      |
| PUT `/api/learning/runs/:id/items/:item`        | `{content:RichDoc,selection:number                               | null}` |
| POST `/api/learning/runs/:id/finish`            | Encerra idempotentemente e calcula resultados objetivos          |
| POST `/api/learning/runs/:id/items/:item/grade` | `{score:0..1,feedback:string}`; somente questão aberta encerrada |
| GET `/api/learning/dashboard`                   | Histórico, evolução, pontos fracos, revisões e configurações     |
| PUT `/api/learning/settings`                    | `{intervals:[1,7,30,90],timezone:"America/Sao_Paulo"}`           |
| POST `/api/learning/reviews`                    | `{topicId}` → plano único                                        |
| POST `/api/learning/reviews/:id/complete`       | `{eventId:"UUID",result:0..100}` → evento                        |
| PUT `/api/learning/topics/:id/mastery`          | `{status:"mastered"}` ou outro status do currículo               |

`minutes:null` significa sem prazo. Filtros: `type`, `difficulty`, `tag`, `topicId`. `questionIds` deve conter IDs únicos do escopo escolhido e respeitar os filtros. GET da tentativa traz `items` e `summary`; a summary é null durante a execução. Depois contém total, pending, percent, final, passed e topics. Um relatório provisório nunca recebe passed=true.

## Migração e backup

A migração **004-assessment** adiciona `assessments`, `assessment_runs`, `assessment_items`, `assessment_grades`, `review_settings`, `review_plans`, `review_events` e `topic_overrides`. Há FKs, índices e checks para notas e resultados. Não reconstrói tabelas V1 nem altera o histórico de exercícios. Excluir um contexto não exclui as avaliações; excluir um tópico desvincula seu plano, preservando eventos de revisão. O histórico da tentativa guarda o snapshot original da questão.

Backup **V4** inclui essas tabelas, configurações, snapshots e eventos. Importa V1–V4, remapeia IDs de contextos, questões, tentativas, itens, planos e imagens, e restaura tudo na mesma transação do restante da biblioteca. A importação é aditiva; se a conta já tiver configurações explícitas de revisão, elas prevalecem. Versões antigas do aplicativo rejeitam V4, evitando restauração incompleta. Para snapshot integral, copie DATA_DIR com o aplicativo parado.

## Verificação

```powershell
npm run typecheck
npm test
npm run build
npm audit
npx playwright install chromium
npm run test:browser
```

24 testes de servidor incluem pontuação provisória/final, ausência de gabarito antes do encerramento, snapshots após editar questão, múltiplas tentativas, avaliação manual, domínio suficiente, override, prazo, anos bissextos, intervalos inválidos, idempotência e falha de revisão, isolamento e backup V4. O teste de navegador também cria, responde e encerra um simulado e verifica a explicação pós-término. Os dados são temporários. Linux/Docker não foram executados nesta máquina; o bundle principal ainda tem aviso de tamanho herdado do editor.

Arquivos principais: `server/src/modules/assessment/{service,routes,backup}.ts`, `server/src/persistence/migrations/004-assessment.ts`, `server/src/assessment.test.ts` e `web/src/features/assessment/Learning.tsx`. Composição da API, currículo, backup, manifests, teste de navegador e documentação foram atualizados.
