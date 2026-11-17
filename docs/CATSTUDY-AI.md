# CatStudy AI — Fase 1

Atualização [Cat Chat V1.1](CAT-CHAT-V1.1.md): provedor do CatStudy AI fica em
Configurações → Inteligência artificial, independente do provedor do Cat Chat.
O painel agora abre essas preferências por atalho. O mesmo gerenciador de modelos
é compartilhado por implementação, com autorizações/cancelamentos por módulo;
desligar CatStudy AI não desliga Cat Chat. O relato da Fase 1 abaixo é histórico.

Atualização posterior: o [gerenciador de modelos — Etapa B](MODELOS-OLLAMA.md)
adiciona pull, progresso, cancelamento, padrão e exclusão confirmada. O
[modo PERSONAL_LOCAL](PERSONAL-LOCAL.md) dispensa sessão somente em loopback.
As contagens de testes da Fase 1 abaixo registram seu marco original.

Implementação opcional sobre a base `2.0.0-alpha.6`, com migração **007-ai**.
Biblioteca continua como home e o AppSidebar mantém os três links e os 274 px.
Nenhuma migração 001–006 foi alterada.

## Implementação incremental adotada

1. Inspeção do código existente e definição de fronteiras de privacidade.
2. Migração aditiva, preferências por proprietário e adaptador de provedor.
3. Transporte Ollama limitado, com streaming, erros e cancelamento.
4. Painel opcional, consentimento e prévia de ações sobre seleção.
5. Testes de servidor, regressão e navegador com banco/servidores temporários.

## O que funciona

| Modo         | Estado nesta fase                                                                                         |
| ------------ | --------------------------------------------------------------------------------------------------------- |
| OFF          | Padrão de toda conta sem configuração. Bloqueia detecção e geração antes de qualquer chamada ao provedor. |
| LOCAL_SERVER | Ollama em origem aprovada pelo administrador, com autorização explícita do usuário.                       |
| BROWSER      | Exibido como futuro, desabilitado na interface e rejeitado na API.                                        |
| EXTERNAL     | Exibido como futuro, desabilitado na interface e rejeitado na API.                                        |

Não há fallback para nuvem, instalação automática de modelos, pull automático, ferramenta
de execução de comandos, agente autônomo ou alteração automática de notas/notas
de provas/domínio. O módulo não usa AI Gateway nem precisa de chave de API externa.

O contrato `ProviderAdapter` separa listagem e geração. `providerFor()` seleciona
somente o adaptador implementado e rejeita os demais modos; não simula suporte.
O transporte usa as APIs nativas do Ollama, sem adicionar dependência de produção.

## Configuração de um Ollama real

1. Instale/inicie Ollama no computador ou servidor próprio. Escolha e instale
   um modelo local adequado ao hardware pelo gerenciador ou manualmente; `ollama list` mostra os instalados.
2. **Desative recursos cloud no processo do Ollama.** No PowerShell, por exemplo:

   ```powershell
   $env:OLLAMA_NO_CLOUD = '1'
   ollama serve
   ```

   Se Ollama já estiver aberto como aplicativo/serviço, configure essa variável
   no ambiente desse processo e reinicie-o. Colocar a variável somente no `.env`
   do CatStudy não reconfigura um Ollama já aberto.

3. Por padrão, o CatStudy permite `http://127.0.0.1:11434`. Para um servidor
   próprio em LAN, o administrador pode configurar no `.env`:

   ```text
   CATSTUDY_AI_ENDPOINTS=http://127.0.0.1:11434,http://192.168.1.20:11434
   CATSTUDY_AI_TIMEOUT_MS=60000
   ```

   São exemplos de configuração, não endpoints detectados nesta máquina.

4. Abra **CatStudy AI** na área de ferramentas do menu, selecione LOCAL_SERVER
   e uma origem aprovada, marque o consentimento e salve.
5. Clique **Verificar conexão e listar modelos**. Isso consulta `/api/tags`,
   não carrega pesos e não baixa modelos. Escolha um modelo e salve novamente.
6. Revise a mensagem/seleção e marque a autorização de envio antes de gerar.

O endereço é visto pelo backend: `127.0.0.1` significa a máquina/container da
API, não o telefone nem necessariamente o PC do navegador. No Docker, use o IP
privado apropriado do host/LAN e inclua-o na allowlist. Nomes como
`host.docker.internal` não são aceitos nesta fase por decisão de proteção contra
DNS rebinding. O Compose passa as variáveis de IA e não publica a porta do Ollama.

Não exponha Ollama na internet. Para LAN, restrinja a rede/firewall ao servidor
CatStudy. HTTP em LAN não cifra o conteúdo; HTTPS com certificado confiável é aceito
para origens privadas aprovadas. Não há bypass de validação TLS.

## Segurança das conexões

- Origem exata aprovada em `CATSTUDY_AI_ENDPOINTS`; o usuário escolhe uma opção,
  não cadastra livremente destinos de rede.
- IP IPv4 literal: `127.0.0.1`, 10/8, 172.16/12 ou 192.168/16. `localhost` é
  normalizado para 127.0.0.1, sem resolução DNS.
- Porta explícita, caminho raiz, sem credenciais, query ou fragmento.
- Bloqueados: hosts públicos, nomes DNS, IP link-local/metadados, 0.0.0.0,
  esquemas alternativos e IPv6 nesta fase.
- Só são construídos os caminhos fixos `/api/tags` e `/api/chat`.
- Redirecionamentos HTTP são recusados. A allowlist é revalidada ao usar o provedor.
- Modelo precisa constar da listagem de instalados; nomes cloud e entradas com
  metadados de execução remota são filtrados.

**Limite de confiança:** o CatStudy não consegue provar por HTTP a configuração
interna de um servidor Ollama controlado pelo operador. É necessário usar um
servidor confiável, desativar cloud nele e controlar sua saída de rede se houver
exigência de confinamento estrito. A confirmação da UI registra consentimento,
não uma auditoria automática de `OLLAMA_NO_CLOUD`.

## Chat e cancelamento

O painel pode ser recolhido no desktop e vira diálogo de tela inteira no celular.
O cabeçalho indica OFF ou Ollama/servidor próprio/modelo selecionado. Ao carregar
preferências, não presume que uma configuração remota já foi consultada.

As mensagens e o texto gerado são mostrados como texto, sem interpretar HTML
do modelo. A interface distingue respostas geradas de informações verificadas:
na Fase 1 não há pesquisa, citações ou fontes recuperadas.

- Streaming NDJSON normalizado em eventos `token`, `done` e `error`.
- Cancelar aborta a leitura e envia cancelamento por ID de operação/proprietário.
- Recolher o painel interrompe a geração; desmontar a sessão também aborta a leitura.
- Mudar a configuração, desligar ou excluir dados cancela a geração ativa.
- Falha, resposta incompleta, cancelamento e limite não habilitam aplicar uma prévia.
- Há uma geração ativa por usuário/processo; não há fila distribuída.
- Ao abrir IA no desktop, os detalhes laterais da nota são ocultados para preservar
  espaço de leitura. O botão de detalhes recolhe IA e reabre os detalhes.

## Ações da seleção no editor

Depois de configurar o modo local, selecione texto e use **Corrigir, Resumir,
Explicar ou Traduzir**. Tradução permite informar idioma de destino.
O painel mostra exatamente o trecho a enviar; nada é enviado apenas por selecionar.

Para gerar, o usuário autoriza enviar a mensagem, a conversa desta tela e a seleção.
Para aplicar, precisa revisar a resposta completa e marcar uma segunda confirmação.
A substituição é por texto simples, sem executar HTML, ferramentas ou comandos.
O documento precisa continuar igual ao snapshot da seleção: se mudou, foi fechado
ou sua posição já não é confiável, nada é aplicado e a UI pede nova seleção.

A aplicação usa a transação normal do Tiptap e dispara o comportamento já existente
do editor: autosave na biblioteca e rascunho/salvamento do currículo. É possível
desfazer com o histórico normal do editor. Não há endpoint para o modelo escrever
uma nota, corrigir uma nota de prova ou promover domínio.

## Limites

| Recurso                       | Limite                                                                 |
| ----------------------------- | ---------------------------------------------------------------------- |
| Mensagens por requisição      | 1–12, cada uma até 4 mil caracteres                                    |
| Seleção                       | Até 6 mil caracteres                                                   |
| Mensagens + seleção           | Até 12 mil caracteres                                                  |
| Resposta                      | Menos de 16 mil caracteres; ao atingir o teto a prévia fica incompleta |
| Previsão solicitada ao Ollama | Até 1024 tokens, contexto solicitado de 4096 tokens                    |
| Transporte de geração         | Até 512 mil bytes; blocos parciais limitados                           |
| Listagem de modelos           | Até 1 MB e 256 entradas                                                |
| Corpo das rotas               | Até 48 mil bytes                                                       |
| Timeout de geração            | 60 s por padrão; configuração limitada a 50 ms–120 s                   |
| Timeout de detecção           | No máximo 10 s                                                         |
| Histórico persistido          | Últimas 50 respostas completas por proprietário                        |

O timeout mínimo baixo permite testes determinísticos; não é recomendado para
uso real. O tempo inclui consulta de modelos e carregamento/inferência. O CatStudy
pede `keep_alive:0` para não manter o modelo carregado depois da operação. Não
garante a gestão de GPU/memória de uma versão modificada do Ollama.
O frontend seleciona mensagens recentes inteiras para respeitar esses limites.
Mensagens antigas que não couberem, inclusive respostas acima de 4 mil caracteres,
ficam fora do próximo envio e a interface informa a omissão antes da autorização.
A seleção e a mensagem atual não são cortadas. Não há sumarização oculta nem
aumento automático de contexto/custo.

Cancelamento fecha o transporte e sinaliza aborto ao Ollama. Não encerra seu
processo nem garante liberação imediata de GPU em um runtime que ignore desconexões.

## Persistência, exportação e exclusão

Migração 007 cria apenas `ai_settings` e `ai_history`, sem alterar o conteúdo anterior.
Sem uma linha de preferências, a configuração efetiva é OFF.
Histórico é **desativado por padrão**, só persiste quando o usuário marca e salva
a opção. Só gerações completas e ainda autorizadas são gravadas. Mensagens e
respostas parciais/canceladas não são gravadas pelo módulo.

`Exportar dados de IA` produz `catstudy-ai.json`, formato `catstudy-ai-export` V1,
com preferências e histórico dessa conta. Não inclui notas automaticamente.
`Excluir dados de IA` apaga essas linhas, desliga IA e limpa a conversa da tela.
`Limpar conversa desta tela` apaga apenas o estado em memória da interface.
Desligar não apaga o histórico anteriormente autorizado.

`Ver histórico salvo` permite consultar essas respostas dentro do painel, inclusive
em OFF, sem chamar o modelo e sem incluir o histórico na conversa atual.
A mensagem ainda não enviada permanece em memória ao recolher/reabrir o painel e
é mantida em caso de erro. Limpar a conversa, desligar, excluir dados ou encerrar
a sessão remove o rascunho da memória; não há persistência desse rascunho em disco.

O backup principal continua exportando **V6** e aceitando **V1–V6**. Dados de IA
ficam em exportação separada; não são incluídos silenciosamente no backup principal.
Não há importação de preferências de IA que reative consentimento automaticamente.
Snapshot integral de DATA_DIR inclui as novas tabelas, por ser uma cópia do banco.
Excluir linhas não elimina cópias em backups antigos nem equivale a apagamento
forense de páginas SQLite/WAL. O histórico não tem criptografia adicional em repouso.

## API autenticada

| Método /api      | Finalidade                                                        |
| ---------------- | ----------------------------------------------------------------- |
| GET /ai/settings | Preferências efetivas, endpoints aprovados, modos disponíveis     |
| PUT /ai/settings | Salvar modo, endpoint, modelo, consentimento e opção de histórico |
| GET /ai/models   | Detectar Ollama e listar modelos locais permitidos                |
| POST /ai/chat    | Gerar com streaming; exige modo local autorizado                  |
| POST /ai/cancel  | Cancelar por requestId, somente do proprietário                   |
| GET /ai/export   | Exportar dados de IA da conta                                     |
| DELETE /ai/data  | Apagar preferências/histórico da conta e cancelar geração         |

Mutação exige cabeçalho Origin, validado pela política já existente. Sem sessão:
401; origem ausente/inválida: 403; entrada inválida: 400; OFF/conflito: 409.
Erros após início do stream são eventos `error`, não uma nova resposta HTTP.
O cliente não pode enviar `system`, IDs de notas para recuperação ou escolher
proprietário. Prompts não são registrados em logs pelo módulo.

## Validação e limites da evidência

A suíte de servidor passou com **41 testes**, incluindo nove novos casos/subcasos
de IA, migração de base V6 e base nova, OFF sem chamadas, autenticação/origem,
consentimento, modos futuros, SSRF/redirecionamento, seleção de modelos,
streaming, erros, timeout, desconexão, limites, cancelamento, isolamento,
exportação/exclusão e importação de backups V1–V6 na base com migração 007.

O navegador usa um servidor HTTP temporário que implementa `/api/tags` e
`/api/chat`, e percorre UI → Hono → adaptador → stream → UI. Valida autorização,
prévia sem modificar a nota, confirmação, persistência pelo editor, recusa de
snapshot desatualizado, cancelamento e OFF, mais a regressão dos módulos existentes.
Capturas locais: `artifacts/ai-desktop.png` (1440×1000) e `artifacts/ai-mobile.png`
(390×844). São dados de teste, não desempenho ou respostas de um modelo real.

Verificações executadas: `npm run typecheck`, `npm test`, `npm run build` e
`npm run test:browser`, todas aprovadas. O último comando também reconstrói a
aplicação. O navegador foi executado com Chrome instalado:

```powershell
$env:PLAYWRIGHT_CHROMIUM_EXECUTABLE = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
npm run test:browser
Remove-Item Env:PLAYWRIGHT_CHROMIUM_EXECUTABLE
```

O teste também cobre geração em mobile, tema escuro sem chamar novamente o
provedor, download da exportação de IA e confirmação de exclusão. A inspeção
visual incluiu a configuração e a prévia no desktop e o painel no celular.
`ai-desktop-dark.png` e `ai-config-desktop.png` complementam as capturas.
Na revisão de estabilidade, o painel carrega sob demanda em um chunk de cerca de
11,05 kB; o JS de entrada fica em cerca de 280,17 kB, sem pesos de modelos.
Consulte também as [correções posteriores e testes adicionais](ESTABILIZACAO.md).

Não foi executado ou baixado um modelo Ollama real nesta máquina. Qualidade de
respostas, compatibilidade com um modelo específico e latência de GPU precisam de
teste no servidor escolhido pelo usuário. Também não foram validados Docker,
Linux, Safari/iOS ou execução em navegador. Verificações não equivalem a auditoria
de segurança independente ou prova contra um provedor local comprometido.

## Referências oficiais consultadas

- [Chat Ollama](https://docs.ollama.com/api/chat)
- [Modelos instalados](https://docs.ollama.com/api/tags)
- [Streaming NDJSON](https://docs.ollama.com/api/streaming)
- [Desativar cloud no Ollama](https://docs.ollama.com/faq#how-do-i-disable-ollamas-cloud-features)

A Fase 2 está somente [planejada](CATSTUDY-AI-FASE-2.md).
