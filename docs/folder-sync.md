# Sincronizar notas por pasta

O CatHub troca arquivos por uma pasta escolhida no computador. O cliente do Google Drive, OneDrive, Syncthing ou outro sincronizador de pastas transporta esses arquivos entre seus dispositivos. O CatHub não mantém servidor central, banco hospedado, cadastro, remetente SMTP ou cobrança de armazenamento dessa sincronização. Com Drive/OneDrive, cada pessoa usa a própria conta e cota; com Syncthing, dispensa uma conta de armazenamento em nuvem, mas precisa dos dispositivos conectados ao mesmo tempo para transferir. Uma pasta local também funciona para testes ou cópia manual.

## Conectar

1. Instale e configure o cliente escolhido no computador (Google Drive, OneDrive ou Syncthing).
2. Salve suas edições e abra **Configurações → Sincronização → Sincronizar por pasta**.
3. Use **Escolher pasta**, selecione uma pasta privada do Drive/OneDrive ou uma pasta compartilhada entre seus dispositivos no Syncthing e clique em **Conectar esta pasta**. O CatHub cria a subpasta **CatHub Notas**.
4. Ative a sincronização automática. No outro computador, aguarde a pasta sincronizar completamente e escolha essa mesma pasta (ou sua pasta pai), ativando a sincronização lá também.

No Drive/OneDrive, deixe a pasta disponível offline no cliente. No Syncthing, mantenha os dispositivos conectados ao mesmo tempo para a transferência ocorrer; arquivos internos do Syncthing (`.stfolder`, `.stignore`, `.stversions` e arquivos temporários `.syncthing.*.tmp`) são ignorados automaticamente. O CatHub verifica o conteúdo aproximadamente a cada 30 segundos enquanto está aberto e desbloqueado, inclusive com as configurações fechadas. Ele salva as edições pendentes antes de sincronizar. Sem internet ou sem o outro aparelho online, pode gravar na pasta local; o Drive/OneDrive ou o Syncthing transmite os arquivos quando a conexão voltar. O indicador informa a troca entre o aplicativo e a pasta, não confirma o término do envio externo.

Não coloque o SQLite em uma pasta compartilhada. Cada instalação mantém seu próprio banco local. A pasta selecionada deve ficar separada da pasta de dados do CatHub.

## Conteúdo, privacidade e conflitos

São trocados textos, pastas, hierarquia, tags, ícones, links e exclusões da biblioteca. Binários da galeria, imagens e anexos não são copiados. Os links continuam nas notas, mas os arquivos precisam estar presentes no outro computador.

Sem o cofre local, os arquivos JSON contêm as notas legíveis: qualquer pessoa com acesso à pasta pode lê-los. Não selecione pasta pública ou compartilhada com pessoas sem autorização.

Com o cofre ativo, arquivos são protegidos pela criptografia existente do CatHub. Ative o cofre nos dois computadores com a mesma senha mestra. Na primeira troca da sessão, pode ser necessário informar essa senha para ler as versões do outro computador. Essa credencial é mantida em memória protegida pelo cofre e deixa de funcionar ao bloquear ou reiniciar o aplicativo. Pastas legíveis e protegidas são identificadas separadamente para impedir exportação acidental em texto aberto.

Cada computador grava versões imutáveis em `operations/<dispositivo>/<versão>.json`. As versões registram suas antecessoras. Quando dois computadores editam offline, nenhum arquivo do outro é sobrescrito. Edições concorrentes convergem por uma escolha determinística, com versões de texto preteridas preservadas no Histórico. Uma edição concorrente a uma exclusão preserva o texto. Alterações posteriores que conhecem as duas versões resolvem a concorrência.

Ausência de um arquivo nunca significa exclusão de uma nota. Exclusões são eventos explícitos e vão para a lixeira ao serem aplicadas. Arquivos incompletos, corrompidos, redirecionados ou um histórico conhecido que ainda não chegou interrompem a troca sem apagar notas. Uma versão nova cujo antecessor ainda está em trânsito aguarda o arquivo faltante. O provedor pode criar cópias conflitantes; versões idênticas são deduplicadas pelo identificador e pelo conteúdo.

Não apague ou edite manualmente os arquivos da subpasta de sincronização. O histórico é preservado nessa pasta e ocupa espaço na conta do usuário. Cada arquivo admite até 64 MB; uma nota que excede esse tamanho permanece local com erro visível. Sincronização replica exclusões e não substitui os backups independentes em **Dados & Backup**.

**Desconectar pasta** remove somente a configuração deste computador. Não apaga notas nem arquivos do provedor. O antigo fluxo por e-mail/Supabase foi retirado do aplicativo; migrações históricas do SQLite permanecem para preservar a compatibilidade com dados existentes.
