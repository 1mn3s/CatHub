# Cat Chat — conversação geral e perfis de geração

## Base e causas

Branch `fix/cat-chat-universal`, baseada no HEAD validado RC1 `826ed79`, PR #8.
`main` ainda é a base anterior à cadeia dos módulos; os PRs dependentes continuam
em revisão. A árvore local estava limpa e o fetch não revelou trabalho remoto novo.
Nenhum arquivo do Antigravity foi sobrescrito; não houve merge automático.

Causas confirmadas:

- O único adapter Ollama montava sempre o system prompt do CatStudy AI e a
  instrução de responder à pergunta do estudante, inclusive nas chamadas do Chat.
- `think:false`, `keep_alive:0` e `num_ctx:4096` eram globais no transporte.
- O Chat selecionava até 12 mensagens/12.000 caracteres, sem orçamento reservado
  para system/output nem configuração por modelo. Só removia assistente órfão no início.
- Cabeçalhos continham SVG decorativo e botões na região selecionável. Não havia
  cópia de mensagem inteira baseada no conteúdo armazenado, apenas cópia de código.
  A palavra literal “svg” indevida não foi reproduzida no conteúdo do Ollama;
  foi confirmado que a cópia HTML padrão podia exportar a marcação desses ícones.

## Instruções separadas, um transporte

O Cat Chat escolhe internamente `purpose: general-chat` e o prompt de
`server/src/modules/chat/prompt.ts`, com o texto solicitado: propósito geral,
conversa natural, continuidade, idioma/detalhe pedidos, precisão e reconhecimento
de incerteza, sem presumir contexto acadêmico ou alegar acesso a ferramentas.
Uma frase factual registra que esta instalação não possui ferramentas nem
permissão de escrever em notas. Não existe lista de assuntos aceitos/bloqueados.

Cat Study AI conserva seus prompts de chat educacional, correção, resumo,
explicação e tradução, incluindo seleção explícita como dado não confiável.
Conserva também think false, contexto 4096 e keep_alive zero. Não usa os perfis
do Chat. O mesmo adapter HTTP continua compartilhado; não foi criado outro cliente,
servidor, provedor ou mecanismo de execução.

`purpose`/opções não são campos aceitos pela API pública do Cat Study; sua
validação continua rejeitando overrides desconhecidos. Cat Chat só envia mensagens
da conversa selecionada. Nenhuma biblioteca, nota, aula, imagem ou arquivo é lido
automaticamente. Capacidades “tools” anunciadas pelo modelo não concedem ferramentas
ao aplicativo: nenhuma é enviada ou executada.

## Capacidades reais e raciocínio

O perfil usa metadados limitados de POST `/api/show`, após verificar modelo
instalado no endpoint aprovado. Não usa o nome do modelo para adivinhar suporte.
Só retornam ao frontend controles de thinking, contexto e estimativa de cache;
templates, licença inteira e informações arbitrárias do model_info não são expostos.

| Modo | Request Ollama |
| --- | --- |
| Automático | `think` omitido; usa padrão do próprio Ollama/modelo |
| Ativado | `think:true` se anunciado, ou nível string exatamente anunciado e selecionado |
| Desativado | `think:false` somente se false estiver nos valores suportados |

Modelos com níveis nomeados não são tratados como se pudessem desligar raciocínio.
Sem `thinking.values`, só Automático é disponibilizado: capabilities genéricas
antigas não provam suporte a toggles. Controle desconhecido é recusado no backend,
sem fallback silencioso para outro valor.

`message.thinking` é dado de protocolo separado da resposta: não é renderizado,
copiado, salvo em mensagens ou enviado no próximo histórico. O streaming continua
expondo apenas `message.content`. Não injeta `/no_think`, tags de controle ou
instruções similares em turnos do usuário. Texto que o usuário escrever
explicitamente não é reescrito por uma substituição global.

## Perfil por modelo e memória

No seletor do Chat, **Ajustar geração do modelo** abre o diálogo lazy de perfil.
A abertura é uma ação explícita que consulta metadados, sem carregar pesos nem
gerar resposta. Nada consulta `/api/show` ao iniciar o Hub. O envio explícito
também revalida capacidades para não confiar em perfil de um modelo substituído.

Perfil armazenado por proprietário + endpoint aprovado + identificador do modelo.
Não altera o padrão pessoal de outros módulos/usuários e não acompanha outro host
por coincidência de nome. Migração **009-chat-model-profiles**, aditiva, cria uma
tabela de preferências; migrações 001–008 e suas linhas/esquemas permanecem intactos.

| Campo | Padrão | Limites |
| --- | --- | --- |
| thinking | auto | auto/on/off conforme capacidades; nível string opcional |
| contextTokens | 4096 | 2048–32768 e no máximo o limite informado pelo modelo |
| maxMessages | 24 | 2–64, incluindo turno atual |
| maxInputChars | 24000 | 4000–128000 unidades UTF-16; orçamento de contexto pode ser menor |
| keepAliveSeconds | 0 | 0, 60, 300 ou 600 segundos |
| ramGiB / vramGiB | null | Perfil manual do dispositivo do Ollama, 0–100000 GiB |
| resourcesConfirmed | false | Obrigatório com recursos informados para contexto >4096 ou retenção >0 |

Sem contexto informado nos metadados, o teto conservador é 4096. Não aceita
contexto arbitrariamente grande, retenção infinita ou comandos de shell. Até
256 perfis por proprietário; atualizações de um perfil existente continuam permitidas.

A estimativa combina tamanho instalado ×1,15, margem de 256 MiB e cache KV f16
aproximado por `4 × camadas × embedding × (cabeças KV / cabeças) × contexto`.
RAM e VRAM são manuais; podem envolver offload/recursos compartilhados. Não medem
memória livre nem garantem desempenho. Se faltam metadados de KV, a UI informa
estimativa desconhecida; ainda rejeita pesos conhecidos maiores que os recursos
informados. Perfis que excedem a estimativa de RAM+VRAM são recusados antes de salvar/enviar.

`keep_alive` é aplicado só em geração autorizada. Zero preserva a liberação
imediata anterior; períodos positivos podem evitar recargas entre perguntas.
Abrir a aplicação/perfil não aquece modelos. **Liberar modelo da memória** é ação
explícita com confirmação de runtime compartilhado, enviando generate sem prompt,
keep_alive zero, sem apagar pesos. O runtime confirma a operação; não é uma geração
de teste. A retenção escolhida pode continuar após fechar o Hub, até expirar no Ollama.

## Seleção coerente de contexto

O contexto é montado do fim para o começo, em turnos completos, sem separar uma
resposta de seu usuário anterior. Reserva espaço para o system prompt, framing
e output. O proxy conservador usa bytes UTF-8 e margens; não é um tokenizer do
modelo nem uma prova exata de tokens. Mantém limites de mensagens/caracteres e
usa `num_ctx` validado. Nunca corta uma string para fazê-la caber.

O output é limitado a `min(1024, contextTokens/4)` tokens no Chat, preservando
espaço em contexto 2048; Cat Study mantém 1024. Conteúdo final continua limitado
a 16.000 caracteres e transporte a 512 KB, inclusive chunks de thinking.
Thinking pode consumir o orçamento antes da resposta, aumentando latência ou
resultando em erro de resposta vazia; não se promove raciocínio a resposta final.

Se nem o turno atual cabe, retorna erro explícito para aumentar contexto com
recursos suficientes ou reduzir a mensagem. O rascunho permanece no cliente;
uma mensagem de usuário já registrada não é apagada. Contexto antigo omitido
continua informado em `start.omittedMessages` e no banner do Chat. O histórico
persistente completo continua acessível/exportável, mesmo quando não enviado ao modelo.

## API e segurança

Rotas novas sob os mesmos middlewares de autenticação/proprietário PERSONAL_LOCAL,
Origin e limite de corpo do Chat:

- POST `/api/chat/models/profile` — `{ model }`: perfil salvo, endpoint, tamanho,
  capacidades resumidas; requer modo LOCAL_SERVER consentido e modelo instalado.
- PUT `/api/chat/models/profile` — `{ model, profile }`: valida esquema, capacidade,
  recursos e modelo/host; persiste somente para esse proprietário. Perfil contém
  todos os campos da tabela acima. Na V1.4, salvar o perfil vale para o próximo
  envio, preservando a geração atual. Revogar autorização continua cancelando.
- POST `/api/chat/models/unload` — `{ model, confirm: true }`: liberação explícita;
  recusa durante geração ativa do proprietário. Não exclui pesos nem threads.

IA OFF ou endpoint não aprovado bloqueiam chamadas upstream. IDs não autorizam
acesso a perfis de outro usuário; nenhuma rota aceita endpoint arbitrário no body.
`/api/show`/liberação usam endpoint já aprovado, timeout, redirect error,
credentials omit e resposta JSON de até 1 MB. Sem HTML remoto, pesos ou fallback cloud.

Backup V6 e exportação Chat V1 continuam compatíveis e não importam consentimento
ou perfis de execução de um arquivo. A nova tabela fica no backup completo SQLite
do DATA_DIR. **Código anterior à migração 009 recusa esse histórico de esquema**;
antes de atualizar instalação real, faça backup verificado pré-009. Para rollback,
use uma cópia pré-009 em diretório separado, sem remover tabela/histórico à mão.
Nenhum banco pessoal foi migrado nos testes desta entrega.

## Cópia, SVG e acessibilidade

**Copiar mensagem** envia somente `message.content` ao clipboard, sem autor,
modelo, botões, ícones ou markup da interface. Código continua com cópia própria.
Para seleção normal dentro do histórico, o handler clona o fragmento selecionado,
remove estruturalmente SVGs decorativos/botões e grava text/plain + HTML limpo.
Preserva seleção parcial, blocos e palavras legítimas como “svg”, inclusive código.

Ícones de autor/cópia são aria-hidden e não focáveis; os controles têm nome
acessível. Não há `replace('svg', '')`, limpeza da resposta por palavra ou edição
de mensagens já salvas. A origem literal do problema em outros consumidores de
clipboard não foi reproduzida, mas a saída HTML do caminho corrigido não contém
elementos SVG que possam virar nomes de tags ao colar.

## Validação e evidências

- `npm run typecheck`: aprovado.
- `npm test`: **108 servidor + 14 frontend = 122 aprovados**.
- `npm run build`: web/servidor aprovados.
- `npm run test:browser`: **oito suítes aprovadas**, incluindo nova suíte universal.
- Regressões: prompt geral/Study, pergunta geral, verbos japoneses/hiragana/kanji,
  continuidade/idiomas, modelo pequeno/grande por fixture, ON/OFF/níveis e controles
  desconhecidos, contexto/turnos/omissões, RAM/VRAM/retenção, liberação explícita,
  cancelamento sem resposta parcial, isolamento de perfis/endpoint e IA OFF,
  autenticação/Origin, integridade da migração e recusa de downgrade.
- Browser: diálogo de perfil por ação, modos auto/on/off, contexto/retenção opt-in,
  mensagens sem marcadores internos, copiar conteúdo original e seleção limpa,
  preservação de texto SVG legítimo, temas e mobile emulado.
- Após refinamento da estimativa mínima e do diálogo, typecheck, a suíte unitária
  universal, build e E2E universal foram repetidos; o diálogo mobile foi inspecionado.

Ollama **0.40.16**, Windows, modelo já instalado **qwen3:0.6b**. `/api/show`
declarou `thinking.values=[false,true]`, default true e contexto 40960. O comando
`node scripts/verify-chat-universal.mjs --real` passou com banco temporário,
quatro gerações reais (auto/auto/on/off), perguntas gerais/japonês, alternância
inglês/português e cópia, sem download/exclusão de pesos ou alteração de padrão
pessoal. O flag real não faz parte da suíte automática. A tarefa atual autoriza
testes com modelo instalado quando disponível; nenhum modelo maior foi instalado.

**Limite de qualidade observado:** o modelo 0.6B produziu uma explicação falsa
para café e confundiu formas/exemplos do verbo japonês. As respostas de 2+2
alternaram idiomas corretamente. O teste real comprova integração e controles,
não precisão factual/linguística. Prompt geral não substitui capacidade do modelo.
Modelos maiores foram simulados para contrato/recursos, não homologados fisicamente.
Capturas e JSON com prompts/respostas de teste estão em artifacts, ignorados pelo Git.
Não incluem notas, credenciais ou conversas pessoais. Cancelamento novo foi validado
com fixtures, sem afirmar nova homologação física de cancelamento/offline.

Windows/Chrome e viewport mobile 390×844 foram exercitados. Linux/macOS/Docker,
GPU física, modelos de níveis nomeados reais e outros tokenizers permanecem sem
teste físico. Nenhuma dependência pesada, provider novo, RAG, busca web, ferramenta
ou edição automática de notas foi adicionada.

## Arquivos, bundle e entrega

Criados prompt geral, política/contexto de modelo, migração 009, testes universais,
diálogo lazy de perfil e helper de clipboard. Modificados transporte/tipos Ollama,
serviço/repositório/rotas do Chat, registro de migrações, componentes de mensagem,
fixtures antigas com metadados show e script test:browser. Nenhum arquivo excluído.
Contratos de conversa/mensagem e migrações anteriores preservados. Layout geral e
CSS do Antigravity mantidos; apenas controles funcionais reutilizam estilos existentes.

Bundle comparado ao registro RC1, kB bruto/gzip, no build final:

| Chunk | Base RC1 | Universal |
| --- | --- | --- |
| Entrada principal | 306,40 / 96,05 | 306,40 / 96,04 |
| ChatPrimitives | 21,44 / 6,62 | 23,52 / 7,31 |
| ChatModelProfile lazy (novo) | — | 5,50 / 1,96 |
| CSS do diálogo lazy (novo) | — | 0,63 / 0,33 |
| CatChatLateral | 3,59 / 1,33 | 3,59 / 1,33 |
| ModelManager | 25,25 / 8,33 | 25,25 / 8,33 |
| Editor compartilhado | 420,43 / 133,64 | 420,43 / 133,64 |

PR complementar em rascunho sobre `fix/cat-hub-rc1`, sem merge automático.
Revisar a migração/backup pré-009 antes de integrar; a cadeia anterior ainda exige
revisão e retarget conforme o plano RC1. Não houve promoção de release/tag.

Fontes oficiais consultadas: [thinking](https://docs.ollama.com/capabilities/thinking),
[/api/show](https://docs.ollama.com/api-reference/show-model-details.md),
[/api/chat](https://docs.ollama.com/api/chat) e
[context length](https://docs.ollama.com/context-length).
