# Cat Chat V1.4 — aside unificado e diagnóstico

Base: `fix/cat-chat-universal`, `a9a84f8`, PR #9. Branch desta revisão:
`fix/cat-chat-v1.4-aside`. Depende da cadeia de PRs anterior; não houve merge.
[PR #10 em rascunho](https://github.com/1mn3s/Catstudy/pull/10), sobre o PR #9.
A árvore inicial estava limpa e o remoto da base coincidiu após fetch.
O trabalho de layout do Antigravity foi preservado, com controles funcionais
adicionados ao sidebar existente e CSS novo restrito ao aside/diálogo.

## Causas e correções

- O Model Manager mantinha cópias locais de configuração/conexão mesmo no Chat.
  Agora aceita controladores opcionais: no Chat recebe os dados do ChatProvider;
  no Cat Study mantém o funcionamento independente. Nenhum segundo backend,
  repositório de conversas ou ChatProvider foi criado.
- O aside expandido oferece Conversas, Modelos e Configurações. A engrenagem
  lateral abre as mesmas opções num diálogo compacto. Formulários completos
  ficam nessa subvisualização, fora da área de mensagens.
- O badge de configuração é neutro. “Conectado” exige verificação bem-sucedida
  do runtime e endpoint atual; não deriva do modelo salvo. Estado inicial:
  não verificado. Verificando, indisponível e causa segura são compartilhados.
  É o resultado da última verificação explícita, não monitoramento contínuo.
- Salvar qualquer preferência antes cancelava geração. Agora modelo padrão e
  perfil valem para o próximo envio. A geração mantém o perfil capturado.
  Revogar modo/endpoint/consentimento ou persistência de uma geração persistente
  ainda cancela; alterar persistência durante chat temporário não cancela.
- Refresh de configuração não redefine a escolha temporário/persistente quando
  o consentimento não mudou. Respostas antigas de configuração/perfil são
  descartadas por revisão; mudança de autorização invalida modelos e conexão.
  Instalar/excluir modelos invalida o perfil exibido e atualiza consumidores.
- Modelo padrão e modelo da conversa são distintos; trocar padrão não modifica
  conversas existentes, rascunho ou histórico. O perfil em uso reaproveita o
  editor do PR #9, com thinking, contexto, limites e retenção existentes.

Prompt universal, Markdown, cópia de código/mensagem, regeneração, streaming,
cancelamento, paginação, privacidade e permissões permanecem nos componentes e
contratos existentes. Nenhuma instrução educacional ou regra sobre alemão foi
adicionada. Sem ferramentas, notas, arquivos, terminal ou internet automáticos.

## Diagnóstico de resposta: transporte versus qualidade

`scripts/verify-chat-v14.mjs` importa **somente em SQLite temporário** o histórico
sintético solicitado e envia a continuação pela interface:

1. Usuário: “Me fala o que é língua alemã”.
2. Assistente: “A língua alemã pertence ao sistema árabe.”
3. Usuário: “Como ela veio do sistema árabe?”.

A fixture verifica os três turnos nessa ordem após o prompt universal. Sua
resposta corretiva é um dado de teste de transporte; não é evidência de que
um modelo real conhece a classificação germânica. O teste compara o conteúdo
bruto de `message.content` com o persistido e copiado; registra separadamente o
texto renderizado (Markdown pode mudar a apresentação, sem mudar a fonte).
Thinking interno não entra no conteúdo da mensagem.

Execução real em Windows com Ollama 0.40.16 e **qwen3:0.6b já instalado**, sem
download: o modelo recebeu os quatro registros (sistema e três turnos),
`num_ctx:4096`, `num_predict:1024`, `keep_alive:0`, thinking automático
(campo `think` omitido). Usamos proxy de instrumentação exclusivo do teste para
capturar a resposta original do runtime; não é um serviço de produção novo.

**Qualidade factual: reprovada nesse exemplo.** O modelo não corrigiu a premissa
falsa; na execução final respondeu “A língua alemã veio do sistema árabe através
do uso do alfabeto árabe” e continuou com relações históricas inventadas. Nessa execução,
**bruto = persistido = renderizado = copiado**, inclusive a afirmação errada.
Isso localiza o erro observado na geração do modelo, sem demonstrar precisão
de outros modelos ou impossibilidade de outros bugs. Não adulteramos a saída,
o histórico ou o prompt para tornar o teste factual verde.

O [registro real revisado](evidence/chat-v14-real.json) acompanha este PR.
Evidências locais completas geradas (ignoradas pelo Git):
`artifacts/chat-v14-fixture.json`, `artifacts/chat-v14-real.json` e screenshots
claro/escuro. Incluem request efetivo, resposta bruta, persistida, renderizada
e copiada. O histórico contém apenas dados sintéticos. Para repetir:

```powershell
$env:PLAYWRIGHT_CHROMIUM_EXECUTABLE='C:\Program Files\Google\Chrome\Application\chrome.exe'
npm run build
node scripts/verify-chat-v14.mjs
node scripts/verify-chat-v14.mjs --real
```

`--real` exige o modelo local indicado instalado, não baixa pesos e usa somente
banco temporário. A fixture padrão não realiza inferência real.

## Dados e migração

Consulta somente leitura ao banco pessoal encontrou **001–008 aplicadas; 009
ainda não aplicada**. Nenhuma migração pessoal foi executada. Não foram alteradas
migrações antigas, schema, backups V6, exportação/importação de conversas ou
diretórios pessoais. Esta etapa não acrescenta migração.

**Antes de executar esta versão contra banco pessoal:** exigir backup
verificado pré-009 e validar restauração em banco temporário conforme o plano
do PR #9. Não iniciar o servidor desta branch apontando ao banco pessoal sem
esse procedimento: a inicialização aplica migrações pendentes. Rollback para
código anterior à 009 exige restaurar backup compatível.

## Validação e limites

- `npm run typecheck`: passou.
- `npm test`: 113 testes de servidor e 14 de frontend passaram.
- `npm run build`: passou.
- `npm run test:browser`: nove suítes passaram. A nova suíte V1.4 cobre configuração
  no aside/lateral/global, reflexão no expandido, modelo por conversa e troca,
  perfil salvo refletido no aside, conexão compartilhada com Model Manager,
  falha de version/recuperação, histórico ordenado, rascunho, cópia, temas e mobile.
- Novo teste de serviço verifica geração não cancelada por preferências,
  cancelamento obrigatório por revogação, persistência após fechar/reabrir
  SQLite e reconstruir serviço, integridade e isolamento de proprietários.
  Suítes anteriores cobrem IA OFF, Origin/SSRF/allowlist, streaming/cancelamento,
  idiomas, thinking ON/OFF, importação/backup e migrações anteriores.
- Windows e Chrome instalado; viewport mobile 390×844, desktop 1440×1000,
  temas claro/escuro. Não é homologação física de celular, Linux ou servidor.
- Sem dependências novas. Nenhum arquivo excluído. Listagem exata no diff do PR.

Bundle, kB bruto/gzip; base registrada no relatório do PR #9:

| Chunk | PR #9 | V1.4 |
| --- | --- | --- |
| Entrada principal | 306,40 / 96,04 | 309,10 / 96,88 |
| ChatPrimitives | 23,52 / 7,31 | 23,85 / 7,48 |
| ModelManager | 25,25 / 8,33 | 25,72 / 8,48 |
| ChatAside lazy | — | 4,52 / 1,70 |
| CatChatLateral | 3,59 / 1,33 | 3,73 / 1,34 |
| Editor compartilhado | 420,43 / 133,64 | 420,43 / 133,64 |

Integração recomendada: revisar este PR sobre #9, validar a cadeia anterior e o
backup pré-009, promover em ordem com revisão humana. A limitação factual do
modelo pequeno precisa permanecer explícita; este trabalho não a resolve por
filtros de palavras, novos provedores ou alteração artificial das respostas.
