# CatStudy Desktop — protótipo Tauri 2

Status: integração inicial em branch de desenvolvimento; não validada em Windows ou Linux. Não é um instalador distribuível.

## Executar a partir do checkout

1. Instale Node.js 22.12+, Rust estável e os pré-requisitos da plataforma: https://v2.tauri.app/start/prerequisites/
2. Feche outras instâncias CatStudy que usem o mesmo DATA_DIR.
3. Na raiz do projeto execute:

```sh
npm ci
npm run backup:local
npm run build
cargo run --manifest-path src-tauri/Cargo.toml
```

O launcher abre uma janela WebView independente, inicia o Node diretamente com PERSONAL_LOCAL e endereço 127.0.0.1 em porta dinâmica, espera /api/health e encerra o processo auxiliar na saída normal. Não concede capacidades IPC ao conteúdo. Mantém o DATA_DIR e as configurações do servidor existentes. Não expor este modo na LAN.

## Limitações e próximos passos

- Requer Node e checkout original; não inclui runtime Node nem módulos nativos SQLite empacotados.
- Não há instalador, ícone final, atualização automática, PWA ou versão mobile nesta entrega.
- Porta dinâmica tem pequena janela de corrida entre reserva e bind; validar identidade do backend antes de distribuir.
- Encerramento abrupto pode deixar o processo auxiliar ativo; implementar supervisão de processo por plataforma e instância única.
- Não abrir dados simultaneamente com outra instância. Testar backup/restauração e encerramento durante autosave antes de uso real.
- Validar navegação externa, política de WebView e comportamento de downloads.
- Executar cargo check, testes npm, build e smoke test em Windows e Linux com banco temporário antes de merge.
- Para distribuição: empacotar backend e dependências por plataforma, escolher armazenamento persistente e criar migração explícita dos dados existentes. Não alterar esquema ou mover dados implicitamente.
- A versão web permanece inalterada.
