# Painel e planejamento: organização das telas

25/11/2026, branch `feat/study-planner-phase-1`.

O painel exibia os doze widgets em uma página longa. No detalhe curricular, o módulo completo de exercícios aparecia entre o editor e os conteúdos descendentes. Essa composição dificultava distinguir a tela atual e exigia navegar acima/abaixo por áreas com responsabilidades diferentes.

O painel agora tem Visão geral, Estudar, Histórico e gráficos, Prática e progresso e Todos os widgets. A primeira reúne resumo/metas/recentes; a segunda, sessão/tarefas/calendário; a terceira, heatmap/distribuição/análise; a quarta, exercícios pendentes/revisões/progresso. A seção escolhida persiste em `cathub.dashboard.section.v1` no navegador. Personalizar widgets abre a visão completa, conservando ordem, largura, altura e visibilidade armazenadas. As seções usam uma grade adaptada ao conteúdo, com uma coluna quando não há um segundo widget para ocupar a linha. Nenhuma preferência de layout é regravada ao trocar de seção.

No planejamento, o detalhe de cada conteúdo tem abas de visão geral/aula, conteúdos filhos e exercícios, conforme o tipo. O editor não divide mais a mesma área visível com a tela completa de exercícios. A navegação chama a guarda de salvamento existente antes de trocar; falhas mantêm a seção atual. Exercícios são carregados na primeira visita e conservados ocultos nas outras abas, preservando rascunhos enquanto o mesmo item permanece aberto. Criar, duplicar, mover, abrir ou excluir um item restabelece uma seção válida para o destino. Voltar à biblioteca ou trocar de item mantém os contratos existentes de salvamento.

`WorkspaceTabs` compartilha os controles de navegação entre os módulos, com roles tablist/tab/tabpanel, indicação de seleção, setas, Home/End e foco visível. Cabeçalho e navegação do painel ficam fora da região rolável. As duas páginas deixam de impor altura mínima de 620px, evitando ultrapassar janelas baixas. Listas, Kanban e heatmap conservam rolagem própria quando necessária. A edição de metas fica recolhida até ser solicitada.

Trocar seção do painel não inicia, duplica, pausa ou encerra a sessão de estudo. O serviço global continua responsável pelo tempo. Correções abertas pelo histórico levam ao formulário de sessão e retornam ao histórico ao fechar. Os dados e esquemas de armazenamento não foram alterados.

Validação: typecheck, build e 67 testes de servidor/frontend; roteiros de navegador do projeto, incluindo regressões de currículo, exercícios e avaliações. Os testes novos verificam uma única área visível, salvamento antes de alternar, preservação de rascunho, navegação por teclado, persistência da seção e continuidade da sessão de tempo. A interface foi verificada em claro/escuro, celular, Full HD, QHD, 4K e janela de 1366×580. Capturas e logs estão em `artifacts/ux-layout-*`, `artifacts/learning-hybrid-*` e `artifacts/planner-detail-sections.png` (ignorados pelo Git).
