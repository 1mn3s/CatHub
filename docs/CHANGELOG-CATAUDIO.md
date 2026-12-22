# Changelog — Plugin CatAudio

## Adicionado

- **Plugin standalone `cataudio` (`v1.0.0`)** promovido a suíte oficial em destaque (`server/src/modules/plugins/suites.ts`, `catalog.ts`, `plugins-workspace/catalog/cataudio/`).
- **Migração SQLite `040-cataudio.ts`** com tabelas dedicadas `cataudio_recordings`, `cataudio_markers` e `cataudio_transcriptions` (isoladas das notas e do GitHub Sync).
- **Runtime backend (`server/src/modules/plugin-runtime/audio.ts` e `audio-format.ts`) e Desktop Windows (`src-tauri/src/wasapi_loopback.rs`)**:
  - Detecção de compatibilidade e captura nativa no Linux (PipeWire/PulseAudio via `pactl` + `ffmpeg`) e no Windows (**WASAPI Loopback nativo** via `CatHub.exe --cataudio-wasapi-list` / `--cataudio-wasapi-capture` com `windows` 0.62 + DirectShow + `ffmpeg`), `ffprobe`, `whisper.cpp`, GPU (CUDA/Vulkan/Metal), CPU e espaço livre em disco.
  - Gravação incremental direta em disco (Opus/OGG/WebM com `-flush_packets 1`), pausa/retomada, finalização, recuperação automática após interrupção, importação de áudios externos por streaming, reprodução HTTP 206 (`Range`) e exportação do arquivo original.
  - Gerenciador de modelos Whisper (Tiny, Base, Small, Medium, Large v3 Turbo) via `server/src/modules/resources/catalog.ts` com hashes **SHA-256 oficiais** pré-fixados (`ggerganov/whisper.cpp`), tamanhos exatos e validação de cabeçalho binário GGML.
  - Transcrição offline via `whisper.cpp` em processo filho isolado com progresso em tempo real, detecção automática ou seleção manual de idioma, controle de threads CPU/GPU, cancelamento com encerramento de árvore de processos, edição/anonimização e exportação em Markdown, TXT, SRT e VTT.
- **Gravador em segundo plano e indicador persistente (`web/src/features/audio/`)**:
  - `audioSessionManager.ts`: captura WebAudio (microfone, áudio interno via `getDisplayMedia` e mistura simultânea com volumes independentes + medidor RMS + envio incremental a cada 5s) e controle de captura nativa e reprodução por streaming no host.
  - `BackgroundAudioHost.tsx` e `BackgroundAudioBar.tsx`: barra flutuante persistente carregada sob demanda apenas durante gravações ativas, mantendo a gravação ao navegar por outras áreas do CatHub.
- **Interface CatAudio em 4 áreas (`plugins-workspace/catalog/cataudio/view.tsx`)**: Gravador, Biblioteca, Transcrições e Configurações seguindo o design system do CatHub.
- **Testes e documentação**: `server/src/audio-plugin.test.ts`, `scripts/verify-cataudio.mjs`, `docs/CATAUDIO.md` e atualização de `docs/PLUGIN-ECOSYSTEM.md`.
