# CatStudy AI — plano da Fase 2

**Status: não implementada.** Esta proposta não declara FTS5, RAG, geração de
exercícios, embeddings, WebLLM ou provedor externo como recursos disponíveis.
O marco anterior é a [Fase 1](CATSTUDY-AI.md), com testes locais determinísticos.
Antes de iniciar esta fase, validar também um Ollama real e um modelo local no
hardware do usuário, incluindo privacidade, qualidade e consumo de recursos.

## 1. Busca textual com autorização

- Verificar suporte FTS5 na versão de SQLite utilizada. Criar migração nova,
  posterior à 007, sem editar migrações publicadas.
- Indexar somente texto sanitizado de notas e aulas; não imagens, senhas,
  sessões, respostas privadas de provas ou prompts de chat por padrão.
- Guardar tipo, ID de entidade e proprietário; manter índice em criação,
  edição, exclusão e restauração, inclusive para bancos já preenchidos.
- Consultar com parâmetros e limites; validar sintaxe/termos de MATCH, paginação,
  tamanho de snippet e autorização pelo proprietário na consulta e no detalhe.
- Não confiar em userId, IDs ou filtros fornecidos pelo cliente para autorização.
- Testar que IDs, títulos, snippets, contagens e metadados de outra conta não vazam.

## 2. Recuperação e fontes

- Primeiro mostrar ao usuário os trechos recuperados e suas origens. Exigir
  autorização para incluí-los no contexto e aplicar orçamento explícito de caracteres.
- Tratar cada trecho como dado não confiável, separado das instruções do sistema.
  Não oferecer ferramentas de execução ou escrita ao modelo.
- Associar IDs de citação às entidades autorizadas no servidor; a UI constrói os
  links. Nunca confiar em uma URL arbitrária ou referência inventada pelo modelo.
- Revalidar proprietário ao abrir a origem e mostrar fonte removida/indisponível.
- Distinguir texto citado do documento, inferência do modelo e resposta sem fonte.
- Integrar à proposta de [URLs diretas](NAVEGACAO-URLS.md), que também ainda é futura.

## 3. Exercícios gerados e sugestões de correção

- Gerar rascunhos estruturados a partir de seleção autorizada, com esquema de
  validação, limites e identificação clara de conteúdo gerado.
- Mostrar enunciado, alternativas, gabarito e explicação antes de salvar.
- Somente o usuário confirma criação pelos serviços existentes de exercícios;
  respeitar revisões, snapshots, contexto e proprietário.
- Para respostas abertas, gerar apenas sugestões. Não registrar nota, correção,
  evidência de domínio ou aprovação automaticamente.
- Persistir uma avaliação manual somente por ação explícita no fluxo existente,
  com rastreio de que o usuário revisou a sugestão.

## 4. Embeddings opcionais

- Manter desligados por padrão. Definir modelo local, versão, dimensão, política
  de atualização/exclusão e orçamento antes de escolher armazenamento vetorial.
- Não vetorizar toda a biblioteca ao ligar o chat. Exigir seleção/consentimento
  específico e tarefas de indexação canceláveis, com progresso e limites.
- Aplicar autorização antes e depois da recuperação; testar mudanças de
  proprietário, conteúdo excluído e índices desatualizados.
- Exportar/excluir vetores e metadados com regras próprias de privacidade.

## 5. BROWSER experimental

- Implementar outro adaptador, carregado apenas após escolha e consentimento.
- Avaliar WebLLM em worker com detecção de WebGPU e orçamento de memória/armazenamento.
- Mostrar tamanho/licença/origem do modelo antes do download, com confirmação,
  progresso, cancelamento e remoção de cache.
- Distinguir baixar pesos pela rede de enviar conteúdos para inferência remota.
- Isolar dados de chat por conta; pesos de modelo podem ser cache público local,
  mas prompts não devem virar cache compartilhado.
- Em incompatibilidade, informar o motivo e manter os demais módulos funcionando.
  Nunca migrar silenciosamente para servidor próprio ou nuvem.
- Fazer testes em hardware real desktop e celular. Não inferir suporte apenas
  porque `navigator.gpu` existe.

O [WebLLM oficial](https://webllm.mlc.ai/docs/) documenta inferência em navegador
com WebGPU e suporte a workers. Nenhum runtime ou modelo foi instalado nesta fase.

## 6. EXTERNAL continua condicionado a nova autorização

Definir separadamente allowlist de provedores HTTPS, armazenamento de credenciais,
consentimento por destino/contexto, custos, política de dados e prevenção de SSRF.
Uma preferência antiga para LOCAL_SERVER jamais deve autorizar EXTERNAL.
Mudanças dos modos persistidos precisam de nova migração apropriada.

## Critérios mínimos para declarar a Fase 2 disponível

- Testes de índices em base existente/nova, sincronização de edição/exclusão e backup.
- Testes de isolamento de busca, trechos, referências e vetores por proprietário.
- Testes com prompt injection em conteúdo recuperado, sem efeitos de escrita.
- Fontes clicáveis comprovadamente ligadas aos trechos usados, e tratamento de
  referências inventadas, excluídas ou inacessíveis.
- Exercícios e correções só persistem após confirmação humana, sem alterar notas
  de provas, histórico ou domínio por uma chamada do modelo.
- Cancelamento, limites, OFF e revogação de consentimento em todos os adaptadores.
- Validação com modelo real, mais typecheck, testes, build e navegador em
  1440×1000 e 390×844. Relatar honestamente os dispositivos não validados.
