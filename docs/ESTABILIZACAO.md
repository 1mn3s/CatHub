# Revisão de estabilidade e pendências

Data: 17/11/2026. Base preservada: `2.0.0-alpha.6`.

A revisão partiu do código atual e manteve as alterações locais anteriores.
Não reescreveu o sistema, não mudou contratos de API ou migrações e não alterou
o banco pessoal. A Biblioteca, o menu compartilhado, os temas, os módulos
educacionais e o funcionamento opcional da IA foram preservados.

## Problemas corrigidos

| Área                | Problema identificado                                                              | Correção                                                                                                   |
| ------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Autosave            | Um PATCH com falha podia devolver um lote antigo por cima de edições mais recentes | Fila por página, com mesclagem que preserva o valor mais recente de cada campo                             |
| Autosave            | Uma navegação podia terminar enquanto novas edições aguardavam outra gravação      | A fila drena os lotes serialmente antes de liberar a transição                                             |
| Proteção ao fechar  | O aviso considerava pendências, mas não requisições já em andamento                | `hasUnsaved()` cobre lotes pendentes e gravações em curso                                                  |
| Exportação          | Backup e Markdown podiam refletir uma versão anterior ao editor                    | Exportações aguardam confirmação das gravações; falha impede o download                                    |
| Exclusão            | Uma gravação antiga podia competir com a exclusão da página                        | Aguarda a fila e só esquece a entrada após DELETE confirmado                                               |
| Login/logout        | A sessão podia ser encerrada com pendências fora da seleção atual                  | Logout aguarda a fila completa                                                                             |
| Notas               | Resposta de GET atrasada podia substituir a nota selecionada depois                | Contador de navegação descarta respostas obsoletas; detalhes antigos não ficam editáveis durante o loading |
| Plano de ensino     | Seleção por atalho podia ficar invisível na árvore recolhida                       | Expansão dos ancestrais da entidade aberta, em vez dos ancestrais da seleção anterior                      |
| Plano de ensino     | Falha de guarda após navegações concorrentes podia deixar o loading preso          | Finalização de busy e erros vinculada à navegação vigente                                                  |
| Módulos sob demanda | Falha de chunk podia derrubar a tela inteira                                       | Fronteira de erro compartilhada, tentativa explícita de reabertura e retorno à Biblioteca no Plano/Painel  |
| IA                  | Resposta acima de 4 mil caracteres tornava inválida a próxima requisição           | Planejamento de contexto com mensagens inteiras dentro dos limites; omissões são informadas antes do envio |
| IA                  | Texto ainda não enviado sumia ao recolher o painel                                 | Rascunho mantido somente na memória da sessão; falhas não apagam a mensagem                                |
| IA                  | Uma leitura antiga de preferências podia sobrescrever uma configuração recém-salva | Revisão de configuração impede aplicar a resposta antiga                                                   |
| IA                  | Histórico opt-in só era acessível por download                                     | Leitura explícita do histórico salvo, sem reenviá-lo ou executar modelo automaticamente                    |
| IA                  | Cancelar podia exigir rolar até o fim da resposta                                  | Controle adicional de interrupção no cabeçalho fixo do painel                                              |
| Feedback            | Um timer de aviso antigo podia esconder uma mensagem nova                          | Cancelamento do timer anterior ao publicar novo aviso                                                      |
| Documentação        | Textos antigos chamavam recursos existentes de futuros                             | README, ambiente e introdução do dashboard atualizados; arquitetura antiga marcada como registro histórico |

## Organização dos ajustes

O backup agora indica preparação, evita cliques duplicados e mostra avisos dentro
de Configurações, em vez de deixá-los encobertos pelo modal.

- `features/library/saveQueue.ts`: fila de persistência desacoplada do React,
  com testes de falha, concorrência, mesclagem e drenagem.
- `features/ai/contextBudget.ts`: orçamento do contexto com testes de tamanho,
  mensagens grandes e preservação da mensagem atual.
- `components/AsyncFeature.tsx`: isolamento de erro e Suspense reutilizados no
  editor, Plano de ensino, Painel e painel de IA.
- `npm test`: agora executa servidor e os testes de lógica do frontend.
  `npm run test:web` permite executar apenas os quatro testes do frontend.

O retry de módulo recria a instância de React.lazy. Alguns navegadores mantêm
falhas de módulos ESM em cache; nesses casos a reabertura pode falhar de novo e
exigir recarga após salvar. Não há recarga automática ou descarte de rascunhos.

## Validação

Executados na base atual:

- `npm run typecheck`: web e servidor.
- `npm test`: 41 testes de servidor e quatro testes do frontend, sem falhas.
- `npm run build`: web e servidor.
- Navegador Chrome headless com conta, SQLite e servidores temporários.

A suíte de navegador preserva os cenários anteriores e acrescenta:

- carregamento de módulo interrompido em outra página e recuperação da Biblioteca;
- duas notas abertas em sequência, com a resposta antiga retida até a nova nota abrir;
- PATCH retido enquanto se solicita backup: o download só ocorre após a gravação
  e contém o conteúdo novo, conferido no arquivo JSON;
- Markdown com o conteúdo mais recente;
- mensagem de IA mantida após recolher/reabrir o painel e após falha de geração;
- consulta ao histórico opt-in sem novas chamadas ao Ollama;
- resposta antiga de preferências retida até salvar OFF, sem reativar a UI depois;
- fluxos existentes de notas, currículo, exercícios, avaliações, CSV, temas e IA.

Os cenários principais usam 1440×1000 e 390×844. A IA segue validada por servidor
compatível temporário, sem download ou inferência de modelo real.

## O que continua planejado ou depende do ambiente

Esses itens não foram apresentados como concluídos:

- [URLs diretas](NAVEGACAO-URLS.md), incluindo recarga de nota e Voltar/Avançar.
- [Fase 2 de IA](CATSTUDY-AI-FASE-2.md): FTS5/RAG, fontes, embeddings,
  exercícios gerados, sugestões de correção e modelo no navegador.
- EXTERNAL e BROWSER continuam indisponíveis; não há ativação silenciosa de nuvem.
- Uma inferência Ollama real ainda exige configuração e validação no hardware escolhido.
- Rascunhos dos formulários de exercícios/avaliações não têm recuperação geral
  após sair; não foram transformados em autosave nesta revisão.
- Não há sincronização offline, concorrência entre dispositivos, limpeza automática
  de imagens órfãs ou auditoria independente de segurança/acessibilidade.
- Linux, Docker e Safari/iOS não foram executados nesta máquina.

As alterações estão locais. Não foi realizado novo commit, push ou deploy nesta etapa.
