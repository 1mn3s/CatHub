# Estabilidade do CatHub Desktop (Tauri 2) no EndeavourOS / Arch Linux (Hyprland, Wayland, NVIDIA Optimus)

Data do diagnóstico: **21/12/2026**  
Escopo: CatHub Desktop `1.12.2` (Tauri 2 + GTK 3 + WebKitGTK 4.1 + backend Node embutido).

---

## 1. Ambiente investigado (evidências coletadas localmente)

| Componente | Valor comprovado no host |
|---|---|
| Distribuição / Kernel | EndeavourOS (`ID_LIKE=arch`), Linux `7.3.9-arch1-1` (`x86_64`) |
| CPU / Memória | Intel Core i5-12450H (12 threads), 16 GB RAM (15 Gi utilizáveis, **0 B swap**) |
| GPU integrada (iGPU) | Intel Alder Lake-P GT1 UHD Graphics (`00:02.0`, driver `i915`, `/dev/dri/card1`, `/dev/dri/renderD128`) |
| GPU dedicada (dGPU) | NVIDIA GeForce RTX 2050 (`01:00.0`, PCI `10de:25ed`, 4096 MiB, `nvidia-open 620.85.02-4`, `nvidia-utils 620.85.02-1`, `/dev/dri/card0`, `/dev/dri/renderD129`) |
| Parâmetros `nvidia_drm` | `modeset=Y`, `fbdev=Y`, `color_pipeline=Y`, `vblank=N` |
| Sessão / Compositor | Hyprland `0.57.2-5`, `XDG_SESSION_TYPE=wayland`, `WAYLAND_DISPLAY=wayland-1`, `EGL_PLATFORM=wayland`, `xorg-xwayland 26.1.0-1` |
| Runtime gráfico / WebView | `gtk3 1:3.24.52-2`, `webkit2gtk-4.1 2.54.5-1` (`2.54.4-1` no momento dos crashes), `mesa 1:26.3.2-2` (`26.3.1-3` no momento dos crashes), `egl-wayland 4:1.1.24-1` |
| Pacote instalado | `cathub 1.12.2-1` (instalado em `2026-12-21 11:33:26`, `/usr/bin/CatHub` linkado dinamicamente a `libwebkit2gtk-4.1.so.0`, `libgtk-3.so.0`, `libgdk-3.so.0`, `libwayland-egl.so.1`, `libX11.so.6`, `libepoxy.so.0`; **sem** link a `libxdo`) |

---

## 2. Diagnóstico comprovado

### 2.1 Crashes reais capturados pelo `systemd-coredump` (`coredumpctl`)

Logo após a instalação do `cathub 1.12.2-1` (`11:33:26`), ocorreram **4 crashes reais** comprovadamente pertencentes ao CatHub (confirmado pelos arquivos mapeados `/home/lmnes/.local/share/com.cathub.desktop/WebKitCache/Version 17/...` nos `NT_FILE` dos coredumps):

| Hora (`2026-12-21`) | PID | Executável | Sinal / Thread | Tamanho | Evidência |
|---|---:|---|---|---:|---|
| `11:48:03` | `9821` | `/usr/lib/webkit2gtk-4.1/WebKitWebProcess` | `SIGABRT` (`SI_TKILL`), thread principal (`WebProcessMain` -> `WTF::RunLoop::run` -> `g_main_context_dispatch`) | 54,7 MiB | Mesma cadeia exata em `libwebkit2gtk-4.1.so.0 + 0x2a6b6d8` |
| `12:28:58` | `22064` | `/usr/lib/webkit2gtk-4.1/WebKitWebProcess` | `SIGABRT` (`SI_TKILL`), thread principal | 46,8 MiB | Mesma cadeia exata em `libwebkit2gtk-4.1.so.0 + 0x2a6b6d8` |
| `13:05:38` | `27719` | `/usr/lib/webkit2gtk-4.1/WebKitWebProcess` | `SIGABRT` (`SI_TKILL`), thread principal | 50,3 MiB | Mesma cadeia exata em `libwebkit2gtk-4.1.so.0 + 0x2a6b6d8` |
| `13:40:30` | `37482` | `/usr/lib/webkit2gtk-4.1/WebKitWebProcess` | `SIGSEGV` (`SEGV_ACCERR`), `TID 39961 (WebCore: Worker)` | 101,3 MiB | Crash em thread Worker com picos de dump de 4,3 GiB em `systemd-coredump` |

**Fatos críticos provados pelos coredumps e `eglinfo -B`:**
1. **Zero crashes** no binário Rust (`/usr/bin/CatHub`), no backend `node` embutido ou em `WebKitGPUProcess`: todas as 4 quedas foram em `WebKitWebProcess`.
2. **Tensão híbrida Intel + NVIDIA / GBM / EGL / DMA-BUF**:
   - No `eglinfo -B`, a plataforma GBM selecionou a dGPU NVIDIA (`NVIDIA GeForce RTX 2050`, `/dev/dri/card0`, `10de:25ed`) enquanto o Mesa registrou:
     - `MESA-EGL: warning: pci id for fd 26: 10de:25ed, driver (null)`
     - `MESA-EGL: warning: egl: failed to create dri2 screen`
   - Dentro do mesmo `WebKitWebProcess` (`PID 9821` e `37482`), foram carregados **simultaneamente**:
     - Stack Mesa/Intel: `anon_inode:i915.gem`, `/usr/lib/gbm/dri_gbm.so`, `/usr/lib/libEGL_mesa.so.0.0.0`, `/usr/lib/libgallium-26.3.1-arch1.3.so`
     - Stack NVIDIA proprietário/open: `/usr/lib/libEGL_nvidia.so.620.85.02`, `/usr/lib/libnvidia-glsi.so.620.85.02`
   - A execução ocorreu em Wayland nativo (`WAYLAND_DISPLAY=wayland-1`, `XDG_SESSION_TYPE=wayland`, `DISPLAY=:0` ativo, sem `GDK_BACKEND` e sem fallback `WEBKIT_*`).
3. **Pressão de memória sem swap**: o host tem `0 B` de swap e 16 GB de RAM; dumps de `WebKitWebProcess` atingiram 3,8–4,3 GiB de pico no `systemd-coredump`.
4. **Lacunas estruturais encontradas no código do CatHub `1.12.2`**:
   - `src-tauri/src/main.rs` não registrava versão do GTK/WebKitGTK, backend GDK ativo, nós DRM, status do sandbox ou sinais `web-process-terminated` / `load-failed` nem monitorava `WebKitGPUProcess` ou morte inesperada do backend Node pós-inicialização.
   - `WindowEvent::CloseRequested` não era interceptado para confirmar a persistência da fila de autosave (`SaveQueue.flushAll()`) e drenagem de escritas HTTP antes de encerrar o backend Node; além disso, `SIGTERM`/`SIGINT` no Linux não acionavam o encerramento ordenado.
   - Não existia lock por `DATA_DIR`: abrir uma segunda instância com a porta `43187` ocupada abria silenciosamente um **segundo backend Node na porta `45187` apontando para o mesmo `DATA_DIR`** (risco de contenção de SQLite/cofre/GitHub Sync) e não havia retry para corrida `EADDRINUSE`.
   - `scripts/verify-linux-desktop.sh` exportava incondicionalmente `WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS=1` e `WEBKIT_DISABLE_DMABUF_RENDERER=1`.
   - `packaging/arch/PKGBUILD.in` exigia `xdotool` (X11) como dependência rígida apesar de `/usr/bin/CatHub` não linkar `libxdo`.

---

## 3. Separação de falhas por processo / camada

Todos os eventos de diagnóstico em `cathub-debug.log` (e falhas críticas em `cathub-desktop-error.log`) passam a identificar explicitamente a camada:

| Escopo no log | Processo / Camada | O que captura |
|---|---|---|
| `[desktop.rust]` | Processo host Rust / Tauri | Panics com thread, bootstrap GTK/WebKitGTK/DRM, lock de instância duplicada, porta ocupada, handshake de fechamento ordenado, `SIGTERM`/`SIGINT` |
| `[desktop.node]` | Backend Node embutido (`cathub-runtime.log`) | Spawn/PID/porta, falha na subida com tail do `cathub-runtime.log`, retry de `EADDRINUSE`, morte inesperada em runtime (exit code/sinal), encerramento ordenado |
| `[desktop.webkit.web]` | `WebKitWebProcess` | `sandbox_enabled`, `hw_accel_policy`, `web-process-terminated` (`CRASHED` / `EXCEEDED_MEMORY_LIMIT` / `TERMINATED_BY_API`), `load-failed`, recarga única segura |
| `[desktop.webkit.gpu]` | `WebKitGPUProcess` | Detecção de PIDs `WebKitGPUProcess` via `/proc` e alerta imediato se reiniciar ou desaparecer inesperadamente |
| `[client.window.error]` / `[client.console.error]` / `[client.react.errorBoundary]` | JavaScript / React no WebView | Erros JS, promises rejeitadas e React ErrorBoundary com `processLayer: "renderer"` |
| `[client.gpu.webglcontextlost]` / `[client.gpu.webglcontextrestored]` | Contexto GPU/WebGL no WebView | Perda/restauração de contexto WebGL sem alocar contexto sintético (`processLayer: "gpu"`) |

---

## 4. DMA-BUF, aceleração gráfica e diferenças entre Wayland nativo e XWayland

Símbolos validados diretamente em `/usr/lib/libwebkit2gtk-4.1.so.0` (`2.54.5-1`) e `/usr/include/webkitgtk-4.1/webkit/`:
- `WEBKIT_DISABLE_DMABUF_RENDERER` (suportado em WebKitGTK `>= 2.42`)
- `WEBKIT_DMABUF_RENDERER_FORCE_SHM` (suportado em WebKitGTK `>= 2.46`)
- `WEBKIT_DMABUF_RENDERER_DISABLE_GBM` (suportado em WebKitGTK `>= 2.46`)
- `WEBKIT_SKIA_ENABLE_CPU_RENDERING` (suportado em WebKitGTK `>= 2.46`)
- `WEBKIT_WEB_RENDER_DEVICE_FILE` (seleciona nó DRM específico, ex.: `/dev/dri/renderD128` Intel)
- `WebKitHardwareAccelerationPolicy::Always` / `Never` (`OnDemand` marcado como obsoleto na 2.54)
- Sandbox (`bubblewrap` + `xdg-dbus-proxy`, já nas dependências do pacote `webkit2gtk-4.1` no Arch): **mantido ativo por padrão em todos os modos**.

| Aspecto | Wayland nativo (`GdkWaylandDisplay`) | XWayland (`GDK_BACKEND=x11`, `GdkX11Display`) |
|---|---|---|
| Escala HiDPI / fracionária | Nativa no Hyprland (texto nítido) | Pode ficar borrado se XWayland escalar bitmap |
| Caminho DMA-BUF / EGL | Exporta/importa DMA-BUF diretamente com o compositor Wayland; em híbridos Intel+NVIDIA, GBM pode misturar `libEGL_mesa` e `libEGL_nvidia` | Usa X11/GLX/EGL via XWayland; evita bugs de negociação DMA-BUF/explicit-sync no protocolo Wayland |
| Latência / custo | Menor overhead quando estável | Camada extra do servidor XWayland |
| Sandbox WebKitGTK | Ativo | Ativo |

---

## 5. Fallback gráfico opt-in e reversível (sem desativar sandbox e sem flags Electron/Chromium)

Por padrão (`auto`), o CatHub **não altera** o backend gráfico nem variáveis do WebKitGTK. Qualquer fallback é **opt-in**, **validado em tempo de execução** antes de ser aplicado e **100% reversível**.

### Modos disponíveis (`--graphics-mode=<modo>`, `CATHUB_LINUX_GRAPHICS_MODE=<modo>` ou `LINUX_GRAPHICS_MODE=<modo>` em `cathub-paths.ini`)

| Modo | Validação prévia | Efeito (GTK/WebKitGTK puro) | Sandbox |
|---|---|---|---|
| `auto` (padrão) | — | Comportamento nativo (Wayland em sessão Wayland, DMA-BUF padrão) | **Ativo** |
| `shm` | `WebKitGTK >= 2.46` | `WEBKIT_DMABUF_RENDERER_FORCE_SHM=1` (mantém Wayland nativo, evita import/export DMA-BUF GPU) | **Ativo** |
| `no-dmabuf` | `WebKitGTK >= 2.42` | `WEBKIT_DISABLE_DMABUF_RENDERER=1` (mantém Wayland nativo sem renderer DMA-BUF) | **Ativo** |
| `xwayland` | `DISPLAY` presente e socket `/tmp/.X11-unix/X*` existente | `GDK_BACKEND=x11` (recusa aplicar se X11/XWayland não estiver ativo) | **Ativo** |
| `software` | `WebKitGTK >= 2.42` (+ Skia CPU em `>= 2.46`) | `WEBKIT_DISABLE_DMABUF_RENDERER=1`, `WEBKIT_SKIA_ENABLE_CPU_RENDERING=1`, `HardwareAccelerationPolicy::Never` | **Ativo** |

### Seleção opcional de GPU em laptops híbridos (Optimus)
- `--render-device=/dev/dri/renderD128` (ou `CATHUB_LINUX_RENDER_DEVICE` / `LINUX_RENDER_DEVICE` em `cathub-paths.ini`): valida que o caminho está em `/dev/dri/renderD*`, existe e tem permissão de leitura antes de definir `WEBKIT_WEB_RENDER_DEVICE_FILE`. Permite fixar o WebKitGTK na iGPU Intel (`renderD128`) mantendo Wayland nativo e aceleração por hardware.

### Como reverter
- Basta abrir `cathub` normalmente (sem flag/variável), passar `--graphics-mode=auto` ou remover `LINUX_GRAPHICS_MODE` / `LINUX_RENDER_DEVICE` do `cathub-paths.ini`.

---

## 6. Matriz de testes — Wayland / X11 e NVIDIA

Execute sempre com perfil isolado (`CATHUB_DATA_DIR=$(mktemp -d)`) para preservar os dados reais e o GitHub Sync.

| ID | Sessão / Backend | GPU / Render Node | Modo gráfico | Sandbox | Cenário verificado | Critério de aprovação |
|---|---|---|---|---|---|---|
| **M1** | Hyprland Wayland nativo | Optimus padrão (Intel + RTX 2050) | `auto` | Ativo (`true`) | Abertura, edição de nota longa, rolagem, troca de abas por 10 min | Zero `WebKitWebProcess` `SIGABRT`/`SIGSEGV`; `gdk_display=GdkWaylandDisplay`; `sandbox_enabled=true` |
| **M2** | Hyprland Wayland nativo | Pinado na iGPU Intel (`renderD128`) | `auto` + `--render-device=/dev/dri/renderD128` | Ativo (`true`) | Mesma carga de M1 sem misturar NVIDIA EGL no WebKit | `render_device=/dev/dri/renderD128` no log; sem erros GBM/dri2 NVIDIA |
| **M3** | Hyprland Wayland nativo | Optimus padrão | `shm` | Ativo (`true`) | Fallback leve sem DMA-BUF GPU | `WEBKIT_DMABUF_RENDERER_FORCE_SHM=1` aplicado; Wayland nativo mantido; sem artefatos/crashes |
| **M4** | Hyprland Wayland nativo | Optimus padrão | `no-dmabuf` | Ativo (`true`) | Fallback sem renderer DMA-BUF | `WEBKIT_DISABLE_DMABUF_RENDERER=1` aplicado; Wayland nativo mantido; zero crash |
| **M5** | Hyprland via XWayland | Optimus padrão | `xwayland` | Ativo (`true`) | Isolar bugs do protocolo Wayland DMA-BUF | `gdk_display=GdkX11Display`; validação de `DISPLAY` aprovada; sem crash |
| **M6** | Hyprland Wayland ou X11 | CPU / fallback extremo | `software` | Ativo (`true`) | Reprodução quando drivers EGL/GBM falham | `hw_accel_policy=Never`; renderização estável sem GPU |
| **M7** | X11 nativo ou Xvfb (CI) | `llvmpipe` / X11 | `auto` / `no-dmabuf` | Ativo (host) | `scripts/verify-linux-desktop.sh` | Smoke completo, saúde HTTP, sem flag Chromium/Electron |
| **M8** | Qualquer sessão | Qualquer GPU | `auto` | Ativo (`true`) | **Encerramento ordenado**: digitar texto novo e fechar imediatamente (`Super+Q` / `SIGTERM`) | Log confirma `POST /api/internal/flush-ack`, `activeWrites=0`, `Persistência local confirmada`, `closeDb()` e nota intacta ao reabrir |
| **M9** | Qualquer sessão | Qualquer GPU | `auto` | Ativo (`true`) | **Instância duplicada** no mesmo `DATA_DIR` | 2ª instância detecta `.cathub-instance.lock`, foca a janela existente, sai com código `0` sem tocar SQLite/cofre/GitHub Sync |
| **M10** | Qualquer sessão | Qualquer GPU | `auto` | Ativo (`true`) | **Porta `43187` ocupada** por outro processo local em perfil novo | Log registra porta ocupada, seleciona `45187`/livre (ou retry `EADDRINUSE`), app inicia sem perda de dados |
| **M11** | Qualquer sessão | Qualquer GPU | `auto` | Ativo (`true`) | **Reversibilidade**: abrir com `--graphics-mode=no-dmabuf`, fechar e reabrir com `cathub` | Volta para `graphics_mode=auto` sem resíduos em disco |

---

## 7. Procedimento de reprodução e coleta de diagnóstico

### 7.1 Coletar diagnóstico do ambiente sem abrir janela
```bash
cathub --diagnostics
eglinfo -B
ls -la /dev/dri /dev/dri/by-path
cat /sys/module/nvidia_drm/parameters/modeset /sys/module/nvidia_drm/parameters/fbdev
coredumpctl list --no-pager | grep -iE 'CatHub|WebKit'
```

### 7.2 Executar verificação automatizada em perfil isolado (sem tocar dados pessoais)
```bash
# Wayland nativo (padrão com sandbox ativo)
./scripts/verify-linux-desktop.sh --bin /usr/bin/CatHub --mode wayland --graphics-mode auto --skip-package-checks

# Wayland com fallback leve SHM (opt-in)
./scripts/verify-linux-desktop.sh --bin /usr/bin/CatHub --mode wayland --graphics-mode shm --skip-package-checks

# Wayland fixando render node Intel (Optimus)
./scripts/verify-linux-desktop.sh --bin /usr/bin/CatHub --mode wayland --graphics-mode auto --render-device /dev/dri/renderD128 --skip-package-checks

# XWayland (opt-in)
./scripts/verify-linux-desktop.sh --bin /usr/bin/CatHub --mode xwayland --graphics-mode xwayland --skip-package-checks
```

### 7.3 Reproduzir e inspecionar queda vs encerramento ordenado manualmente
1. Inicie em um perfil temporário isolado:
   ```bash
   TEST_DATA=$(mktemp -d /tmp/cathub-repro-XXXXXX)
   CATHUB_DATA_DIR="$TEST_DATA" cathub
   ```
2. Crie ou edite uma nota e feche a janela imediatamente (`Super+Q` no Hyprland ou clique no botão fechar).
3. Verifique a confirmação de persistência e os logs separados por processo:
   ```bash
   grep -E 'desktop\.(rust|node|webkit\.web|webkit\.gpu)|server\.shutdown|client\.gpu' "$TEST_DATA/logs/cathub-debug.log"
   ```
4. Para testar instância duplicada: com o primeiro `CATHUB_DATA_DIR="$TEST_DATA" cathub` aberto, execute o mesmo comando em outro terminal e confirme que a segunda instância encerra imediatamente preservando o PID/porta original.
5. Para testar porta ocupada: ocupe `127.0.0.1:43187` com `python3 -m http.server 43187 --bind 127.0.0.1` e abra `CATHUB_DATA_DIR=$(mktemp -d) cathub`; verifique em `.cathub-instance.json` que a aplicação subiu na porta `45187` (ou livre).
6. Caso ocorra crash de WebView durante uso real, inspecione o coredump e diferencie a origem:
   ```bash
   coredumpctl list --no-pager | tail -n 10
   coredumpctl info <PID> --no-pager
   ```
