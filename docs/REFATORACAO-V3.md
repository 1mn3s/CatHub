# CatStudy V3: refatoração incremental e leve

## Objetivo
Reduzir telas repetitivas e complexidade visual, sem retirar editor, notas, imagens, currículo, provas, correções, revisão espaçada nem dados persistidos. Trabalhar em alterações pequenas, reversíveis e testáveis.

## Primeira entrega nesta branch
- O painel mostra **seis indicadores principais**. Os outros dez continuam disponíveis em *Ver todos os indicadores*, sem novas chamadas HTTP nem exclusão de dados.
- O gráfico **Tempo registrado por disciplina** passa a usar uma **rosca SVG acessível**, agrupando os itens menores em *Outros* na legenda, mas mantendo a tabela detalhada integral.
- Os outros cinco gráficos continuam no componente `Chart.tsx`, adequado a períodos temporais ou listas de valores.
- **Nenhuma dependência de produção** foi adicionada, nenhuma migração foi alterada, nenhuma tabela ou rota foi excluída.
- A remoção das dez caixas redundantes da visão inicial ocorreu no JSX, não por CSS ocultando elementos.

## Refatoração estrutural proposta para próximas mudanças
1. **App Shell:** extrair de `web/src/App.tsx` uma composição única para sidebar esquerda, conteúdo central e assistente direito; esquerda e direita recolhíveis e redimensionáveis. Biblioteca continua como início.
2. **IA:** separar `AIPanel.tsx` em `ChatSidebar`, `ChatWorkspace` e `AISettings`; o gerenciador de modelos é a fonte única para configuração, sem repetir controles na conversa.
3. **Dados de conversa:** migração posterior a `007-ai` para threads/mensagens; opção de não persistir, streaming, cancelamento, exportação e histórico por instalação/perfil.
4. **Pesquisa:** FTS5 em notas e aulas com citações verificáveis, indexação opt-in, seleção de fontes e nenhuma escrita automática pela IA.
5. **Editor:** preservar Tiptap completo e todas as funções de texto/imagem; comandos slash, histórico e backlinks somente após estabilizar o shell.
6. **Limpeza real:** identificar componentes, exports, arquivos CSS, rotas e testes sem consumidores por busca estática **e** execução. Excluir arquivos comprovadamente órfãos com seus imports e testes. Não manter features inúteis apenas comentadas.

## Proibições de exclusão
- Não apagar `data/`, anexos, IDs, snapshots, histórico educacional ou tabelas em uso.
- Não alterar `001` a `007`; novas mudanças de esquema exigem migração nova.
- Não remover o modo AUTHENTICATED enquanto existir opção de instalação remota, nem expor PERSONAL_LOCAL fora do loopback.
- Não remover UI de login apenas porque o modo pessoal local a ignora: ela é necessária na modalidade autenticada atual.
- Não excluir CSS compartilhado sem verificar referências dinâmicas, e não eliminar fallbacks de acessibilidade.

## Referências externas e licenças (17/11/2026)
- [LibreChat](https://github.com/LibreChat-AI/LibreChat): MIT; código pode ser reutilizado se preservar copyright e aviso de licença. Preferir **componentes específicos**, não importar a aplicação, banco, auth e RAG completos.
- [Locally Uncensored](https://github.com/PurpleDoubleD/locally-uncensored): AGPL-3.0-only; evitar copiar código diretamente em um projeto MIT sem análise das obrigações de copyleft e disponibilização de fonte. Preferir API local compatível OpenAI, com token, allowlist, modo OFF e sem expor serviços à rede.
- [assistant-ui](https://github.com/assistant-ui/assistant-ui): verificar versão/licença e escolher primitives/runtimes mínimos. Preservar design do CatStudy.
- Os pesos de modelos têm termos de licença separados dos aplicativos e bibliotecas.

## Como conferir a primeira entrega
No Windows e após instalar dependências, na raiz:
```powershell
npm ci
npm run typecheck
npm test
npm run build
npm run test:browser
```
Validar desktop 1440×1000, mobile 390×844, temas claro/escuro, tabelas acessíveis, meses sem dados e disciplinas sem horas. Verificar que a soma exibida no gráfico corresponde à soma dos dados registrados, inclusive agrupados em Outros.

**Status:** alteração de código proposta em branch para revisão. A execução dos comandos acima ainda não foi realizada neste ambiente; não fazer merge sem validar.
