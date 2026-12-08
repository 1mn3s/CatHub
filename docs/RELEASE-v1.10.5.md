# CatHub 1.10.5

Esta atualização deixa os cards da Central de Plugins mais limpos e corrige erros de carregamento de módulos após atualizações.

- **Cards de Plugins mais clean:**
  - Botões compactos sem quebra de linha (`Baixar`, `Abrir`, `Ativar`) e rodapé alinhado.
  - Remoção de descrições duplicadas e excesso de badges no card, mantendo os detalhes completos ao clicar no título ou no ícone de informações.
  - Superfície mais limpa, cabeçalho compacto e metadados essenciais (categoria, conectividade e tamanho).
- **Recuperação automática de chunks atualizados:**
  - Tratamento para `vite:preloadError` e falhas de importação dinâmica (`Failed to fetch dynamically imported module`) com recarregamento único protegido contra loop.

## Atualização

Instale o pacote correspondente ao seu sistema sobre a versão anterior. Nenhuma nova migração de banco de dados é necessária em relação à `1.10.4`.
