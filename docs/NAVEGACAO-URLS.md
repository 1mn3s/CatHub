# Planejamento de URLs diretas

Status: proposta para a próxima etapa; não há roteador ou leitura de URL implementada
nesta entrega. A Biblioteca permanece como home em `/`.

## Contrato proposto

Usar inicialmente navegação por fragmento (hash), compatível com a SPA self-hosted
atual e sem exigir alteração das rotas da API ou configuração de rewrites.
O hash é estado do frontend; nunca será enviado como caminho de API.

| URL proposta             | Destino                                         |
| ------------------------ | ----------------------------------------------- |
| `/`                      | Biblioteca inicial                              |
| `/#/library`             | Alias explícito da Biblioteca                   |
| `/#/library/:pageId`     | Nota da biblioteca                              |
| `/#/plan`                | Plano, seção Conteúdos                          |
| `/#/plan?view=learning`  | Avaliações e revisões                           |
| `/#/plan?view=exercises` | Exercícios globais                              |
| `/#/plan?view=import`    | Importador e exportações                        |
| `/#/plan/items/:itemId`  | Área, disciplina, curso, módulo, aula ou tópico |
| `/#/dashboard`           | Painel de aprendizagem                          |

IDs devem vir das entidades existentes. Nomes/títulos não são identificadores.
Tokens de autenticação, respostas, rascunhos, enunciados e dados pessoais não devem
ir no fragmento ou nos parâmetros. Busca/filtros podem permanecer locais nesta fase.

## Implementação incremental sugerida

1. Criar um parser tipado com lista fechada de seções e parâmetros permitidos;
   decodificar IDs com tratamento de erro e normalizar aliases.
2. Acrescentar um adaptador de navegação em App.tsx, mantendo AppSidebar e os
   callbacks públicos dos módulos. Não misturar parsing de URL com persistência.
3. Ligar os cliques aos destinos e atualizar histórico apenas depois que as
   guardas de salvamento autorizarem a transição.
4. Implementar recarga/abertura direta: aguardar autenticação e o carregamento dos
   dados antes de resolver a entidade. Login não deve perder o destino inicial.
5. Tratar Voltar/Avançar e edição manual do fragmento. Se uma guarda falhar,
   restaurar o destino anterior com supressão do evento gerado pelo próprio
   adaptador, mantendo o editor e evitando ciclos ou entradas duplicadas.
6. Após transição confirmada, atualizar título do documento e levar foco ao título
   da seção/conteúdo. Anunciar carregamento sem deslocar foco em cada autosave.
7. Só então estender a URLs de exercícios e tentativas de avaliações, com contrato
   próprio e preservação dos snapshots e dos prazos do servidor.

## Regras de segurança e recuperação

- O backend continua responsável por sessão, proprietário, prazos e validação.
- Um ID no hash não autoriza acesso nem fornece identificação de usuário à API.
- Para ID inexistente/sem acesso, mostrar mensagem recuperável e ação para voltar
  à Biblioteca; não deixar editor vazio como se o conteúdo tivesse sido apagado.
- Hash inválido deve cair na Biblioteca com comportamento previsível.
- Preservar todas as rotas `/api` e migrações 001–006.
- Evitar dois estados concorrentes: depois da adoção, a rota deve ser a fonte da
  seleção, enquanto o rascunho e as gravações continuam locais aos editores.

## Critérios de aceite para essa etapa futura

- `/` sempre abre a Biblioteca, com ou sem preferência de tema salva.
- Recarregar uma nota ou item mantém a seleção após autenticar.
- Voltar/Avançar funciona em todas as três seções sem perder alterações pendentes.
- Falha de salvamento mantém seleção, URL, conteúdo e foco no contexto anterior.
- Links de conteúdo excluído ou de outra conta apresentam recuperação adequada.
- IDs/fragmentos inválidos, parâmetros desconhecidos e navegação rápida têm testes.
- Menu de 274 px, ordem de links e comportamento móvel permanecem os mesmos.
- Testar 1440×1000 e 390×844, incluindo navegação por teclado e leitor de tela.
