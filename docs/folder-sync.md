# Sincronizar notas por pasta

> Temporariamente pausado: a interface, as rotas HTTP e o agendamento por pasta estão desativados enquanto a sincronização direta de notas pelo celular é priorizada. As configurações e os arquivos existentes foram preservados. As instruções abaixo ficam como referência para uma futura reativação. Consulte [Sincronização pelo celular](mobile-notes-sync.md).

O CatHub troca arquivos por uma pasta escolhida no computador. O cliente do Google Drive, OneDrive, Syncthing ou outro sincronizador de pastas transporta esses arquivos entre seus dispositivos. O CatHub não mantém servidor central, banco hospedado, cadastro, remetente SMTP ou cobrança de armazenamento dessa sincronização. Com Drive/OneDrive, cada pessoa usa a própria conta e cota; com Syncthing, dispensa uma conta de armazenamento em nuvem, mas precisa dos dispositivos conectados ao mesmo tempo para transferir. Uma pasta local também funciona para testes ou cópia manual.

## Conectar

1. Instale e configure o cliente escolhido no computador (Google Drive, OneDrive ou Syncthing).
2. Salve suas edições e abra **Configurações → Sincronização → Sincronizar por pasta**.
3. Use **Escolher pasta**, selecione uma pasta privada do Drive/OneDrive ou uma pasta compartilhada entre seus dispositivos no Syncthing. O assistente identifica automaticamente se já existe uma biblioteca ou se criará **CatHub Notas**.
4. Clique em **Conectar e ativar** (com sincronização automática e, se desejar, sincronização de anexos já configurados). No outro computador, aguarde a pasta sincronizar completamente e siga o mesmo assistente nessa mesma pasta.

No Drive/OneDrive, deixe a pasta disponível offline no cliente. No Syncthing, mantenha os dispositivos conectados ao mesmo tempo para a transferência ocorrer; arquivos internos do Syncthing (`.stfolder`, `.stignore`, `.stversions` e arquivos temporários `.syncthing.*.tmp`) são ignorados automaticamente. A sincronização automática roda no serviço local em segundo plano aproximadamente a cada 30 segundos enquanto o aplicativo estiver aberto e desbloqueado, mesmo com a janela minimizada ou oculta. Sem internet ou sem o outro aparelho online, pode gravar na pasta local; o Drive/OneDrive ou o Syncthing transmite os arquivos quando a conexão voltar. O indicador informa a troca entre o aplicativo e a pasta, não confirma o término do envio externo.

Não coloque o SQLite em uma pasta compartilhada. Cada instalação mantém seu próprio banco local. A pasta selecionada deve ficar separada da pasta de dados do CatHub.

## Conteúdo, privacidade e conflitos

São trocados textos, pastas, hierarquia, tags, ícones, links e exclusões da biblioteca. Imagens, PDFs e outros anexos referenciados nas notas podem ser sincronizados opcionalmente na subpasta `attachments/`, com limites configuráveis de tamanho por arquivo e espaço total na pasta.

Sem o cofre local, os arquivos JSON contêm as notas legíveis: qualquer pessoa com acesso à pasta pode lê-los. Não selecione pasta pública ou compartilhada com pessoas sem autorização.

Com o cofre ativo, arquivos são protegidos pela criptografia existente do CatHub. Ative o cofre nos dois computadores com a mesma senha mestra. Na primeira troca da sessão, pode ser necessário informar essa senha para ler as versões do outro computador. Essa credencial é mantida em memória protegida pelo cofre e deixa de funcionar ao bloquear ou reiniciar o aplicativo. Pastas legíveis e protegidas são identificadas separadamente para impedir exportação acidental em texto aberto.

Cada computador grava versões imutáveis em `operations/<dispositivo>/<versão>.json`. As versões registram suas antecessoras. Quando dois computadores editam offline, nenhum arquivo do outro é sobrescrito. Edições concorrentes convergem por uma escolha determinística, com versões de texto preteridas preservadas para comparação e recuperação direta na tela **Comparar e recuperar versões** (além do Histórico). Uma edição concorrente a uma exclusão preserva o texto. Alterações posteriores que conhecem as duas versões resolvem a concorrência.

Conforme o histórico cresce, a compactação coordenada (automática ou manual) gera snapshots imutáveis em `snapshots/` e move versões antigas já superadas para `archive/`, acelerando os próximos ciclos e mantendo a recuperação histórica intacta.

Ausência de um arquivo nunca significa exclusão de uma nota. Exclusões são eventos explícitos e vão para a lixeira ao serem aplicadas. Arquivos incompletos, corrompidos, redirecionados ou um histórico conhecido que ainda não chegou interrompem a troca sem apagar notas. Uma versão nova cujo antecessor ainda está em trânsito aguarda o arquivo faltante. O provedor pode criar cópias conflitantes; versões idênticas são deduplicadas pelo identificador e pelo conteúdo.

Não apague ou edite manualmente os arquivos da subpasta de sincronização. O histórico é preservado nessa pasta e ocupa espaço na conta do usuário. Cada arquivo admite até 64 MB; uma nota que excede esse tamanho permanece local com erro visível. Sincronização replica exclusões e não substitui os backups independentes em **Dados & Backup**.

**Desconectar pasta** remove somente a configuração deste computador. Não apaga notas nem arquivos do provedor. O antigo fluxo por e-mail/Supabase foi retirado do aplicativo; migrações históricas do SQLite permanecem para preservar a compatibilidade com dados existentes.

## Backups opcionais no Supabase ou Firebase

Em **Configurações → Sincronização → Sua nuvem: Supabase ou Firebase**, você pode conectar diretamente seu próprio bucket privado do **Supabase Storage** ou do **Cloud Storage for Firebase** para testar a conexão, enviar backups versionados (`cathub-backup-<data>.json`), listar cópias remotas, restaurar ou remover versões antigas.

As credenciais informadas são protegidas no cofre de segredos local do sistema operacional (DPAPI no Windows, Keychain no macOS ou Secret Service no Linux, com fallback local) e nunca retornam à interface. Quando o cofre local do CatHub está ativo, o backup enviado à nuvem vai criptografado automaticamente.

Use buckets privados com autenticação por e-mail/senha e políticas RLS (Supabase) ou Security Rules (Firebase) restritas ao usuário autenticado — o prefixo aceita o marcador `{uid}` para isolar cada conta automaticamente. O backup JSON não inclui anexos de `/workspace/assets`; para sincronização automática contínua com anexos, use a sincronização por pasta. Consulte as [políticas de acesso do Supabase Storage](https://supabase.com/docs/guides/storage/security/access-control) e as [regras de segurança do Firebase Storage](https://firebase.google.com/docs/storage/security) e confira custos e cotas na sua conta do provedor.

## Seleção de módulos e recuperação

A seleção de notas e pastas vale tanto para envio quanto para recebimento. Desativar um módulo pausa sua troca; não apaga os dados locais nem os arquivos compartilhados. A seleção inicial também é salva pelo assistente. Anexos de notas excluídas da seleção não são importados por essa sincronização.

Flashcards, tarefas/metas e preferências de estudo usam estados por dispositivo com relógios lógicos e exclusões explícitas. Uma consulta sem alterações não gera uma nova versão. Edições concorrentes convergem por uma ordem determinística; os valores substituídos são preservados no armazenamento interno de cada usuário em `sync/folder-<biblioteca>/preserved`, protegido pelo cofre quando ativo e incluído nas cópias do workspace. Atualize todos os dispositivos antes de usar o novo formato de módulos. Os arquivos legados de módulos continuam sendo lidos.

No Android, as capturas do editor offline são importadas ao abrir uma sessão autenticada do CatHub, com novas tentativas ao reconectar ou voltar à janela. Cada nota é confirmada separadamente após ser salva; uma falha mantém as demais capturas no aparelho. O servidor reconhece tentativas repetidas pelo identificador da captura e não cria duplicatas. A confirmação exige o APK atualizado; versões antigas mantêm a fila para atualização segura. Esse editor de capturas não edita toda a biblioteca remota offline.
