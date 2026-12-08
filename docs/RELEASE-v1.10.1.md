# CatHub 1.10.1

Esta atualização adiciona o modo de apresentação de slides com Reveal.js diretamente a partir das notas e ajusta referências internas de versão.

- **Apresentação de slides com Reveal.js (100% open-source, MIT e offline):**
  - Disponível no menu **Exibição → Apresentar slides** de qualquer nota.
  - Divisão automática por divisores (`---`) ou títulos `H1`/`H2`, preservando imagens, código, tabelas, callouts, fórmulas LaTeX (KaTeX) e diagramas Mermaid.
  - Suporte ao modo árvore com **Subnotas** (navegação 2D horizontal/vertical no estilo Trilium), notas do apresentador (`Fala:` / `Nota:`), grade de visão geral (`O`), transições, temas, tela cheia (`F`) e impressão/exportação para PDF.
- **Consistência de versão:**
  - User-Agent do capturador web (`clip-preview.ts`) e fallback de versão nos heartbeats da sincronização por pasta (`folder-files.ts`) agora usam `APP_VERSION` automaticamente.

## Atualização

Instale o pacote correspondente ao seu sistema sobre a versão anterior. Nenhuma nova migração de banco de dados é necessária em relação à `1.10.0`.
