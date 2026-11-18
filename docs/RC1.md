# Cat Hub — revisão integrada RC1

## Estado e base

Auditoria iniciada no HEAD limpo `0873a6776bcd0e285cac0c5afc44ab04336ef393`
de `fix/ollama-connection-states`, idêntico ao remoto após fetch. Criada a branch
`fix/cat-hub-rc1`. Nenhuma alteração local anterior, inclusive do Antigravity,
foi sobrescrita. Sem stash, reset, clean, force push, tag ou merge automático.

O código de todos os PRs anteriores já está integrado por ancestralidade:
26 commits exclusivos desde `main` (`a8311f8`) até #7. Não foi necessário criar
merges artificiais nem cherry-pick dos mesmos commits para testar o conjunto.

| PR | Base | Head auditado | Estado GitHub observado |
| --- | --- | --- | --- |
| [#1](https://github.com/1mn3s/Catstudy/pull/1) | main | `e0bd21d` | Aberto, rascunho, MERGEABLE/CLEAN |
| [#2](https://github.com/1mn3s/Catstudy/pull/2) | refactor/catstudy-lean-dashboard-v3 | `1f938eb` | Aberto, rascunho, MERGEABLE/CLEAN |
| [#3](https://github.com/1mn3s/Catstudy/pull/3) | feature/cat-chat-v1 | `076dc93` | Aberto, rascunho, MERGEABLE/CLEAN |
| [#4](https://github.com/1mn3s/Catstudy/pull/4) | refactor/cat-chat-v1.1 | `b3565e4` | Aberto, rascunho, MERGEABLE/CLEAN |
| [#5](https://github.com/1mn3s/Catstudy/pull/5) | feature/model-manager-v2 | `bf1f860` | Aberto, rascunho, MERGEABLE/CLEAN |
| [#6](https://github.com/1mn3s/Catstudy/pull/6) | feature/model-manager-v2-ui | `7c88d9b` | Aberto, rascunho, MERGEABLE/CLEAN |
| [#7](https://github.com/1mn3s/Catstudy/pull/7) | fix/model-manager-v2.1 | `0873a67` | Aberto, rascunho, MERGEABLE/CLEAN |

`merge-base --is-ancestor` foi bem-sucedido para todas as bases/heads. Os 26
patch-ids dos commits exclusivos são distintos: não há duplicação exata de
patch identificada. Isso não prova ausência de sobreposição semântica; a revisão
do código confirma o cliente Ollama e gerenciador compartilhados, sem outro
backend de IA ou histórico paralelo introduzido. Os commits incrementais de
correção/documentação não foram apagados por parecerem semelhantes.

## Bugs confirmados e correções

| Problema | Correção |
| --- | --- |
| Chat exportava backup mas não podia restaurá-lo | Importação validada, aditiva e transacional |
| V6 omitia imagem ausente, produzindo arquivo aparentemente completo | Exportação falha com orientação, sem omitir o problema |
| Importação V6 podia ler corpo chunked excessivo antes de validar tamanho | Limite de 60 MiB aplicado antes do parser, além dos checks existentes |
| Só primeiras 50 conversas e primeiras 100 mensagens disponíveis na UI | Carregar mais conversas; últimas 100 mensagens com acesso às anteriores |
| Atualização da lista filtrada podia remover metadados da conversa ativa | Seleção preservada independentemente da página atual |
| Dropdown lateral podia exibir a primeira conversa do filtro enquanto o histórico era de outra | Opção explícita para conversa selecionada fora do filtro |
| Respostas antigas de busca/reload podiam substituir dados mais recentes | Revisões de requisição e verificação de conversa ativa |
| Reload inicial duplicado podia descartar uma página recém-carregada | Filtros já solicitados não disparam outro primeiro-page load atrasado |
| Lista de modelos de endpoint anterior podia retornar após troca de configuração | Resultado antigo descartado por revisão/endpoint; lista obsoleta limpa em falha |
| Tela vazia dizia “Conectado” por configuração salva | Texto de modelo configurado, sem afirmar conectividade |
| Identificador de modelo do Chat aceitava sintaxe de URL | URLs e segmentos `..` rejeitados; referências locais/HF preservadas |
| Identidade principal ainda tinha nomes LM Study Hub/CatStudy V3 | Cat Hub no título HTML, descrição, README, rodapé, health, log e seed de perfis novos |

Falhas de envio mantêm o rascunho e mensagens já carregadas; nenhuma resposta
parcial é promovida a mensagem concluída. O contexto é compartilhado entre
lateral e expandido, preservando seleção, rascunho e histórico nessa alternância.
Não há promessa de recuperar um rascunho após fechar/recarregar o navegador:
rascunhos e conversas temporárias continuam em memória. Falhas de rede não
apagam dados do servidor; histórico pode ser recarregado quando a rede voltar.

## Importação do Cat Chat

POST `/api/chat/import`, autenticado ou associado ao proprietário PERSONAL_LOCAL,
exige Origin válido e persistência previamente habilitada pelo proprietário.
Não exige IA ON e não muda endpoint, modelo padrão ou consentimento. Recusa
importação durante geração ativa do mesmo proprietário.

Aceita os formatos existentes:

- `cat-chat-backup`, version 1: `exportedAt` e `conversations`, cada uma com mensagens.
- `cat-chat-conversation`, version 1: `exportedAt`, `conversation` e `messages`.

A interface em Configurações → Cat Chat → configuração/persistência oferece
seleção de JSON e confirmação explícita de adição. Novos IDs de conversa e
mensagem são gerados; referências internas são remapeadas. Ordem, papel,
conteúdo, modelo, arquivamento e timestamps são preservados. Origem/owner do
arquivo não são aceitos: tudo pertence ao proprietário da sessão atual.
Importações repetidas criam cópias; nada existente é substituído. Mesmo uma
exportação individual temporária passa a persistente por essa ação confirmada.

Exemplo de resposta:

```json
{
  "ok": true,
  "importedConversations": 1,
  "importedMessages": 125,
  "mapping": [{ "originalId": "id-original", "id": "novo-id" }]
}
```

O exemplo abrevia IDs; na API são identificadores válidos de 36 caracteres.
Validação exige campos conhecidos, IDs únicos, referência da mensagem à conversa,
posições contíguas a partir de 1, papéis user/assistant, modelos locais, timestamps
ISO e limites. Não aceita mensagens system, instruções de ferramentas, credenciais
ou configurações de runtime. O texto é dado, renderizado pelo sanitizador existente.

Limites: 64 MiB por corpo, 1.000 conversas, 1.000 mensagens por conversa,
10.000 mensagens/10 milhões de caracteres Unicode no conjunto. Conteúdo de
usuário até 4.000 unidades UTF-16 e assistente até 16.000, consistentes com o Chat
atual. A soma com dados existentes deve permanecer dentro da capacidade global
exportável. Toda validação precede a transação; inserções são atômicas e rollback
remove também conversas parcialmente inseridas. Falhas não alteram dados anteriores.

Sem sessão: 401; Origin ausente/inválido: 403; JSON/schema inválido: 400; corpo
ou capacidade excessiva: 413; persistência OFF/geração ativa: 409. Os limites
normais de requisições do Chat continuam 24.000 bytes; só import tem o limite maior.

Nenhuma migração foi necessária: tabelas 001–008 preservadas. O histórico antigo
de IA continua separado das threads. Settings/consentimento não são restaurados
por um arquivo externo e pesos Ollama nunca fazem parte da exportação do Chat.

## Cat Study V6 e recuperação do Hub

O formato `lm-study-hub-backup` V6 permanece inalterado e aceita versões 1–6
como antes. Identificadores técnicos legados, arquivos `study-hub.sqlite`, chaves
de localStorage e nomes de diretório não foram renomeados para evitar quebrar
instalações. A UI agora chama esse arquivo de Backup do Cat Study, não backup
completo do Hub: ele contém biblioteca/currículo/exercícios/avaliações/dashboard,
não conversas do Cat Chat nem configurações de IA.

O título de boas-vindas novo usa Cat Hub somente no seed de perfis novos.
Títulos e conteúdos já existentes não foram renomeados ou migrados.

Auditoria do V6: remapeia IDs, mantém propriedade, adiciona dados sem sobrescrever,
valida hierarquia, usa transação para todos os módulos e remove arquivos preparados
quando a restauração falha. Há limites de páginas/imagens/JSON; excedê-los exige
cópia verificada do diretório, não truncamento silencioso. A nova falha para anexo
ausente exige corrigir/localizar o arquivo e conservar o diretório antes de repetir.

Procedimento recomendado antes da integração, a ser executado pelo operador:

1. Exportar V6 e Chat V1 separadamente; exportar individualmente conversas temporárias
   que devam sobreviver ao encerramento. Guardar os arquivos fora do Git.
2. Pausar escritas/encerrar o Hub. Executar o backup verificado do diretório via
   `npm run backup:local`, conferindo DATA_DIR e espaço de destino. Não foi executado
   contra dados pessoais nesta etapa.
3. O script usa SQLite backup (inclui WAL), copia uploads, rejeita symlinks, verifica
   hashes antes/depois e valida integridade/FKs da cópia. SQLite e uploads não
   compartilham transação; por isso é obrigatório pausar as escritas.
4. Restaurar a cópia em outro diretório e apontar uma instância de teste para ela.
   Validar proprietário, biblioteca, imagens, Chat, preferências e integridade.
   Nunca testar restauração sobre o diretório pessoal em uso.
5. Só substituir dados reais após aprovação explícita e com a cópia original retida.

O backup completo de diretório cobre dados SQLite persistentes e uploads dos dois
módulos; não inclui modelos instalados no armazenamento próprio do Ollama nem
threads temporárias em RAM. Um futuro formato de backup do Hub poderá empacotar
manifesto versionado e exports por módulo, mantendo leitores V6/Chat V1 e consentimento
separado. Esse novo formato unificado não foi fingido como existente.

## Paginação e estados do Chat

API conserva `limit`, `offset`, `total`. UI usa páginas de 50 conversas e 100
mensagens. A conversa abre no trecho mais recente; “Carregar mensagens anteriores”
permite chegar ao início sem renderizar 1.000 mensagens de uma vez. Há indicação
de quantidade carregada. Carregar mensagens antigas não força scroll ao fim.
O botão compartilhado de paginação funciona no lateral e no expandido.

Não há cursor transacional entre múltiplas requisições: alterações concorrentes
de outra janela podem exigir atualização da lista. IDs duplicados entre páginas
são descartados na UI. Temporárias continuam limitadas a 20 por proprietário,
1 hora de inatividade e memória; persistência é opt-in. Importar não ativa IA.

A revisão de ModelManager conserva a separação configuração/conexão do PR #7.
Instalação exige verificação atual do servidor; nenhuma inferência testa conexão.
Chat model selector/listagem não transforma modelo salvo em prova de conexão.
Mensagens de erro de listagem usam o diagnóstico seguro de `/api/tags` existente.

## Ollama real no Windows

Em 18/11/2026 UTC, o runtime local respondeu:

| Chamada direta | Resultado |
| --- | --- |
| `127.0.0.1:11434/api/version` | HTTP 200, **0.40.16** |
| `/api/tags` | HTTP 200, `qwen3:0.6b` já instalado, 522.653.767 bytes |
| `/api/ps` | HTTP 200, nenhum modelo executando no primeiro probe |

`scripts/verify-ollama-local.mjs` iniciou **outro Cat Hub com banco temporário**,
allowlist explícita para esse runtime e porta aleatória. Comparou endpoint,
versão e nomes retornados pelo Hub com os endpoints diretos: coincidem. No Chrome,
confirmou Não verificado sem verde → Conectado após três checks, e consultou
metadados reais do Hermes 3 Q4_K_M no HF mediante consentimento explícito da tela.
Não clicou em instalar; nenhuma requisição de pull/delete foi feita.

Evidências locais ignoradas pelo Git: `artifacts/rc1-ollama-evidence.json` e
`artifacts/rc1-real-ollama.png`. Contêm somente o resumo do teste e uma captura
do perfil temporário, sem export de conversas pessoais ou credenciais.

Foi solicitada autorização para inferência curta/cancelamento/nova tentativa
usando o modelo existente. Até a entrega, **sem autorização recebida**, esses
testes não foram executados. Não houve download/exclusão de pesos, seleção de
padrão pessoal ou inicialização/reinício do daemon Ollama.

O harness possui modo `--infer`, exclusivamente para execução posterior após
autorização. Usa perfil temporário, modelo já instalado, inferência curta,
cancelamento e nova tentativa; reinicia somente o Hub temporário e verifica o
histórico. A última inferência bloqueia fetch externo no processo do Hub, aceitando
somente loopback. Isso não desconecta Windows/roteador e não intercepta tráfego
do próprio Ollama: **offline físico completo permanece não homologado**. Se novos
pesos forem necessários, apresentar licença, download e disco antes de pedir
aprovação; não há instalação automática nesse script.

## Validação

- `npm run typecheck`: aprovado.
- `npm test`: **99 servidor + 14 frontend = 113 aprovados**.
- `npm run build`: aprovado.
- `npm run test:browser`: **sete suítes aprovadas**, incluindo RC1.
- `node scripts/verify-ollama-local.mjs`: aprovado, somente conexão/metadados.
- Após os ajustes finais de seleção fora do filtro e reload inicial, o build web
  e os E2Es RC1/Chat foram repetidos; o último ajuste de reabertura também passou
  no E2E RC1. Capturas de viewport foram inspecionadas visualmente.

Novos testes: roundtrip com 125 mensagens, remapeamento de todos os IDs, modelos,
datas/arquivamento, persistência após reabrir SQLite, isolamento entre proprietários,
dados anteriores preservados, múltiplos formatos V1, esquema inválido/duplicatas,
referências/posições/papéis inválidos, tamanho, capacidade, rollback por falha SQL,
paginação de 57 conversas, limites e continuidade das mensagens, V6 independente
e anexo ausente. As suítes anteriores verificam migrações, uploads, notas/editor,
avaliações, ModelManager, consentimento/Origin/SSRF e PERSONAL_LOCAL.

Novo E2E: 60 conversas e 125 mensagens; acesso a páginas restantes, conversa ativa
preservada após filtro, rascunho após falha HTTP, alternância lateral/expandido,
importação aditiva por arquivo, temas e mobile sem overflow ou inferência.
Windows/Node 24/Chrome foram usados. Mobile é emulação de viewport 390×844, não
teste em aparelho físico. Linux, macOS, Docker, GPU e sincronização entre dispositivos
não foram homologados. Local-first continua sem prometer sincronização/offline do
frontend que ainda não existem.

## Bundle e arquivos

Comparação Vite com a mesma instalação de dependências; kB decimal bruto/gzip.
Valores do build final. Nenhuma dependência nova.

| Chunk | Base 0873a67 | RC1 |
| --- | --- | --- |
| Entrada principal | 303,70 / 95,18 | 306,40 / 96,05 |
| ChatPrimitives | 19,80 / 6,13 | 21,44 / 6,62 |
| CatChatLateral | 3,34 / 1,26 | 3,59 / 1,33 |
| CatChatWorkspace | 8,75 / 2,85 | 8,79 / 2,86 |
| ModelManager | 25,25 / 8,33 | 25,25 / 8,33 |
| Editor compartilhado | 420,43 / 133,64 | 420,43 / 133,64 |

Criados: `chat/backup.ts`, `chat-backup.test.ts`, `verify-rc1.mjs`,
`verify-ollama-local.mjs`, `CHANGELOG.md` e este relatório. Alterados: serviço,
repositório/rotas/validação do Chat; exportação/rota de backup V6; ChatContext,
ChatPrimitives, controles de paginação lateral/expandido; App/HTML/health/log,
README e script test:browser. Nenhum arquivo removido. Migrações 001–008,
lockfile, armazenamento pessoal, CSS/layout do Antigravity e cliente Ollama
preservados. App foi auditado sem reescrita ampla; só identidade/escopo do backup
mudaram. O controle repetido de paginação foi compartilhado; não há necessidade
de outra camada global de estado ou dependência de UI.

## Versionamento e integração segura

RC1 está **em preparação**, sem publicação/tag ou alteração automática de main.
Versão atual de package.json/workspaces/APP_VERSION continua `2.0.0-alpha.6`.
Proposta de próxima promoção: `2.0.0-rc.1`, depois `rc.2` se houver correções,
e `2.0.0` somente após homologação. No commit de promoção, atualizar em conjunto
package.json raiz, server/web, lockfile e server/src/version.ts; conferir health,
build e changelog antes de criar tag assinada/aprovada. Não versionar pesos,
DBs, exports ou screenshots contendo dados pessoais.

Plano para o mantenedor, sem execução automática:

1. Rever/aprovar #1; integrar preservando a ancestralidade (merge commit), evitando
   squash/rebase isolados que reescrevam a identidade dos commits desta cadeia.
2. Para cada próximo PR #2 → #3 → #4 → #5 → #6 → #7: retarget para main já integrada,
   conferir diff exclusivo, conflitos, checks e aprovação antes do merge manual.
   Se a política exigir squash, reconstruir conscientemente as bases seguintes e
   revisar conteúdo; nunca fazer force push automático nos branches dos agentes.
3. Retarget deste PR RC1 sobre a main integrada, confirmar somente as correções
   desta etapa no diff e repetir testes se as bases/conteúdo mudarem.
4. Antes de promover versão, concluir o teste físico autorizado de inferência,
   documentar seus limites e executar restauração de cópia temporária da instalação
   alvo. Fixtures aprovadas não substituem homologação de dados/hardware reais.
5. Manter tag/commit de código anterior e backup verificado. Em rollback, abrir
   checkout/worktree do código anterior e apontar para uma **cópia** validada dos
   dados. Mesmas migrações não garantem toda semântica de downgrade; validar a cópia
   antes de trocar serviço. Nenhum reset destrutivo ou sobrescrita de dados reais.

Recomendação: aceitar o PR como candidato de estabilização para revisão, mantendo
release e integração condicionados às aprovações e à recuperação ensaiada. RAG,
web search, Locally Uncensored, VS Cat, novos provedores e edição automática de
notas permanecem fora do escopo.
