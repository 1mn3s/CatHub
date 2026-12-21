# Auditoria de Regressão — GitHub Sync (CatHub v1.12.2)

Data: **21/12/2026**  
Escopo: auditoria pós-estabilização sobre [useGitHubSync.tsx](../web/src/features/github-sync/useGitHubSync.tsx), [service.ts](../server/src/modules/github-sync/service.ts), [repository.ts](../server/src/modules/github-sync/repository.ts), integração com [App.tsx](../web/src/App.tsx) e cobertura automatizada em [github-sync.test.ts](../server/src/github-sync.test.ts) e [githubSync.test.ts](../web/src/features/github-sync/githubSync.test.ts).

Todos os ensaios usaram repositório GitHub simulado em memória (`FakeGitHub`) e bancos/diretórios temporários isolados — nenhuma configuração real nem o vault real foram tocados.

---

## 1. Problemas reproduzidos e comprovados

| # | Área | Evidência reproduzida (antes) | Causa raiz | Correção mínima aplicada |
|---|---|---|---|---|
| **R1** | **Agendamentos redundantes (frontend + backend)** | `timersBeforeStart: 1`, `timersDuringStart: 1` no backend durante `start()`; além disso, o frontend mantinha `syncOnStartup` + `window.setInterval` chamando `syncNow(true)` em paralelo ao agendador autoritativo do backend (`githubSync.schedule`), sem backoff e sem observar `lastSyncAt` de syncs em segundo plano. | Dois agendadores independentes (`useGitHubSync.tsx` e `service.ts`) e ausência de `this.clearSchedule(userId)` em `service.ts:start()`. | `service.ts:start()` limpa o timer pendente (`timersDuringRun: 0`, reagendado no `finally`). `useGitHubSync.tsx` remove os disparos redundantes de `syncNow(true)` e passa a observar passivamente `status`/`lastSyncAt` (incluindo `visibilitychange`), atualizando a UI quando um sync de fundo conclui. |
| **R2** | **Rascunhos locais (`local_page_drafts`) vs importação remota e autosave** | 1) Edição remota sobrescrevia nota com rascunho ativo (`version 1 -> 2`, órfão de `base_version = 1`). 2) **Exclusão remota deletava em cascata (`ON DELETE CASCADE`) o rascunho ativo em `local_page_drafts` (`draftStillExists: false`) — perda silenciosa de dados.** 3) A checagem de `expected` só ocorria *após* `transport.publish()`, podendo publicar commit remoto antes de falhar `LOCAL_CHANGED`. | `LocalLibrary.apply()` verificava `recordHash` da tabela `pages`, mas desconhecia `local_page_drafts` (introduzida na estabilização do editor). | `hasLocalDraft(userId, id)` em `repository.ts` + guarda pré-`publish()` em `service.ts` e atômica dentro da transação SQLite de `apply()`. Notas com rascunho pendente não são sobrescritas nem excluídas em cascata (`draftStillExists: true`, `remote.head` preservado). |
| **R3** | **Edições pendentes e atualização segura de nota aberta pós-pull** | 1) `useGitHubSync.tsx` verificava apenas `saveState !== 'saving'` (ignorando painel dividido e fila pendente `hasUnsaved()`). 2) `refreshLibraryAfterSync` bloqueava atualização do painel principal se qualquer outra nota tivesse pendência, causava **duplo GET** em notas grandes (`>16 MiB`, excluídas do `PageCache`) e exibia toast `404` quando a nota aberta era excluída remotamente. | `hasUnsaved` sem escopo por `id`, falta de `alreadyRefreshedId` em `onSyncedTick` e ausência de tratamento de `404` em `handleSyncedTick`. | `syncNow(true)` verifica `hasUnsaved()`; `refreshLibraryAfterSync` coalesça chamadas concorrentes, usa `hasUnsaved(targetId)`, repassa `refreshedPrimaryId` para `onSyncedTick` e `handleSyncedTick` ignora `404` de nota removida remotamente. |
| **R4** | **Proteção de anexos em conflitos não resolvidos** | Com conflito aberto em nota contendo imagem e `syncImages: false` localmente, `manifest.attachments` removia a imagem (`hasAttachmentInManifestAfter: false`) e `transport.publish()` **apagava o blob `cathub/images/<hash>` da árvore Git remota** (`hasBlobAfter: false`), quebrando a resolução posterior `'remote'`. | `protectedRefs` em `service.ts` protegia `local.issues` e `local.excluded`, mas não protegia conflitos não resolvidos (`unresolvedConflicts`). | `unresolvedConflicts` incluído em `protectedRefs`: anexos remotos de notas em conflito pendente permanecem preservados no manifesto e na árvore Git até a resolução explícita. |
| **R5** | **Latência do event loop na exportação de notas grandes** | Em lote sintético (1× 5 MiB + 4× 1,5 MiB), `monitorEventLoopDelay` mediu **max = 332 ms, p95 = 332 ms, média = 142 ms** (total 1751 ms). | `LocalLibrary.scan()` executava leitura, `sanitize`, múltiplos `recordHash`, `validateProcessedOperation` e gravação de staging sem ceder o event loop; `service.ts` percorria `queue` e `uploadRecord` sem `setImmediate` e recalculava `recordHash` em `operation()`. | `setImmediate` cooperativo entre etapas pesadas (`>= 256 KiB`) em `repository.ts:scan()` e `service.ts:run()`/`uploadRecord`, reutilizando `l.hash` já verificado em `operation(record, row, l.hash)`. Re-medição no mesmo lote: **max = 185 ms (-44%), p95 = 82 ms (-75%), média = 38 ms (-73%)**, tempo total **1494 ms (-15%)**. |

---

## 2. Itens auditados e preservados sem alteração

- **Autenticação GitHub App e BYOA**: Device Flow, isolamento por perfil, validação de Client ID/slug e ausência de `client_secret` intactos.
- **Formato remoto e identidade do workspace**: `cathub-github-sync` v1, `cathub-folder-operation`, `workspaceId`, validação estrita de manifesto/hierarquia/tombstones inalterados.
- **Políticas de anexos e cofre offline**: bloqueio de vídeos e limites de imagem, placeholders `cathub-local:`, criptografia `CATHUBV1` no cofre e limpeza de timers ao bloquear o cofre preservados.
- **Baseline, manifesto, cache derivado e sincronização parcial**: validado que notas `TOO_LARGE`/bloqueadas não avançam baseline nem geram tombstones, e o cache derivado (`github_sync_exports`) evita reexportação e commits duplicados após reinicialização.

---

## 3. Validação executada (repositório simulado + banco temporário)

```bash
./node_modules/.bin/tsc -p web/tsconfig.json --noEmit
./node_modules/.bin/tsc -p server/tsconfig.json --noEmit
node --import tsx --test \
  server/src/github-sync.test.ts \
  server/src/github-byoa-migration.test.ts \
  server/src/local-drafts.test.ts \
  web/src/features/github-sync/githubSync.test.ts \
  web/src/features/library/saveQueue.test.ts \
  web/src/features/library/pageCache.test.ts
```

Resultado: **90/90 testes aprovados, 0 falhas, 0 erros de tipagem**, cobrindo:
- Dois dispositivos isolados (`a` e `b`) com repositório GitHub simulado;
- Modo offline e recuperação após reconexão;
- Conflitos simultâneos, deleção vs edição e proteção de anexos em conflito não resolvido;
- Notas grandes (exportação com `monitorEventLoopDelay`: `elapsed=826ms, max=147ms, p95=98ms, mean=36ms`, sincronização parcial e cache derivado);
- Anexos elegíveis, políticas globais/por anexo e proteção de vídeos;
- Reinicialização limpa e interrupção abrupta (`SIGKILL`) com preservação de `local_page_drafts`, baseline e journal de metadados.
