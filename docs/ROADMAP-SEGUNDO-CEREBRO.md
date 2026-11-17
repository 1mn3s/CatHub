# Roadmap — CatStudy como segundo cérebro

Estado posterior: Cat Chat V1 já recebeu backend e interface lateral/expandida.
A [V1.1](CAT-CHAT-V1.1.md) centraliza configurações, mantém provedores independentes
e reutiliza gerenciamento Ollama com autorização por módulo. As tabelas de estado
abaixo registram o marco original do planejamento, não o estado mais recente.
RAG, LU, web, sincronização e contexto automático continuam sem implementação.

Planejamento em 17/11/2026. **Este documento não implementa recursos.**
A entrega atual está em [REFATORACAO-V3.md](REFATORACAO-V3.md).
O roadmap orienta as próximas fases; documentos anteriores de IA continuam
como referência do que já foi entregue, sem converter propostas em promessas.

## Estado real e direção

| Área | Existe hoje | Evolução planejada |
| --- | --- | --- |
| Core | Biblioteca, notas/Tiptap, imagens, currículo, exercícios, avaliações, dashboard, SQLite e backup V6 | Documentos/anexos além de imagens e fronteiras modulares mais independentes |
| AI | OFF padrão, consentimento, adaptador Ollama, streaming/cancelamento, prévia de ações sobre seleção | Mais provedores, módulos opcionais e configuração por dispositivo/runtime |
| Modelos | Gerenciador Ollama com download confirmado, progresso, cancelamento, padrão e exclusão | Capacidades por provedor e identificação clara do dispositivo executor |
| Chat | Painel lateral e histórico opt-in/exportação separada | Workspace central, conversas persistentes, pesquisa e modelo por conversa |
| Pesquisa | Busca textual por títulos/conteúdo/tags nas notas | Melhor indexação textual; busca semântica opcional com fontes verificáveis |
| Multidispositivo | Cliente web responsivo e servidor próprio; PERSONAL_LOCAL só loopback | Validar Windows/Linux/homelab/celular e planejar sincronização com conflitos |
| Integrações | Ollama em endpoint aprovado | Locally Uncensored por API local, sem copiar código AGPL |

## 1. CatStudy Core

Responsável por Biblioteca, notas/editor rico, documentos/anexos, plano de
ensino, exercícios/avaliações e dashboard. Core deve permanecer utilizável sem
runtime de IA, modelos instalados ou configuração de provedor.

Preservar SQLite, arquivos locais, IDs, conteúdo rico e backups. Generalizar
anexos é trabalho futuro: formato, tamanho, MIME, armazenamento, autorização,
extração de texto e restauração precisam de contratos e testes. Hoje upload de
imagem não deve ser apresentado como importação genérica de PDF/documentos.

Próximo refinamento estrutural: reduzir acoplamento do shell com AIContext,
tipar payloads do dashboard e separar formulários sem reescrever o aplicativo.
Aceite: com IA OFF e provedor indisponível, todas as funções Core continuam
operacionais e dados anteriores são restauráveis.

## 2. CatStudy AI, opcional

IA desligada por padrão; ativação explícita por instalação/perfil, provedor e
endpoint. Não ativar IA por abrir o chat ou selecionar uma nota. A configuração
existente não é sincronizada automaticamente com outro dispositivo.

Ampliar o contrato de provedores existente por capacidades: listagem, geração,
streaming/cancelamento e gerenciamento de modelos quando suportado. Ollama
continua como integração atual. Provedor sem determinada capacidade deve
informá-la como indisponível, sem simular suporte ou fazer fallback externo.

Modelos pertencem ao dispositivo que executa o runtime. Exibir nome do modelo,
provedor, endpoint e local de execução. Downloads/remoções exigem confirmação;
credenciais não devem aparecer em logs, mensagens, URLs ou exportações de chat.
Aceite: OFF impede chamadas de provedor; falha, cancelamento, timeout e troca de
configuração não reativam IA nem alteram notas.

## 3. Locally Uncensored por API local

Integração futura em processo separado, por API documentada e compatibilidade
verificada na versão escolhida. Não copiar código AGPL diretamente para este
projeto MIT, nem incorporar a aplicação como dependência interna nesta etapa.
A opção por API é uma fronteira de integração, não uma conclusão jurídica sobre
todos os usos/distribuições; revisar termos antes de eventual redistribuição.

Configuração explícita de endpoint, permissão e autenticação de API quando
aplicável. Validar capacidades e formato real antes de anunciar suporte.
Preservar allowlist, limites, proteção contra SSRF, redirects e vazamento de
segredos. Serviços no servidor são vistos pelo backend: loopback não é o
computador do navegador. Não abrir portas ou descobrir serviços automaticamente.

Nenhuma chamada externa automática, fallback de nuvem, download ou envio de
notas. Aceite: testes de contrato com fixture, autenticação ausente/inválida,
OFF, endpoint não autorizado, timeout e cancelamento; depois teste manual com
serviço real, versão registrada e dados não pessoais. Nenhum código LU foi
incorporado e nenhuma integração LU existe na entrega V3.

## 4. Chat próprio

Evoluir o painel atual para chat lateral compacto e chat expandido no centro,
compartilhando estado para não duplicar solicitações nem perder streaming.
Gerenciador de modelos permanece fonte única de configuração.

Planejar conversas/mensagens persistentes com título, datas, proprietário,
modelo/provedor por conversa, histórico pesquisável, exportação e exclusão.
Preservar escolha de não salvar histórico. Definir retenção e migração do
histórico atual; não presumir que a tabela existente já satisfaz threads.
Mudanças de esquema serão migrações novas posteriores à 007, com backup e
restauração testados, sem alterar migrações aplicadas.

Renderizar Markdown, código e fórmulas com sanitização e dependências sob
demanda. Anexos devem entrar por importação explícita, limites e prévia do texto
que será enviado. Não varrer pastas do usuário. Trocar modelo deve informar o
contexto enviado e manter rastreável qual modelo produziu cada resposta.
Aceite: recarga recupera conversa autorizada; busca e exclusão respeitam dono;
XSS, anexos inválidos e stream cancelado não corrompem histórico ou notas.

## 5. Contexto e segundo cérebro

Partir da pesquisa textual já disponível. Avaliar FTS5 como melhoria separada;
busca semântica/embeddings são opcionais, com índice local por instalação,
modelo identificado, custo/espaço visíveis e reconstrução/exclusão controladas.
IA OFF não deve disparar embeddings em segundo plano.

Usuário seleciona notas/documentos para fornecer contexto, com prévia e limites
de tamanho/tokens. Cada resposta deve fornecer referências clicáveis para
fontes reais autorizadas, com ID estável e localização/trecho quando disponível.
Explicar fontes removidas, contexto truncado ou ausente; não inventar citações.

Criação e revisão de notas pela IA exigem proposta e aprovação explícita, com
prévia/diff antes de gravar, proteção contra edição concorrente e recuperação.
Pesquisa web será opcional e separadamente autorizada por ação, com destinos,
consulta e fontes visíveis. Não há acesso irrestrito ao sistema de arquivos,
execução de comandos, leitura silenciosa de pastas ou publicação automática.
Conteúdo importado/web é dado não confiável, sem autoridade para conceder acesso.
Aceite: busca respeita proprietário, citações abrem fonte correta e nenhuma
escrita ocorre sem aprovação; revogar seleção impede novo envio do documento.

## 6. Dispositivos e sincronização

| Cenário | Onde estão dados e inferência | Estado/limite |
| --- | --- | --- |
| Windows local | API/SQLite/anexos e Ollama no PC escolhido | Fluxos automatizados validados em Windows; Ollama real ainda pendente |
| Linux local | Mesma organização, dependências nativas próprias | Validar instalação, permissões, backup e runtime no Linux |
| Servidor doméstico | SQLite/anexos no servidor; inferência no endpoint aprovado | Navegadores são clientes; validar Docker, HTTPS, autenticação e recuperação |
| Celular | Cliente web do servidor escolhido | UI responsiva testada por viewport; sem app nativo, sync ou inferência local entregue |
| Modelo no navegador | Pesos/cache e inferência no dispositivo do navegador | BROWSER indisponível; requer avaliação de memória, aceleração e armazenamento |
| Modelo no servidor | Pesos e inferência no host do runtime | LOCAL_SERVER atual; celular não precisa baixar o modelo do servidor |

Acessar a mesma instalação por vários clientes **não é sincronizar instalações
independentes**. PERSONAL_LOCAL não deve ser exposto em rede; acesso remoto
continua usando modalidade autenticada e configuração apropriada do servidor.

Sincronização futura exige identidade estável, protocolo de alterações, conflitos
(inclusive edição rica), exclusões/tombstones, anexos, retomada, migrações,
criptografia/autorização e testes de desconexão. Definir política de conflitos e
backup/restauração antes de implementar. Não usar cópia concorrente do SQLite
como sync; backup exportado/importado também não equivale a sincronização.
Modelos grandes e credenciais não serão presumidos parte dos dados sincronizados.

## Sequência proposta e critérios de passagem

1. **Base:** revisar/entregar V3, tipar contratos e validar Linux/homelab e Ollama
   real, preservando dados. Sem novas funções de IA nesta entrega.
2. **Fronteiras Core/AI:** capacidades de provedores, execução identificada e OFF
   verificável. Avaliar adaptador LU com API/auth reais antes de implementá-lo.
3. **Conversas:** migração aditiva e testes de restauração; depois chat lateral/
   central, persistência, busca, modelo por conversa e renderização segura.
4. **Contexto:** seleção/importação explícita, pesquisa textual e citações;
   somente depois embeddings opcionais e escrita de notas aprovada.
5. **Extensões opt-in:** pesquisa web e eventual runtime no navegador, após
   validação de privacidade, hardware e limites por dispositivo.
6. **Sync:** especificar protocolo/conflitos e prototipar com cópias de teste;
   anunciar suporte somente após recuperação e cenários offline comprovados.

Cada fase terá diff revisável, testes proporcionais, medição de bundle e PR
próprio quando for nova linha de trabalho. Sem prazo fictício, ativação silenciosa
ou merge automático. As propostas acima não alteram o estado da implementação.
