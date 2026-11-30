# CatHub 1.1.1 — sincronizador Android

O APK pode funcionar como central de sincronização de notas pela rede Tailscale, com armazenamento SQLite independente do computador. O servidor é escolhido pelo usuário e pode ser trocado depois. A sincronização ocorre somente quando solicitada.

- Ativar/parar servidor no celular, com senha, IP Tailscale e notificação de serviço.
- Sincronizar manualmente a cópia do celular com outro servidor para transferir a central.
- Notas, hierarquia, imagens, metadados e exclusões no protocolo CatHub v1, modo Padrão.
- Preservação local de conflitos e notas excluídas no histórico exportável em JSON.
- Configurações do computador limitadas à sincronização manual, incluindo perfis antigos com intervalo salvo.
- Cliente WebView anterior continua disponível para edição em um servidor completo.

Veja o [guia de configuração e troca de servidor](ANDROID-SYNC.md).

## Validação

Typecheck e build web/server; testes de sincronização/Tailscale do backend; cinco testes Android cobrindo persistência, conflitos, exclusões, transações, imagens e troca HTTP com o cliente Node real; compilação e lint Android; instalação e inspeção da tela no emulador.

A conexão entre dispositivos físicos na rede Tailscale ainda precisa ser validada no ambiente do usuário. O Tailscale deve estar instalado e conectado separadamente. O servidor Android aceita o modo Padrão; não implementa o modo E2E existente nem um editor offline.
