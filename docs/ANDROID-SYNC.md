# Sincronizador de notas no Android

O APK oferece um servidor de sincronização independente do computador. Guarda notas, imagens, hierarquia, metadados e exclusões em SQLite no armazenamento privado do aplicativo. Usa o protocolo CatHub v1 no modo **Padrão**. Não é um servidor Trilium e não oferece a interface completa de edição no servidor do celular.

## Usar o celular como central

1. Instale e conecte o Tailscale no celular e nos computadores, na mesma rede privada.
2. Abra o APK. Na tela **Sincronizador de notas**, confirme o IPv4 Tailscale **deste celular** e defina uma senha.
3. Toque em **Ativar servidor neste celular**. O endereço será `http://IP-TAILSCALE:8787`. O servidor escuta somente nesse IP, sem abrir a porta no Wi-Fi público.
4. Em cada computador: **Configurações → Sincronização → Cliente**. Informe o endereço do celular, a senha e o modo **Padrão**. Salve.
5. Clique em **Sincronizar agora** quando quiser enviar e receber notas. Não há sincronização automática, inclusive para configurações antigas que tinham intervalo salvo.

O celular recebe solicitações enquanto o servidor estiver ativo. Uma notificação permite voltar à tela ou parar o serviço. Não é iniciado automaticamente no boot. Se o Android encerrar o aplicativo, o usuário parar o serviço ou o Tailscale desconectar, abra o APK e ative novamente. Restrições de bateria do fabricante podem afetar a disponibilidade; o serviço não garante funcionamento ininterrupto.

O APK não instala nem autentica o Tailscale: utiliza a rede criada pelo aplicativo oficial. As regras de acesso da rede Tailscale precisam permitir a conexão dos computadores à porta 8787 do celular.

## Trocar de servidor

1. Faça uma última sincronização de cada computador com a central atual e exporte um backup no APK.
2. Pare o servidor no celular. Ative **Servidor** no novo CatHub e defina a senha.
3. No APK, em **Usar outro servidor**, informe a nova URL/senha e toque em **Sincronizar agora com esse servidor**. Isso envia a cópia do celular e recebe a do novo servidor.
4. Nos computadores, altere a URL/senha para a nova central, salve e sincronize. A mudança de URL já reinicia o cursor de sincronização no cliente existente.

Os dados do celular são mantidos ao parar o servidor ou mudar a URL. Não deixe duas centrais recebendo alterações durante a transferência. Outro celular também pode assumir o papel, recebendo uma sincronização da central anterior ou de um computador com a biblioteca completa.

## Escopo e preservação

- Apenas notas, imagens referenciadas, metadados da biblioteca e exclusões. Não transporta finanças, agenda, currículo ou flashcards.
- Conflitos e notas excluídas recebidas são preservados no histórico local, incluído em **Exportar backup das notas e histórico**. Esse arquivo é uma exportação JSON; não é uma restauração automática do aplicativo inteiro.
- O servidor Android devolve uma cópia completa a cada pedido para evitar depender de relógios e cursores entre dispositivos. Adequado a bibliotecas pessoais; cada requisição de envio aceita até 45 MiB.
- O modo E2E existente não é implementado neste servidor Android e é recusado explicitamente. Use **Padrão**; a conexão entre os dispositivos ocorre pela rede Tailscale.
- O servidor exige senha e emite tokens temporários. A senha de servidor fica como hash PBKDF2; a senha de outro servidor é usada apenas na operação e não é salva.
- **Abrir CatHub em um servidor remoto** mantém o cliente WebView anterior para edição em um servidor completo. Não abre uma biblioteca editável offline dentro do celular.
- Antes de desinstalar ou limpar os dados do APK, sincronize para outro dispositivo e exporte o backup.

## Compilar e verificar

Use JDK 17, Android SDK 36 e as licenças do SDK aceitas:

```powershell
cd android
.\gradlew.bat :app:testDirectDebugUnitTest :app:assembleDirectRelease
```

APK: `android/app/build/outputs/apk/direct/release/app-direct-release.apk`.

O serviço usa a categoria Android `specialUse`, com finalidade declarada no manifesto. Publicação na Play Store requer a declaração e revisão dessa finalidade no Play Console; compilar o flavor Play não equivale a aprovação da loja.
