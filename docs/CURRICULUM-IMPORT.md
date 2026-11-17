# Importador de currículo — 2.0.0-alpha.6

Importa arquivos CSV da aba **MATRIZ DE ENSINO**, da planilha **Central de Estudos — Planejamento 2026-2027**, pelo navegador. Não usa OAuth, APIs do Google, credenciais ou conexão direta com Sheets. Os dados são enviados somente ao servidor da própria aplicação quando você solicita a prévia/importação. O arquivo CSV original não é armazenado; os valores das células aceitas são preservados no banco.

## Como usar

1. Exporte a aba MATRIZ DE ENSINO como CSV UTF-8.
2. Abra **Currículo e plano de ensino → visão inicial → Importar MATRIZ DE ENSINO → Abrir importador e exportações portáteis**.
3. Mantenha o identificador `central-estudos-2026-2027` para novas versões da mesma planilha. Um arquivo com outro nome continua pertencendo à mesma origem. Use outra origem somente para outro conjunto independente de dados.
4. Selecione o CSV e clique **Gerar prévia**. A prévia não grava nada.
5. Confira grupos, títulos, campos de origem, valores propostos e comparação com os dados locais. Há 50 linhas por página; as autorizações permanecem selecionadas ao mudar de página.
6. Corrija linhas inválidas no arquivo e gere outra prévia. Como alternativa explícita, marque a opção de ignorá-las; somente as linhas válidas serão consideradas.
7. Conflitos locais ficam ignorados por padrão. Autorize individualmente pelo ID somente as substituições desejadas.
8. Confirme a regra de mapeamento e clique **Confirmar importação**.
9. Confira os totais e o relatório por linha. Os números contam linhas/tópicos, não os organizadores criados.

O modelo [MATRIZ-DE-ENSINO-modelo.csv](MATRIZ-DE-ENSINO-modelo.csv) contém somente os cabeçalhos, sem tópicos fictícios. Não é necessário reorganizar as colunas do CSV exportado da planilha.

## Regra explícita de hierarquia

A plataforma exige seis níveis. O CSV possui Pilar, Área, Módulo e Tópico. Esta entrega usa uma regra fixa, apresentada antes da confirmação:

| Plataforma           | Origem / regra                                                     |
| -------------------- | ------------------------------------------------------------------ |
| Área de conhecimento | `Pilar / Área`, com os dois valores formando um grupo independente |
| Disciplina           | Nome da Área da planilha                                           |
| Curso / trilha       | Organizador `MATRIZ DE ENSINO 2026–2027`                           |
| Módulo               | Nome original do Módulo                                            |
| Aula                 | Organizador `Objetivos do módulo`                                  |
| Tópico               | Tópico / objetivo específico original                              |

Os pilares reconhecidos são Tecnologia para o Senac, Docência, Especialização, Formação geral, Idiomas e Faculdade. A identificação desses nomes ignora caixa/acentos, usando o nome canônico no agrupamento; a grafia original continua nos metadados.

Áreas e módulos de mesmo nome em pilares/áreas diferentes **não são fundidos**. Conteúdos locais semelhantes por título não são mesclados automaticamente. Somente organizadores previamente vinculados à mesma origem e caminho são reutilizados. A regra não altera as áreas iniciais da V1/V2.

Novos organizadores e tópicos são acrescentados na ordem em que aparecem no arquivo. Importações posteriores não reordenam tópicos existentes. Renomear Área/Módulo no CSV é considerado um novo caminho: o tópico de mesmo ID pode ser movido para esse caminho, após a prévia, desde que não haja conflito local não autorizado. Os organizadores antigos não são apagados; podem conter material local.

Organizadores já importados não têm seus nomes, posições, metadados ou pais sobrescritos. Se você mover uma aula organizadora, a identidade importada dessa aula continua sendo reutilizada; a prévia mostra o destino atual. O importador não recria ancestrais antigos apenas para desfazer sua reorganização. Se mover o próprio tópico localmente, haverá conflito antes de colocá-lo novamente no destino indicado pela origem.

O nível do módulo é aplicado à dificuldade do módulo quando ele é criado e à dificuldade dos tópicos. Módulos já existentes permanecem com seus metadados locais. Linhas com níveis divergentes para o mesmo grupo Pilar/Área/Módulo ficam inválidas, sem escolher arbitrariamente um dos níveis.

## Campos e validações

Os 15 cabeçalhos obrigatórios são:

```text
ID
Pilar
Área
Módulo
Tópico / objetivo específico
Nível do módulo
Frequência
Prioridade
Carga sugerida (h)
Status
Domínio (0-100)
Evidência de aprendizagem
Recurso base
Revisão prevista
Observações
```

Cabeçalhos são reconhecidos independentemente de caixa, acentos, espaços e espaçamento em torno da barra. Domínio com travessão em vez de hífen também é reconhecido. A posição das colunas é livre. Cabeçalhos duplicados são rejeitados. Colunas extras com nome são preservadas como texto nos metadados de origem, sem ganhar significado funcional automaticamente. Colunas sem nome só podem estar vazias.

CSV pode usar vírgula ou ponto e vírgula, com detecção pelo cabeçalho. São aceitos BOM UTF-8, CRLF/LF, campos entre aspas, aspas duplicadas, vírgulas/pontos e vírgulas em campos e quebras de linha dentro de células. Aspas malformadas ou cabeçalhos inválidos impedem a leitura do arquivo inteiro. Diferenças de quantidade de colunas e valores inválidos são relatadas por linha. Linhas completamente vazias são ignoradas, preservando os números físicos de linha no relatório.

| Campo                             | Validação e destino                                                                                                                                                                                                                                            |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ID                                | Texto obrigatório, até 100 caracteres, sem controles. Espaços nas extremidades são desconsiderados para a identidade. Zeros à esquerda permanecem. É único dentro da origem e do arquivo; IDs repetidos tornam todas as linhas envolvidas inválidas            |
| Pilar / Área / Módulo             | Obrigatórios. Área e Módulo até 160 caracteres; o título combinado Pilar / Área também precisa caber em 160. Células mescladas/vazias não são preenchidas automaticamente por inferência                                                                       |
| Tópico / objetivo                 | Obrigatório. O título tem até 160 caracteres; quando necessário é abreviado com aviso na prévia, enquanto o objetivo integral fica na descrição e nos dados de origem                                                                                          |
| Nível do módulo                   | Básico, Inicial, Iniciante ou 1 → beginner; Intermediário ou 2 → intermediate; Avançado ou 3 → advanced                                                                                                                                                        |
| Frequência                        | Texto livre preservado; não configura agendador automaticamente                                                                                                                                                                                                |
| Prioridade                        | Baixa → low; Média/Normal → normal; Alta → high; Urgente → urgent                                                                                                                                                                                              |
| Carga sugerida (h)                | Número entre 0 e 10000, opcional. Ponto ou vírgula é separador decimal, sem separador de milhar ou unidade. Ex.: `1,5` e `1.5` = 90 minutos. Conversão arredonda para o minuto mais próximo. Vazio corresponde a estimativa não informada (zero na plataforma) |
| Status                            | A diagnosticar/Não iniciado/Pendente/Planejado → diagnose; Estudando/Em andamento → studying; Dominado/Concluído → mastered; Revisar/A revisar → review; Em pausa/Pausado → paused                                                                             |
| Domínio (0-100)                   | Número opcional de 0 a 100, preservado como referência da origem; não é nota de avaliação, evidência ou alteração automática de status. Não há conversão implícita de `0,8` para `80`, nem aceitação de `%`                                                    |
| Evidência / Recurso / Observações | Texto preservado. URLs, HTML ou fórmulas não são executados nem baixados                                                                                                                                                                                       |
| Revisão prevista                  | Vazia ou data real em `AAAA-MM-DD` ou `D/M/AAAA`, com ou sem zeros à esquerda no formato brasileiro. Datas impossíveis são rejeitadas. Não aceita serial numérico do Excel nem infere formato americano                                                        |

Valores de status, prioridade e nível ignoram caixa e acentos. Valores desconhecidos são inválidos; não viram padrões silenciosos. Cada célula tem até 10 mil caracteres. A descrição consolidada do tópico também deve caber em 10 mil caracteres. Ela inclui o ID de origem, objetivo integral e os campos conhecidos de referência.

Frequência, domínio numérico, evidência, recurso, data de revisão e observações permanecem tanto nos dados de origem quanto na descrição consolidada. Colunas adicionais ficam nos metadados/exportações. As strings originais das células são preservadas, inclusive acentos, Unicode, espaços e quebras internas; os valores funcionais usam a interpretação validada acima.

**O percentual de domínio não gera evidências de aprendizagem.** O status do CSV é uma declaração importada pelo estudante. Um Dominado com domínio numérico abaixo de 80 gera aviso, sem modificar a origem. Não são criados eventos de estudo, tentativas ou revisões agendadas a partir desses campos.

## Identidade, atualizações e proteção local

A identidade é `(usuário, identificador da origem, ID externo)`. O tópico tem um UUID interno separado, mantido nas atualizações e mudanças de destino. Isso preserva vínculos com exercícios/revisões. O nome do arquivo não faz parte da identidade.

Para cada tópico importado são guardados os campos da última origem aceita e um retrato dos valores locais após essa aceitação. Na próxima prévia:

- ID novo → nova linha;
- origem e tópico sem mudanças → ignorada;
- origem alterada, sem alterações locais → atualização apresentada;
- título, descrição, prioridade, dificuldade, status, carga, destino, tags, classificação ou override manual alterados localmente → conflito preservado por padrão;
- tópico excluído localmente → conflito, sem recriação automática.

A autorização individual permite reaplicar somente os campos mapeados do CSV. **Tags, classificação tópico/atividade e ordem local não são sobrescritas pelo CSV.** Tópicos novos são criados como tipo tópico. Se existir um override de domínio manual e a reaplicação for autorizada, seu status é atualizado para o status de origem, mantendo a proteção manual; o importador não elimina esse registro.

Recriar um tópico excluído usa a origem e recebe UUID novo. Não recupera tags, vínculos ou outros dados locais que já foram removidos pela exclusão. Para recuperação integral, use backup.

Linhas ausentes no novo CSV não excluem tópicos existentes. Atualizar a origem não significa espelhar deleções. Duplicar um tópico pelo currículo cria um item local independente, sem copiar a identidade externa.

A prévia possui um token que identifica arquivo, mapeamento e estado relevante do currículo/origem. A gravação recalcula a prévia dentro de uma transação `BEGIN IMMEDIATE`; se houver alteração entre prévia e confirmação, retorna 409 pedindo nova prévia. Erro de escrita desfaz tópicos, organizadores e vínculos de origem juntos. Ignorar linhas inválidas só ocorre com confirmação explícita; mesmo nesse caso todas as linhas aceitas pertencem a uma única transação.

Limites: 5 MB de CSV, até 10 mil linhas por arquivo, 10 mil itens atuais de currículo por conta, 10 mil IDs externos preservados e 50 mil vínculos de organizadores por conta. Organizador também conta como item do currículo. O teste de integração cobre 540 tópicos e 88 módulos sem acessar a planilha pessoal.

## API autenticada

| Método e rota                            | Contrato                                                                                 |
| ---------------------------------------- | ---------------------------------------------------------------------------------------- |
| GET `/api/curriculum-import/sources`     | `{sources:[{source_key,topics}]}`; conta IDs preservados, inclusive exclusões locais     |
| POST `/api/curriculum-import/preview`    | `{sourceKey,csv}` → mapeamento, token, linhas, valores atuais/propostos, avisos e resumo |
| POST `/api/curriculum-import/commit`     | Corpo abaixo → `{imported,updated,ignored,invalid,rows}`                                 |
| GET `/api/curriculum-import/export.csv`  | Download UTF-8/BOM da árvore atual inteira                                               |
| GET `/api/curriculum-import/export.json` | Download estruturado da árvore atual inteira                                             |

```json
{
  "sourceKey": "central-estudos-2026-2027",
  "csv": "MESMO_TEXTO_DA_PREVIA",
  "token": "TOKEN_RECEBIDO",
  "confirmMapping": true,
  "skipInvalid": false,
  "overwriteIds": []
}
```

`overwriteIds` só aceita IDs que sejam conflitos da prévia corrente. Sem essa lista, conflitos permanecem ignorados. `sourceKey` aceita 1–100 caracteres ASCII: letras, números, ponto, traço, sublinhado e dois-pontos. Use a mesma chave nas versões da mesma planilha; outra chave representa outro conjunto independente e poderá criar novos tópicos de mesmos nomes/IDs.

Todas as rotas são protegidas pela autenticação existente. A origem da sessão é validada nas mutações e toda consulta usa o proprietário da sessão. O cliente não fornece usuário, IDs internos ou hierarquia arbitrária. Corpo JSON limitado a 12 MB para comportar o CSV escapado; o texto CSV tem seu próprio limite de 5 MB. Sintaxe/valores inválidos retornam 400, sessão ausente 401, prévia desatualizada 409 e excesso de corpo 413. Erro inesperado durante a gravação pode retornar 500, com transação desfeita.

## Exportação e recuperação

Os botões exportam **todos os itens atuais**, inclusive conteúdos locais não importados. CSV tem linhas por nó, UUID, tipo, pai, caminho, campos atuais, tags e campos de origem JSON, conteúdo das aulas e notas vinculadas. JSON usa `format:"lm-curriculum-export"`, `version:1`, com os mesmos dados em estrutura aberta e identificação externa separada dos valores atuais.

O CSV da árvore **não é o CSV da MATRIZ DE ENSINO** e não é aceito por esse importador. Serve para leitura, processamento ou migração em outras ferramentas. O JSON portátil também não é o formato de restauração do backup. Campos CSV que poderiam ser interpretados como fórmulas em planilhas recebem um apóstrofo protetor na exportação; os valores exatos permanecem no JSON e no banco.

Imagens são referências aos arquivos existentes, não binários embutidos nessa exportação portátil. Use o **backup completo V6** para levar imagens, notas, exercícios, avaliações e todo o restante da biblioteca. Esse backup inclui os vínculos de importação e retratos de proteção local; formatos V1–V6 são aceitos na restauração.

Restaurar numa conta sem essas origens preserva as chaves e permite reimportar o CSV sem duplicação. Como a restauração completa é aditiva, restaurar numa conta que já possui a mesma origem cria uma chave `restore-…` para a cópia restaurada, preservando os IDs externos sem substituir o conjunto anterior. Escolha essa chave na lista de origens caso queira atualizar a cópia. Marcadores de exclusão local também são preservados.

## Migração e testes

A migração **006-curriculum-import** adiciona `curriculum_import_sources` e `curriculum_import_nodes`, com chaves por proprietário/origem/ID ou caminho, FKs e índice por item. Não reconstrói tabelas V1, não importa dados automaticamente e não modifica os tópicos existentes ao iniciar o servidor. Excluir um tópico preserva seu ID externo como marcador com referência interna nula.

```powershell
npm run typecheck
npm test
npm run build
npm audit
npx playwright install chromium
npm run test:browser
```

31 testes de servidor incluem o restante da plataforma e casos de CSV com BOM, acentos, Unicode, campos multilinha, aspas, dois separadores, números/datas inválidos, cabeçalhos, extras e proteção de fórmulas. A integração verifica prévia sem escrita, repetição sem duplicação, conflitos, tags/tipo preservados, alterações de domínio, exclusões locais, movimentação de organizadores, transação com falha provocada, lote 540/88, isolamento e restauração em outra conta e na mesma conta.

O teste de navegador cobre rejeição de UTF-8 inválido, leitura do arquivo, prévia, confirmação de mapeamento, descarte explícito de linha inválida, proteção/reaplicação de alteração local e download CSV. Usa conta e banco temporários. Linux/Docker não foram executados nesta máquina.

Arquivos adicionados: `server/src/modules/curriculum-import/{csv,validation,service,routes,backup}.ts`, `server/src/persistence/migrations/006-curriculum-import.ts`, `server/src/{csv,curriculum-import}.test.ts`, `web/src/features/curriculum-import/{Importer.tsx,importer.css}`, este manual e o modelo de cabeçalhos. Composição da API, currículo, backup V6, manifests, README e teste de navegador foram atualizados. Não foi adicionada dependência de execução para CSV.
