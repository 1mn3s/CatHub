# Sincronização de notas pelo celular

A sincronização direta por rede local ou Tailscale transfere somente notas, pastas, hierarquia, tags, organização, links e exclusões. A troca continua manual, pelo botão **Sincronizar agora**. Conflitos mantêm as versões no Histórico.

Imagens (inclusive as coladas nas notas), vídeos, PDFs, DOC/DOCX e demais anexos não são enviados nem recebidos. Os links e referências permanecem no texto; os arquivos precisam ser baixados separadamente. Não há autorização permanente para enviar anexos: um eventual envio manual será implementado quando solicitado.

## Usar o celular como servidor

1. No sincronizador Android, defina a senha e ative o modo **Servidor**. Mantenha o serviço ativo e os aparelhos na mesma rede ou conectados ao Tailscale.
2. No computador, abra **Configurações → Sincronização**, escolha **Cliente**, informe a URL exibida pelo celular e a mesma senha.
3. Salve, teste a conexão e clique em **Sincronizar agora**. Também é possível inverter os papéis e usar o servidor completo do computador.

Com o cofre ativo, use a mesma senha mestra nos dispositivos. A proteção E2E e as verificações da política do cofre continuam obrigatórias. O Android funciona como central de armazenamento e retransmissão; para editar pelo APK, use sua conexão com o servidor completo.

## Pausa dos outros métodos

A sincronização por pasta e as integrações de backup em nuvem (Supabase, Firebase e Google Drive) estão temporariamente indisponíveis na interface e nas rotas HTTP (resposta 409 com indicação de pausa). O agendamento de sincronização por pasta também está parado, mesmo para configurações antigas. O backup local independente continua disponível.

As configurações e os anexos já armazenados não são apagados. Configurações antigas com `syncAssets=true` não reativam transferências. Clientes antigos que tentarem enviar arquivos recebem um erro e devem ser atualizados; atualize o sistema e o APK do sincronizador juntos.
