# Etapa B — gerenciador de modelos Ollama

Implementado sobre `2.0.0-alpha.6`, mantendo a migração 007 e backups V1–V6.
A Etapa A PERSONAL_LOCAL permanece disponível. Nenhum banco pessoal, upload ou
modelo real foi alterado para desenvolver ou testar esta etapa.

## O que foi entregue

Em **Configurações e dados → Inteligência artificial → IA · Modelos**, ou pelo
mesmo botão no painel CatStudy AI:

- Seleção de runtime aprovado e consentimento explícito; OFF continua padrão.
- Verificação manual de versão, modelos instalados e modelos em execução.
- Pesquisa em catálogo local revisado e entrada manual de identificador oficial.
- Estimativa de tamanho, licença e requisitos disponíveis; links para a origem.
- Download com confirmação de origem/licença e espaço no dispositivo do runtime.
- Streaming de etapa, bytes e percentual das camadas conhecidas.
- Cancelamento, erros, timeout, desconexão e nova tentativa explícita para retomar.
- Seleção de modelo instalado como padrão persistido por proprietário.
- Exclusão confirmada; modelos atualmente listados em execução são bloqueados.
- Desligar toda a IA cancela as operações desse proprietário.
- Interface responsiva, foco dos diálogos aninhados e carregamento sob demanda.

Abrir o gerenciador só consulta metadados do próprio CatStudy. Consultar Ollama
exige ativação e clique em Verificar runtime. Nenhuma ação de gerenciamento chama
chat, executa modelo, instala o executável Ollama ou envia conteúdo de estudo.

## Como usar

1. Tenha Ollama instalado e iniciado no dispositivo escolhido. Desative cloud com
   `OLLAMA_NO_CLOUD=1` no processo Ollama; o CatStudy não consegue verificar isso
   remotamente. Não exponha sua porta na internet.
2. O administrador configura a allowlist `CATSTUDY_AI_ENDPOINTS`. O padrão é
   `http://127.0.0.1:11434`; veja [configuração de privacidade](CATSTUDY-AI.md).
3. Abra IA · Modelos, selecione o runtime, marque o consentimento e salve.
4. Verifique o runtime. Um erro de conexão não instala nem inicia Ollama.
5. Escolha um modelo do catálogo ou informe `nome:tag`. Confira origem, licença
   e espaço livre **no dispositivo do runtime**, incluindo cache e margem extra.
6. Confirme o download. Após conclusão, escolha o modelo padrão se desejar.
7. Em falha ou cancelamento, Baixar ou retomar exige nova confirmação. Não há
   retry automático, retomada agendada ou promessa de recuperar todo o progresso.

`127.0.0.1` identifica a máquina do backend/runtime, não o telefone que abre a UI.
O gerenciador não mede disco/RAM de outro dispositivo. A confirmação de espaço é
manual; os requisitos não são garantia de desempenho. O catálogo inicial contém
dois modelos Qwen3 e é um snapshot de 17/11/2026, não a biblioteca Ollama inteira.
Modelos fora do snapshot mostram tamanho/licença/requisitos como indisponíveis.

## API adicionada

Todas as rotas usam `/api`, autenticação existente ou perfil interno PERSONAL_LOCAL.
Mutações exigem Origin válido e presente. OFF recusa operações no runtime antes
de qualquer acesso à rede; o catálogo local continua consultável.

| Método | Rota                   | Operação                                                        |
| ------ | ---------------------- | --------------------------------------------------------------- |
| GET    | /ai/models/catalog?q=  | Pesquisa de metadados locais revisados                          |
| GET    | /ai/models/runtime     | Versão, instalados e em execução                                |
| POST   | /ai/models/pull        | `{requestId, model, confirm:true, spaceConfirmed:true}`; NDJSON |
| POST   | /ai/models/pull/cancel | `{requestId}`; somente operação do proprietário                 |
| PUT    | /ai/models/default     | `{model}`; valida instalação e persiste preferência             |
| DELETE | /ai/models             | `{model, confirm:true}`; exclusão no runtime                    |

O stream envia `progress` com status, completed, total e percent (null quando
desconhecido), seguido de `done`; falhas enviam `error` com código e mensagem segura.
O percentual considera camadas já informadas pelo runtime e pode mudar quando uma
nova camada aparece. A conclusão só é aceita após status `success` do Ollama.

## Segurança, concorrência e cancelamento

- Só endpoints exatos aprovados, IPs privados/loopback e caminhos fixos. Não há
  URLs de registros arbitrários, DNS livre, redirects, credenciais ou shell.
- Downloads aceitam apenas `nome[:tag]` da biblioteca oficial. Nomes cloud,
  URLs, namespaces/registries alternativos e comandos são recusados.
- API de pull usa `stream:true`, sem habilitar transporte inseguro.
- Uma mutação de modelos por endpoint/processo; cancelamento é por proprietário.
  Não há coordenador entre múltiplos processos CatStudy ou outros clientes Ollama.
- OFF, mudança de configuração e exclusão dos dados de IA abortam operações ativas
  desse proprietário. Uma seleção de modelo atrasada não pode reativar OFF.
- Fechar o gerenciador aborta sua conexão. O cancelamento propaga AbortSignal até
  fetch/reader do runtime; a interrupção de download compartilhado e a retenção
  de camadas dependem do Ollama. Não é garantido interromper outro cliente.
- Timeout sem eventos: CATSTUDY_AI_TIMEOUT_MS, padrão 60 s e máximo 120 s.
  Consultas/exclusão têm teto de 10 s; pull tem também teto total de duas horas.
- Respostas JSON limitadas a 1 MB; NDJSON de pull a 8 MB; até 256 camadas,
  validação de bytes e máximo de 64 mil caracteres por bloco incompleto.
- Excluir um modelo é ação sobre um runtime compartilhado: outros aplicativos
  podem depender dele. A checagem de execução não é um bloqueio atômico do Ollama.
  Excluir o padrão limpa a preferência desse proprietário; outros usuários
  continuam sujeitos à validação de modelo instalado antes de gerar.
- Não há logs de prompts, envio de documentos ou modificação de notas/avaliações.

O catálogo revisado evita consulta automática à internet. O pull autorizado faz
o **runtime Ollama** acessar seu registro para baixar pesos. Isso é diferente de
enviar notas a um provedor de inferência externo.

## Arquivos alterados

- Backend: `modules/ai/model-catalog.ts` e `model-manager.ts` novos; `routes.ts`,
  `service.ts` e `ollama.ts` ampliados. Nenhuma migração foi necessária.
- Frontend: `ModelManager.tsx`, `ModelManagerLauncher.tsx`, `models.css` novos;
  `AIContext.tsx`, `AIPanel.tsx` e `App.tsx` integram a ferramenta.
- Compartilhados: `Dialog.tsx` evita que o foco/Escape do diálogo filho seja
  tratado pelo pai; `AsyncFeature.tsx` aceita rótulo de saída adequado ao contexto.
- Testes: `server/src/model-manager.test.ts`, `scripts/verify-model-manager.mjs`
  e script `test:browser` do package.json.
- Documentação: este relatório, README, tudo.txt e referências das etapas anteriores.

## Validação

Executados: `npm run typecheck`, `npm test`, `npm run test:web`, `npm run build`
e `npm run test:browser`. Resultado: **52 testes de servidor + quatro de frontend
= 56 aprovados**, além das três suítes de navegador.

Os testes novos cobrem OFF sem chamadas, não autenticado, Origin, consentimento,
identificadores, listagem/execução, progresso, seleção/exclusão, timeout, redirects,
erros sanitizados, bytes inválidos, cancelamento isolado, retomada e OFF enquanto
um download ou seleção de padrão está em andamento. A regressão mantém editor,
currículo, exercícios, avaliações, backups e modo local sem login.

No Chrome Windows, a UI foi testada em 1440×1000 e 390×844 com runtime temporário
compatível: fluxo completo, cancelamento/retry, exclusão, estado OFF, erros,
foco/Escape de modais aninhados e ausência de overflow. Capturas verificadas em
`artifacts/models-desktop.png` e `artifacts/models-mobile.png`.

O gerenciador carrega sob demanda em aproximadamente 11,1 kB de JS (4 kB gzip),
sem pesos ou novas dependências de produção. Durante a revisão visual foram
corrigidos o cabeçalho em rolagem e a apresentação de arquivos pequenos em KB.

Não houve instalação/download/inferência real, teste físico com outro dispositivo
LAN, medição de memória/disco do runtime, teste Linux/Docker/Safari ou validação
de cancelamento em diferentes versões reais do Ollama. O transporte foi validado
com fixtures HTTP; compatibilidade e desempenho reais ainda precisam ser medidos.

## Próximas etapas

Etapa C: assistant-ui, conversas múltiplas persistentes e operações de mensagens.
Etapa D: seleção explícita de fontes, FTS5, autorização por proprietário e citações.
Essas etapas continuam pendentes; o chat existente permanece disponível.

## Referências oficiais consultadas

- [Pull e eventos de progresso](https://docs.ollama.com/api/pull.md)
- [Excluir modelo](https://docs.ollama.com/api/delete.md)
- [Modelos em execução](https://docs.ollama.com/api/ps)
- [Qwen3 0.6b: tamanho e licença](https://ollama.com/library/qwen3:0.6b)
- [Qwen3 1.7b: tamanho e licença](https://ollama.com/library/qwen3:1.7b)
