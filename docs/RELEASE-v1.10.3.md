# CatHub 1.10.3

Esta atualização adiciona os **Cadernos de Análise** no Chat de IA — um fluxo local no estilo NotebookLM para reunir documentos, consultar fontes com referências verificáveis e gerar materiais de estudo.

- **Cadernos de Análise persistentes:**
  - Crie cadernos com até 100 fontes (PDFs com fallback de OCR local via Tesseract, arquivos de texto, texto colado e notas/documentos da biblioteca), respeitando proprietário e senhas de pastas.
  - Indexação em fila SQLite com retomada automática após reinício do servidor.
  - Busca híbrida: pesquisa lexical (FTS5/BM25) + busca semântica local opcional via Ollama (`/api/embed`), além de busca direta de trechos nas fontes sem gastar IA.
  - Painel de fontes com arrastar e soltar (*drag & drop*), filtro rápido, seleção em lote e badges de status.
- **Modos de análise, referências verificáveis e estudo:**
  - Três modos dedicados: **Pergunta pontual** (com sugestões rápidas), **Resumo completo** (leitura integral por lotes) e **Comparar fontes** (2 a 12 fontes).
  - Citações validadas no servidor antes da exibição, abrindo a evidência destacada com contexto, página, linha, seção e suporte automático a tema claro/escuro.
  - Geração e salvamento de notas de estudo, quadros comparativos, perguntas com gabarito e revisão editável de flashcards com preservação das referências.

## Atualização

Instale o pacote correspondente ao seu sistema sobre a versão anterior. A migração `034` adiciona as tabelas de cadernos sem alterar notas ou dados existentes. Os cadernos ficam armazenados no SQLite/cofre nativo (não entram no backup JSON nem na sincronização de notas).
