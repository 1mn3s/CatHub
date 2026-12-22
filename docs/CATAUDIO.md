# CatAudio — Gravação Local de Áudio e Transcrição Offline

O **CatAudio** é o plugin modular de gravação local e transcrição offline do CatHub, projetado para aulas extensas (2 a 4 horas), reuniões, explicações e anotações por voz, preservando integralmente a filosofia **local-first**.

## Arquitetura e Isolamento

- **Plugin isolado sob demanda**: distribuído como pacote independente (`cataudio.cathub-plugin.json`) em `plugins-workspace/catalog/cataudio/`, executado em `<iframe>` sandbox com ponte `window.CatHub`.
- **Nenhuma biblioteca pesada adicionada ao Core**: o gravador em segundo plano (`web/src/features/audio/BackgroundAudioHost.tsx`) carrega a barra persistente (`BackgroundAudioBar.tsx`) sob demanda (`React.lazy`) apenas quando há uma gravação ativa.
- **Armazenamento local-first e exclusão automática do GitHub Sync**:
  - Gravações: `<DATA_DIR>/cataudio/<userHash>/recordings/` (escrita incremental em disco em formato comprimido Opus/OGG/WebM; nunca mantém gravações longas em RAM).
  - Metadados, marcadores e transcrições: tabelas SQLite dedicadas (`040-cataudio.ts`).
  - Modelos Whisper: `<DATA_DIR>/plugin-resources/cataudio/`, separados das notas e fora do instalador principal.
  - **GitHub Sync**: gravações e modelos nunca são sincronizados automaticamente; apenas transcrições convertidas explicitamente em notas Markdown nativas seguem as configurações de sincronização do usuário.

## Áreas da Interface

1. **Gravador**:
   - Captura de **microfone**, **áudio interno do sistema** ou **ambos simultaneamente** com controle de volume independente por fonte.
   - Seleção de dispositivos de áudio e motor de captura (Nativo **PipeWire/PulseAudio** no Linux, **WASAPI Loopback nativo** via `CatHub.exe` + DirectShow no Windows, ou WebAudio/compartilhamento de áudio do sistema no navegador).
   - Iniciar, pausar, retomar e finalizar gravações, cronômetro (`HH:MM:SS`), medidor visual de nível de áudio, espaço livre em disco com estimativa de horas e marcadores com timestamps durante a captura.
   - Continua gravando em segundo plano enquanto o usuário navega pelo CatHub, com indicador flutuante persistente (`BackgroundAudioBar`) contendo status `REC`/`PAUSADO`, cronômetro, medidor de nível, marcador rápido, pausa/retomada e parada.
2. **Biblioteca**:
   - Lista local com nome, data/horário, duração, tamanho, fonte de áudio, status da transcrição e quantidade de marcadores.
   - Reprodução por streaming HTTP 206 (`Range` requests, sem carregar arquivos longos na RAM), controle de velocidade (`0.5x` a `2x`), navegação pela linha do tempo e marcadores clicáveis.
   - Renomeação inline, exclusão mediante confirmação, exportação do áudio original, importação de arquivos externos (`.opus`, `.ogg`, `.webm`, `.mp3`, `.wav`, `.m4a`, `.flac`, `.aac`) e recuperação de gravações interrompidas.
3. **Transcrições**:
   - Processamento offline via **`whisper.cpp`** (`whisper-cli`) em processo filho isolado após a finalização da gravação (sem processos de IA permanentemente ativos).
   - Suporte a português brasileiro (`pt`), detecção automática (`auto`) e outros idiomas; execução por CPU (com limite configurável de threads) ou aceleração GPU quando disponível.
   - Barra de progresso em tempo real, cancelamento imediato com encerramento da árvore de processos e limpeza de arquivos temporários.
   - Edição manual por segmento, ferramenta de anonimização local (localizar e substituir), observações pessoais e sincronização clicável entre timestamps do texto e reprodução do áudio.
   - Geração de nota Markdown nativa no CatHub, cópia do texto completo e exportação em **MD**, **TXT**, **SRT**, **VTT** e áudio separado.
4. **Configurações**:
   - Diagnóstico honesto de compatibilidade do SO (PipeWire/PulseAudio, DirectShow/WASAPI, `ffmpeg`, `ffprobe`, `whisper.cpp`, GPU, CPU e espaço em disco).
   - Preferências de bitrate Opus (`48`–`128 kbps`), threads CPU, GPU, idioma e caminho opcional do binário `whisper.cpp`.
   - **Gerenciador de Modelos Whisper**: Tiny, Base, Small, Medium e Large v3 Turbo com tamanho exato, checksums **SHA-256 oficiais** do repositório `ggerganov/whisper.cpp` pré-fixados no catálogo, requisitos aproximados de RAM, compatibilidade, download retomável, importação manual `.bin`, validação de integridade (assinatura binária GGML + SHA-256), seleção e exclusão com confirmação.

## Privacidade e Segurança

- Nunca inicia gravações automaticamente e nunca grava de forma oculta.
- Exibe aviso de privacidade e orientação sobre consentimento de terceiros.
- Nenhum áudio ou transcrição é enviado a servidores externos.
- Os logs registram apenas metadados técnicos (ID, duração, tamanho e status), nunca o conteúdo de transcrições ou marcadores.

## Verificação

```bash
# Testes de backend e integração do CatAudio
node --import tsx --test server/src/audio-plugin.test.ts

# Testes de utilitários e build do pacote de plugin
npm --prefix plugins-workspace test
npm --prefix plugins-workspace run build:all

# Teste end-to-end no navegador (requer Chromium do Playwright instalado)
npm run test:audio
```
