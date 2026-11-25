# Currículo e plano de ensino — 2.0.0-alpha.2

Atualização de interface: o menu agora se chama **Planejamento de estudos**.
A home Study Planner e seus status de organização estão documentados em
[STUDY-PLANNER-PHASE-1.md](STUDY-PLANNER-PHASE-1.md). A hierarquia, IDs e
contratos de domínio abaixo continuam preservados nesta fase; etiquetas
permanecem apenas nos dados legados e backups, sem controles na interface.

Atualização alpha.3: exercícios e correções estão disponíveis e o backup agora usa V3. Veja [EXERCISES.md](EXERCISES.md); a importação V1/V2 continua aceita.

## Uso

No menu da biblioteca, abra **Currículo e plano de ensino**. O módulo organiza:

**Área → Disciplina → Curso / trilha → Módulo → Aula → Tópico / atividade.**

As 18 áreas solicitadas são criadas uma vez por conta. Elas podem ser renomeadas, reordenadas, duplicadas e excluídas. Uma área excluída não reaparece ao fazer login. Contas existentes recebem as áreas na migração 002; contas novas recebem no setup. Nenhuma nota antiga é transformada ou movida automaticamente.

- Clique em um item da árvore ou cartão para abrir. Use o botão com o nome do próximo nível para criar filhos; **Nova área** cria uma raiz.
- Título, descrição/objetivos, prioridade, dificuldade, tags e carga horária existem em todos os níveis. A interface recebe horas e armazena minutos inteiros, arredondando para o minuto mais próximo.
- Tópicos podem ser classificados como **atividade**. São objetivos/instruções de estudo, sem gabarito, resposta avaliativa ou correção automática nesta entrega.
- Aulas reutilizam `EditorPane`/Tiptap, incluindo screenshots e imagens pelo upload/colagem existente, links, formatação e blocos de código.
- **Salvar alterações** confirma a edição. Navegar, criar, mover, duplicar, vincular notas, exportar ou retornar à biblioteca salva primeiro; falha de salvamento mantém o editor aberto. Fechar/recarregar com mudanças pendentes exibe o aviso nativo do navegador. Se houver novas edições durante uma gravação, a navegação é interrompida para preservar essas mudanças.
- Uma aula pode vincular até mil notas da biblioteca. O conteúdo próprio da aula e o conteúdo da nota são independentes. Abrir a nota usa o editor original da biblioteca. Desvincular ou excluir a aula não exclui a nota.
- **Mover** escolhe um pai do nível imediatamente anterior e uma posição. As setas alteram a ordem entre irmãos; é possível mover uma disciplina entre áreas ou uma aula entre módulos sem alterar IDs, conteúdo, status ou vínculos.
- **Duplicar** copia a subárvore inteira, inclusive metadados, status, conteúdo e vínculos. Os itens recebem IDs novos. As notas e arquivos de imagem referenciados continuam compartilhados; não são duplicados no disco.
- Excluir um pai remove seus descendentes após confirmação explícita. Notas da V1 e arquivos de imagem permanecem intactos. Use backup antes de exclusões irreversíveis.
- Busca considera títulos, descrições, tags e texto das aulas. Filtros combinam nível, status do tópico, prioridade, dificuldade e tag. A árvore mostra também os ancestrais dos resultados para preservar o contexto; esses ancestrais aparecem atenuados.
- Breadcrumbs e cartões permitem navegação direta. O menu lateral vira um painel no celular; ambos os temas usam as variáveis de cor existentes.

## Status e progresso

| API        | Interface      |
| ---------- | -------------- |
| `diagnose` | A diagnosticar |
| `studying` | Estudando      |
| `mastered` | Dominado       |
| `review`   | Revisar        |
| `paused`   | Em pausa       |

Progresso = **tópicos/atividades dominados ÷ total de tópicos/atividades descendentes**. O percentual é arredondado para inteiro. Revisar e Em pausa permanecem no denominador. Sem tópicos, o progresso é zero e aparece `0/0`; não se presume conclusão. Não há ponderação pela carga horária nesta versão. Cartões de disciplina e curso exibem os mesmos cálculos da API, atualizados após salvar, mover, copiar ou excluir.

## Modelo e migração SQLite

`002-curriculum.ts` cria apenas tabelas novas. Não usa DROP, não recria e não modifica `users`, `sessions`, `pages` ou `uploads`.

| Tabela                      | Responsabilidade                                                                                               |
| --------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `curriculum_items`          | Identidade, proprietário, tipo, pai, título, descrição, posição, prioridade, dificuldade, minutos e timestamps |
| `curriculum_lessons`        | Extensão 1:1 de aula: JSON Tiptap e texto para busca                                                           |
| `curriculum_topics`         | Extensão 1:1 de tópico: status e tipo tópico/atividade                                                         |
| `curriculum_tags`           | Tags únicas por proprietário, com comparação sem distinção de caixa ASCII do SQLite                            |
| `curriculum_item_tags`      | Relação N:N item/tag, sem listas JSON na estrutura do currículo                                                |
| `curriculum_lesson_notes`   | Relação N:N entre aula e notas V1                                                                              |
| `curriculum_initialization` | Marcador por conta que impede repetir a carga inicial                                                          |

A tabela de itens normaliza os campos comuns dos seis tipos, evitando repetir os mesmos atributos em seis tabelas. Conteúdo exclusivo de aula e de tópico fica nas extensões. Tags e vínculos são relações normalizadas. Não há dados de exercícios avaliativos ou IA.

As FKs compostas `(id,user_id)` garantem que pai, extensões e tags tenham o mesmo proprietário. Como a tabela V1 `pages` não será reconstruída para adicionar chave composta, o vínculo de nota usa FK simples e triggers que verificam o proprietário e o tipo aula. Excluir uma nota remove seus vínculos; excluir currículo nunca remove a nota.

CHECKs limitam tipos, status, título, prioridade, dificuldade, posição e minutos. Triggers exigem o tipo correto de pai e impedem mudar tipo/proprietário, tornando impossível formar ciclos pelos níveis fixos. O serviço também valida toda a cadeia antes de mover. As escritas são transacionais, com ordem entre irmãos recomposta em posições contíguas; a ordem desempata por ID.

Índices cobrem proprietário/pai/posição, tipo, prioridade, status, consultas de tags e vínculos por nota. Busca textual usa texto sanitizado e filtro em memória; não foi introduzido FTS nesta etapa. O limite é de **10 mil itens por conta**, até 16 tags por item e até 600 mil minutos por estimativa.

O executor registra a migração em `schema_migrations` e confirma esquema, carga inicial e histórico na mesma transação. Reexecutar não duplica áreas. Falha desfaz a transação e impede o início do servidor.

## API

Todas as rotas abaixo exigem a sessão `lmsh_session`. O middleware existente verifica a origem de mutações e os serviços usam o proprietário da sessão, nunca `user_id` fornecido no JSON. Recurso de outra conta responde 404. Os corpos do módulo têm limite de 1 MB, inclusive quando recebidos em stream.

| Método e rota                                    | Contrato                                                         |
| ------------------------------------------------ | ---------------------------------------------------------------- |
| `GET /api/curriculum/items`                      | `{items, matchedIds}`; lista plana ordenável com progresso       |
| `POST /api/curriculum/items`                     | Cria item; `{item}` com HTTP 201                                 |
| `GET /api/curriculum/items/:id`                  | `{item}` com conteúdo da aula e notas vinculadas                 |
| `PATCH /api/curriculum/items/:id`                | Atualiza somente os campos enviados; `{item}`                    |
| `POST /api/curriculum/items/:id/move`            | `{parentId, position?}`; move a subárvore preservando IDs        |
| `POST /api/curriculum/items/:id/duplicate`       | `{parentId?, position?}`; `{}` copia ao lado da origem; HTTP 201 |
| `DELETE /api/curriculum/items/:id`               | Exclui folha; pai com filhos retorna 409                         |
| `DELETE /api/curriculum/items/:id?subtree=true`  | Exclui item e descendentes; `{ok:true}`                          |
| `POST /api/curriculum/items/:id/notes`           | `{pageId}`; vincula nota própria a aula, idempotente             |
| `DELETE /api/curriculum/items/:id/notes/:pageId` | Desvincula, preservando a nota                                   |

Filtros opcionais de GET, combinados com AND: `search`, `kind`, `status`, `priority`, `difficulty`, `tag`. `items` inclui resultados e ancestrais; `matchedIds` contém somente correspondências diretas. Progresso sempre considera a árvore inteira, mesmo com filtros.

Tipos: `area`, `subject`, `course`, `module`, `lesson`, `topic`. Curso e trilha são o mesmo nível de organização. Campos da criação:

```json
{
  "kind": "topic",
  "parentId": "ID_DA_AULA",
  "title": "Configurar uma VLAN",
  "description": "Documentar configuração, testes e evidências.",
  "position": 0,
  "priority": "high",
  "difficulty": "intermediate",
  "estimatedMinutes": 90,
  "tags": ["Redes", "Prática"],
  "status": "studying",
  "topicType": "activity"
}
```

`title` é obrigatório e tem até 160 caracteres; `parentId` é null somente para área. Descrição até 10 mil caracteres. `position` é baseado em zero; omitido, insere no final. Posição superior ao número de irmãos também insere no final. Em duplicação sem posição, insere após a origem no mesmo pai ou ao final de outro pai.

Prioridade: `low`, `normal` (padrão), `high`, `urgent`. Dificuldade: `beginner` (padrão), `intermediate`, `advanced`. Status padrão: `diagnose`. Tipo de tópico padrão: `topic`; alternativa: `activity`. Estimativa padrão zero. Tags padrão vazias.

Somente aulas aceitam `content`, no mesmo formato JSON sanitizado do Tiptap V1 e com limite de 800 KB. Aulas novas começam com um documento vazio. Somente tópicos aceitam `status` e `topicType`. `PATCH` não aceita `kind`, `parentId` ou `position`; use `/move` para reorganizar. Campos desconhecidos são rejeitados. Datas, proprietário, IDs e progresso são gerados pelo servidor.

Exemplo de resposta de detalhe, abreviado:

```json
{
  "item": {
    "id": "UUID",
    "kind": "lesson",
    "parentId": "UUID_DO_MODULO",
    "title": "Segmentação de redes",
    "description": "",
    "position": 0,
    "priority": "normal",
    "difficulty": "beginner",
    "estimatedMinutes": 120,
    "tags": ["Redes"],
    "status": null,
    "topicType": null,
    "createdAt": "DATA_ISO_UTC",
    "updatedAt": "DATA_ISO_UTC",
    "progress": { "total": 4, "mastered": 2, "percent": 50 },
    "content": { "type": "doc", "content": [{ "type": "paragraph" }] },
    "linkedNotes": [{ "id": "UUID_DA_NOTA", "title": "Referências" }]
  }
}
```

A listagem omite `content` e `linkedNotes`. Para outros tipos, o detalhe retorna `content:null` e `linkedNotes:[]`.

Erros usam `{error:"mensagem"}`: 400 para entrada/hierarquia inválida ou limites; 401 sem sessão; 403 para origem não autorizada; 404 para recurso inexistente/de outro proprietário; 409 para excluir pai sem confirmação; 413 para corpo maior que o limite. Erros internos não devolvem detalhes de SQL ao cliente.

## Backup e restauração

`GET /api/backup` agora exporta `version:2`, com os campos V1 e `curriculum` como lista plana. Cada aula inclui `content` e `noteIds`. Os IDs originais só servem para remapear relacionamentos na importação. O servidor recria IDs de páginas, uploads e currículo; remapeia pais, referências de imagens e vínculos de notas.

Páginas, registros de upload e currículo são inseridos na **mesma transação**. Arquivos de imagens preparados no disco são removidos se qualquer validação ou inserção falhar. O importador verifica níveis e referências; não permite vincular uma nota de fora do arquivo usando um ID arbitrário. Status, tags, metadados, conteúdo e ordem relativa são restaurados; as áreas importadas são adicionadas depois das áreas já existentes. Datas de criação/edição são renovadas na importação e duplicação.

Importar é aditivo e pode duplicar conteúdo, inclusive as áreas iniciais. Backup V1 continua aceito e adiciona apenas notas/imagens. A versão do JSON é independente da versão de migração. Versões antigas do aplicativo não importam backup V2.

Limites: 40 MB de imagens e 60 MB de JSON; até 10 mil páginas, 500 imagens e 10 mil itens de currículo por arquivo, respeitando também o limite total de currículo da conta. Para dados maiores, faça cópia integral de `DATA_DIR` com o aplicativo parado. O JSON continua sem usuários, senhas e sessões.

## Validação

```powershell
npm run typecheck
npm test
npm run build
npm audit
```

Os 22 testes incluem adoção do banco V1, seed único, todas as rotas protegidas, CRUD dos seis níveis, rich text/imagens, vínculos, filtros, progresso, movimentos/ciclos, duplicação, isolamento por usuário, exclusão e recuperação V1/V2. Nenhum usa o banco pessoal.

Teste de navegador reproduzível:

```powershell
npx playwright install chromium
npm run test:browser
```

Ou use um Chromium/Chrome já instalado:

```powershell
$env:PLAYWRIGHT_CHROMIUM_EXECUTABLE = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
npm run test:browser
Remove-Item Env:PLAYWRIGHT_CHROMIUM_EXECUTABLE
```

O script compila, escolhe porta livre e abre seu próprio servidor com SQLite/arquivos em diretório temporário. Cria uma conta fictícia e verifica login, árvore, Tiptap, vínculo, progresso, cópia, ordem, criação, busca, temas, navegação com salvamento e layout móvel. Fecha navegador/servidor e remove os dados ao concluir. Capturas ficam em `artifacts/`, ignorado no Git e Docker. `playwright` foi adicionado apenas como dependência de desenvolvimento.

Os testes desta entrega foram executados no Windows com Node 24 e Chrome headless. Linux, Node 22 e Docker mantêm caminhos/scripts compatíveis, mas não foram executados nesta máquina.
