# Dashboard — 2.0.0-alpha.5

O novo dashboard abre após o login. **Biblioteca e painel anterior** preserva o painel V1/V2 como referência; **Visão geral** na biblioteca volta ao novo dashboard. Links de disciplinas e aulas abrem diretamente o item correspondente no currículo. A sidebar pode ser recolhida e, no celular, expandida como painel sobreposto.

Não há dados de demonstração na aplicação, progresso aleatório ou metas gravadas automaticamente. As capturas e o teste de navegador usam exclusivamente uma conta temporária. O dashboard real consulta o proprietário autenticado no SQLite.

## Definições dos indicadores

| Indicador                              | Fonte e interpretação                                                                                                                                                                                                                              |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Disciplinas, cursos, módulos e tópicos | Contagem dos tipos correspondentes em `curriculum_items`                                                                                                                                                                                           |
| Dominados / estudando                  | Status gravado em `curriculum_topics`, inclusive alterações manuais do estudante                                                                                                                                                                   |
| Pendentes                              | Soma de A diagnosticar, Revisar e Em pausa; não inclui Estudando                                                                                                                                                                                   |
| Horas planejadas                       | Estimativas mais detalhadas disponíveis na hierarquia. Uma estimativa de pai não é somada quando existe descendente com estimativa positiva. Ex.: curso 100h e aulas 20h + 30h contam 50h, não 150h. Partes ainda não detalhadas não são inferidas |
| Horas realizadas registradas           | Segundos registrados nas tentativas de exercícios + sessões adicionais declaradas. Não são horas certificadas ou monitoradas automaticamente. Não se usa o tempo de relógio de simulados como tempo ativo de estudo                                |
| Respostas registradas                  | Tentativas de exercícios + itens respondidos de avaliações encerradas. Refazer conta como nova resposta; não é contagem de questões únicas                                                                                                         |
| Acertos entre avaliadas                | Média das notas conhecidas × 100. Objetivas corretas valem 1, incorretas 0; avaliação manual correta/parcial/incorreta vale 1/0,5/0. Avaliações usam a nota manual registrada de 0 a 1. Pendências são excluídas do denominador                    |
| Questões com erros no histórico        | Questões distintas com pelo menos uma resposta avaliada como zero. Um acerto posterior não apaga o erro histórico                                                                                                                                  |
| Revisões pendentes                     | Planos com próxima data; inclui vencidas, de hoje e futuras                                                                                                                                                                                        |
| Revisões atrasadas                     | Planos com data anterior ao dia atual da conta                                                                                                                                                                                                     |
| Projetos / certificações               | Registros declarados em `learning_records`, incluindo planejados e em andamento. Não são credenciais verificadas pelo aplicativo                                                                                                                   |

Sem respostas avaliadas, a taxa é **—**, não 0%. Áreas sem tópicos não têm percentual e também exibem **—**. Zero em uma contagem significa ausência de registros dessa categoria, não uma estimativa de comportamento. Status Dominado reflete o dado existente, sem inventar evidência adicional.

Ao registrar estudo adicional, **não inclua tempo já registrado em exercícios**. Os dois conjuntos de tempo são somados, sem tentativa de deduzir sobreposição a partir de informações inexistentes. O formulário registra estudo realizado agora; a API permite registros anteriores válidos e rejeita datas futuras. As sessões são declarações do usuário, não detecção automática de atividade.

## Gráficos e painéis

1. **Progresso por área:** tópicos dominados / tópicos descendentes. Escala fixa de 0–100%.
2. **Horas por semana:** últimas oito semanas, de segunda a domingo, com horas efetivamente registradas.
3. **Evolução de acertos:** notas das respostas agrupadas pelo dia da tentativa/conclusão da avaliação, nos últimos 30 dias. Dias com apenas pendências não ganham percentual fictício. Uma correção posterior atualiza a nota da data original da resposta; não é um snapshot histórico de notas.
4. **Tempo por disciplina:** atribuição pelo ancestral Disciplina do contexto atual do registro. Registros sem esse ancestral ficam em Sem disciplina. Mover o contexto pode mudar a distribuição; não há histórico de localização anterior.
5. **Revisões concluídas e pendentes:** compara número de eventos de conclusão históricos com planos que ainda têm próxima data. São contagens de naturezas diferentes, não partes de uma taxa de conclusão.
6. **Atividade dos últimos 30 dias:** sessões, tentativas de exercícios, avaliações concluídas, revisões realizadas e última edição disponível de cada nota/aula. Notas e aulas não possuem log completo de edições: cada uma contribui somente com seu último timestamp. Exclusões e novas edições podem alterar esse retrato; o gráfico não pretende reconstruir ações que não foram registradas.

Todos os gráficos possuem valores textuais e uma tabela HTML com caption e cabeçalhos. Não dependem somente de cor, não exigem mouse e possuem estados vazios. Barras sem observações não são preenchidas com exemplos. O layout foi verificado em desktop e celular, nos temas claro e escuro.

**Estudos do dia** mostra horas, respostas e até 20 revisões previstas até hoje. A **agenda semanal** mostra revisões com data na semana atual e horas já registradas por dia; não inventa compromissos nem prevê horas futuras. As **metas mensais** só existem após salvar; horas e quantidade de respostas realizadas são comparadas aos alvos gravados para o mês corrente.

Há acesso rápido a até 30 disciplinas, seis aulas mais recentemente editadas, até 15 prioridades altas/urgentes e filas resumidas de exercícios/avaliações aguardando correção manual. Os links encaminham ao currículo; avaliações pendentes são acessadas pelo histórico do módulo de avaliações. O resumo de idiomas usa áreas chamadas Português, Inglês, Alemão e Japonês; nomes arbitrários não são classificados automaticamente como idioma e nenhum nível de proficiência é inferido.

## Banco e eficiência

Migração **005-dashboard**, transacional e aditiva:

- `study_sessions`: proprietário, contexto opcional, timestamp, minutos e descrição;
- `monthly_goals`: chave composta proprietário/mês, alvo de minutos e respostas;
- `learning_records`: projetos/certificações, título, estado e fonte declarada;
- índices para tempo, atividade de exercícios, revisões e aulas;
- views `dashboard_observations`, `dashboard_time` e `dashboard_activity` para unificar as fontes.

Não há reconstrução de tabelas V1 nem alteração de conteúdo. Excluir um contexto preserva sessões, removendo somente o vínculo. O agregado é calculado em uma transação de leitura para consistência entre os indicadores.

As consultas usam COUNT, SUM, AVG, GROUP BY, índices por proprietário e CTE recursiva para ancestrais. O serviço não carrega enunciados, documentos Tiptap, alternativas ou respostas para calcular métricas. Na avaliação, somente o identificador da questão é extraído do snapshot pelo SQLite; na fila pendente, somente o título. A nota manual mais recente é consultada com índice por tentativa. Não há cache que possa apresentar progresso desatualizado como se fosse atual; o botão Atualizar refaz a consulta.

Datas são agrupadas usando o fuso configurado em `review_settings`, com America/Sao_Paulo como padrão. O formatter é reutilizado durante a consulta e independe do fuso do Windows/Linux. Algumas agregações percorrem todos os registros do proprietário; não foi implementada pré-agregação materializada ou paginação analítica para grandes bases. As listas de detalhe da tela possuem limites conforme descrito acima.

## API autenticada

| Método e rota                  | Contrato                                                                      |
| ------------------------------ | ----------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| GET `/api/dashboard/stats`     | Indicadores, gráficos, agenda, metas, filas, idiomas, registros e metodologia |
| POST `/api/dashboard/sessions` | `{contextId:ID                                                                | null,studiedAt:timestampISO,minutes:inteiro,note:string}`→`{id}` |
| PUT `/api/dashboard/goals`     | `{month:"YYYY-MM",minutes:inteiro,exercises:inteiro}` → `{ok:true}`           |
| POST `/api/dashboard/records`  | `{kind:"project"                                                              | "certification",title,status,source}`→`{id}`                     |

Minutos de sessão: 1–1440, data válida não futura e contexto próprio. Meta: valores inteiros de 0–100000; zero é um alvo explicitamente salvo. Status de projeto/certificação: `planned`, `active`, `completed`; título de 1–160 caracteres e fonte até 2000. Esses registros são adicionados pelo formulário; não há fluxo de edição/exclusão de sessões ou registros nesta entrega. Para retificar registros históricos, preserve um backup e faça uma manutenção explícita, sem criar outra sessão para "compensar" tempo incorreto.

Todas as rotas usam a sessão existente, verificam origem nas mutações e ignoram qualquer suposto proprietário fornecido pelo cliente. Corpo das mutações limitado a 16 KB. Erros de entrada retornam 400 e ausência de sessão retorna 401. O dashboard não consulta serviços externos nem envia dados de estudo para terceiros.

## Backup e compatibilidade

O JSON de backup agora é **V5**, incluindo sessões, metas e registros pessoais. Aceita importação V1–V5, remapeia contextos e restaura tudo na mesma transação da biblioteca. A importação é aditiva e pode duplicar sessões e registros, assim como já duplica notas: não use importação como sincronização. Metas já existentes para um mês são preservadas.

Versões antigas do aplicativo rejeitam V5, evitando perda silenciosa dos novos dados. Para snapshot integral, pare o aplicativo e copie DATA_DIR. Os testes não abrem o banco pessoal.

## Validação e arquivos

```powershell
npm run typecheck
npm test
npm run build
npm audit
npx playwright install chromium
npm run test:browser
```

25 testes de servidor cobrem os módulos anteriores e o novo agregado com uma base de valores conhecidos: estados vazios, hierarquia, estimativas sem dupla soma, notas parciais, tempo, revisões, metas, isolamento, validação e restauração. O teste de navegador registra uma sessão, define meta, cadastra projeto, recolhe/expande a sidebar, troca tema, verifica largura móvel, abre disciplina pelo atalho e retorna ao painel anterior. O restante do fluxo de currículo/exercícios/avaliações continua verificado. Capturas de dados fictícios da conta temporária ficam em `artifacts/dashboard-desktop.png` e `artifacts/dashboard-mobile.png`.

Arquivos principais: `server/src/modules/dashboard/{service,routes,backup}.ts`, `server/src/persistence/migrations/005-dashboard.ts`, `server/src/dashboard.test.ts`, `web/src/features/dashboard/{Dashboard.tsx,Chart.tsx,dashboard.css}`. Também foram atualizados App, navegação direta do currículo, composição da API, backup, manifests, documentação e teste de navegador. `StatCard.tsx` e o painel anterior foram preservados.

Verificado no Windows com Node 24 e Chrome headless. Linux e Docker não foram executados nesta máquina. O aviso de bundle grande do editor permanece.
