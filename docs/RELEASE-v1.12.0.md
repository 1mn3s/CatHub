# CatHub v1.12.0

O GitHub Sync agora usa a GitHub App privada de cada usuário, configurada dentro do CatHub, com um assistente de primeira configuração e um painel de acompanhamento.

- Configuração local de Client ID e App Slug por perfil, sem variáveis de ambiente, Client Secret ou chave privada.
- Assistente para criar e instalar a App, autorizar pelo Device Flow, selecionar um repositório privado, escolher imagens e validar a conexão antes de ativar.
- Isolamento de contas, bibliotecas, credenciais, rascunhos, históricos e estados de sincronização.
- Invalidação de autorização ao trocar, redefinir ou remover a App.
- Proteções contra repositórios públicos, conteúdo incompatível e uso do código-fonte como destino de notas.
- Motor de sincronização, conflitos, anexos, backups e uso offline preservados.

Instalações anteriores precisam configurar a App individual e autorizar novamente. A migração preserva os dados locais e desativa a integração compartilhada anterior.

Consulte [a configuração BYOA e os contratos técnicos](github-sync-byoa.md). A criação via GitHub App Manifest continua em avaliação; o assistente utiliza a configuração manual, sem servidores do desenvolvedor.

O workflow de release publica os pacotes Windows, Linux e Android, os plugins e o manifesto `latest.json` utilizado pelo atualizador.
