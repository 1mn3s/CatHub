# Nuvem pessoal do CatHub

O aplicativo instalado continua usando seu banco local offline. O Supabase funciona como um ponto de encontro entre dispositivos: recebe notas criptografadas, sem receber a senha mestra nem a chave de descriptografia aberta. A Vercel não é necessária para esse fluxo.

## Preparar o projeto Supabase

1. Escolha o projeto que guardará seu espaço pessoal. A migração usa somente objetos com prefixo `cathub_cloud_` e o esquema `cathub_private`; não substitui tabelas de outros aplicativos.
2. Aplique [a migração](../supabase/migrations/202612060001_personal_cloud.sql) como administrador pelo SQL Editor, pelo Supabase CLI ou pela integração do Supabase. Ela pode ser reaplicada sem apagar notas ou trocar chaves.
3. Crie uma conta de **Supabase Auth** para seu uso pessoal. O login administrativo no painel pelo GitHub não cria automaticamente essa conta no aplicativo. Escolha uma senha de acesso diferente da senha mestra do cofre.
4. Copie o UUID dessa conta em Authentication → Users e autorize **somente seu UUID**:

   ```sql
   insert into cathub_private.cloud_owners(owner_id)
   values ('UUID-DA-SUA-CONTA-AUTH')
   on conflict do nothing;
   ```

5. Se o projeto for dedicado exclusivamente ao CatHub, desative novos cadastros e logins anônimos nas configurações do Auth. Em um projeto compartilhado com outros aplicativos, a lista de autorização do CatHub mantém seu espaço restrito sem exigir mudanças globais no Auth.
6. Em Project Settings → API, obtenha a URL `https://SEU-PROJETO.supabase.co` e a chave **publishable** ou **anon**. Nunca use `service_role`, `sb_secret_`, senha do banco ou token administrativo no aplicativo.

Nenhum dado é autorizado automaticamente pelo primeiro login. Antes de o administrador preencher a lista de autorização, todas as contas são recusadas. Não adicione notas, credenciais ou UUIDs pessoais aos arquivos versionados no GitHub.

## Conectar o aplicativo

1. Em **Configurações → Segurança**, ative o cofre offline e guarde a chave de recuperação fora da pasta do projeto.
2. Em **Configurações → Sincronização → Minha nuvem**, informe URL, chave pública, e-mail e senha da conta pessoal. Confirme a senha mestra do cofre no campo separado.
3. Conecte a conta. A conexão verifica a autorização e a chave criptográfica, mas não transfere as notas.
4. Clique em **Sincronizar agora**. No outro computador, ative um cofre com exatamente a mesma senha mestra, conecte a mesma conta e sincronize.

O envio é manual, com salvamento das edições pendentes do editor antes da transferência. A tela mostra a última sincronização e a quantidade de alterações locais pendentes. Não é uma interface web de leitura das notas; é a conexão do aplicativo instalado com a nuvem. O cliente Android nativo ainda não possui este adaptador de Supabase; seu sincronizador de rede continua separado.

## Escopo e privacidade

- Sincroniza notas e pastas da biblioteca: conteúdo do editor, títulos, hierarquia, tags, fixados, ícones e links internos com os mesmos IDs. A proteção de pasta que faz parte do documento também segue criptografada.
- Não envia os binários da galeria, imagens anexadas ou outros arquivos. Referências a esses arquivos continuam nos textos, mas o outro computador precisa ter os arquivos locais para abri-los. Não altera a exclusão da galeria dos backups.
- Não sincroniza conversas de IA, finanças, exercícios, configurações do aplicativo, histórico completo de revisões nem rascunhos ainda não salvos na biblioteca.
- Os registros usam AES-256-GCM com autenticação do ID da conta e da nota. A chave aleatória da nuvem é protegida pelo cofre. A senha mestra e a chave aberta nunca são enviadas ao Supabase.
- O Supabase armazena a conta de acesso, IDs opacos, contadores de revisão e tamanhos dos registros; a criptografia não esconde esses metadados. Textos, títulos, tags, estrutura das pastas e marcas de exclusão ficam dentro dos registros criptografados.
- Tabelas não têm permissões diretas para visitantes ou usuários. As funções de sincronização verificam o usuário autenticado e a lista privada de autorização. RLS também permanece habilitado. A chave pública sozinha não autoriza acesso.
- O token de atualização da sessão e a chave de nuvem ficam criptografados no cofre local. A senha de acesso à conta não é salva. Desconectar remove a conexão deste computador, preservando as notas locais e os dados remotos; não revoga globalmente as sessões de outros computadores.

## Conflitos, limites e recuperação

O aplicativo compara o conteúdo local, remoto e a última versão sincronizada. Uma mudança exclusivamente remota é aplicada mesmo se o relógio do outro dispositivo estiver atrasado. Duas edições concorrentes preservam a versão preterida no Histórico; uma edição concorrente a uma exclusão preserva a nota escrita. Exclusões sem conflito também são replicadas, com envio da nota local para a lixeira.

O servidor verifica o contador da versão antes de aceitar o lote. Se outro dispositivo sincronizar no meio da operação, a tentativa é interrompida e pode ser repetida sem apagar alterações locais. Edições realizadas enquanto o envio acontece não são substituídas silenciosamente. A nuvem guarda até 30 versões criptografadas anteriores por nota como proteção adicional; a interface de restauração dessas versões remotas ainda não está disponível.

O limite inicial é de 16 MB por registro criptografado (inclui o crescimento de base64), lotes de até 100 registros e respostas paginadas. Uma nota acima do limite permanece local e gera erro visível; não é ignorada. O adaptador aceita projetos hospedados em `*.supabase.co`, sem URLs arbitrárias ou redirecionamentos.

Guarde a **senha mestra**, a chave de recuperação do primeiro cofre e backups independentes. O pacote criptográfico remoto inclui o envoltório de recuperação desse primeiro cofre, mas a recuperação da nuvem por essa chave ainda não tem fluxo na interface. Redefinir a senha da conta pelo Supabase não descriptografa as notas. Trocar a senha mestra com a nuvem conectada é bloqueado até existir uma migração coordenada da chave; desconectar não recriptografa os dados remotos com outra senha.

Sincronização não substitui backup: exclusões podem chegar a todos os dispositivos, e um projeto Supabase apagado não pode ser reconstruído sem outra cópia. A pasta externa de backup continua sendo escolhida dentro do aplicativo.

## Verificação

`node --import tsx --test server/src/personal-cloud.test.ts` testa a migração em PostgreSQL local via PGlite e duas instâncias reais do backend com cofres independentes. Cobre negação por padrão, autorização por conta, bloqueio de acesso direto, criptografia, mesma senha mestra, edição offline, conflitos, exclusões, concorrência, corrupção e reconexão. O Auth remoto é uma fixture: publicar a migração e validar Supabase Auth na conta real continuam sendo passos necessários de implantação.

Depois de `npm run build`, o teste visual pode ser executado no PowerShell com `$env:CATHUB_TEST_CLOUD_BROWSER='1'` e o mesmo comando de teste. Ele abre um navegador isolado, usa os backends e PostgreSQL temporários e verifica reconexão, erros de senha, sincronização e layout de celular. As capturas são gravadas em `artifacts/personal-cloud`.
