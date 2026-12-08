# CatHub 1.10.2

Esta atualização corrige sobreposições e reduz a poluição visual na barra superior (header) da área de notas.

- **Header limpo e sem sobreposições:**
  - Plugins externos instalados agora ficam agrupados dentro do menu **Mais** (exibidos na barra superior apenas quando ativos).
  - Breadcrumb do topo agora usa truncamento sem quebra de linha e fica oculto em telas `<= 1560px`, evitando colisões com os controles de edição e ações da direita.
  - Em telas `<= 1280px`, abas inativas da navegação usam modo compacto (ícone com tooltip) e o indicador de fonte no botão **Exibição** é ocultado para manter o cabeçalho legível.

## Atualização

Instale o pacote correspondente ao seu sistema sobre a versão anterior. Nenhuma nova migração de banco de dados é necessária em relação à `1.10.1`.
