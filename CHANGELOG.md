# Changelog — Cat Hub

## RC1 em preparação — 2026-11-18

Integração ainda em revisão; não é um release publicado. O identificador de
build permanece `2.0.0-alpha.6` até a promoção coordenada descrita em
[RC1](docs/RC1.md).

- Base integrada dos PRs #1–#7: Workspace V3, Cat Chat V1/V1.1, configurações
  independentes, Model Manager V2/V2.1 e diagnóstico de conexão do Ollama.
- Importação aditiva do Cat Chat V1, com persistência opt-in, validação, limites,
  novos IDs e transação atômica; aceita backup global e exportação individual.
- Navegação para mais de 50 conversas e mais de 100 mensagens; mensagens recentes
  primeiro, acesso explícito às anteriores, conversa selecionada preservada ao filtrar.
- Rascunho preservado em falhas e ao alternar entre Chat lateral e expandido;
  mensagens de configuração deixam de afirmar conectividade sem verificação.
- Cat Study V6 mantém formato e compatibilidade V1–V6; exportação recusa anexos
  ausentes em vez de omiti-los silenciosamente, e importação limita o corpo em streaming.
- Cat Hub padronizado como aplicação principal no README, título/descrição HTML,
  rodapé, health e log de inicialização. Cat Study e Cat Chat continuam módulos.
- Novos testes de recuperação, integridade, isolamento, paginação e fluxo integrado.
  Harness opt-in para Ollama real sem download/exclusão de pesos.

Sem RAG, pesquisa web, Locally Uncensored, VS Cat, novos provedores ou edição
automática de notas. Não houve renomeação de repositório, banco ou diretórios.
