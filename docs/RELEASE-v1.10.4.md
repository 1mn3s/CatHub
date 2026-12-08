# CatHub 1.10.4

Esta atualização aprimora a pesquisa web local e a Pesquisa Profunda com leitura mais confiável de páginas, melhor ordenação de evidências e maior transparência na interface.

- **Leitura de páginas e extração HTML mais resilientes:**
  - Suporte a respostas compactadas (`gzip`, `deflate`, `br`) em streaming com limite de tamanho descomprimido e detecção de `charset` pelo `content-type`.
  - Fallback automático para próximas fontes quando alguma página falha na leitura, além de aviso explícito para falhas parciais.
  - Decodificação de entidades HTML numéricas/hexadecimais, fallback de `<article>` curto para `<main>`/`<body>` e extração de `<title>` para URLs informadas diretamente.
- **Ranking, deduplicação e busca web:**
  - Deduplicação normalizando `www.`, barras finais de path e parâmetros extras de rastreio (`ref`, `si`, `igshid`, `mc_cid`, `mc_eid`).
  - Matching por palavra inteira, bônus para frases entre aspas, stopwords em português e inglês, seleção de passagens sem sobreposição e fallback para `en.wikipedia.org`.
- **Verificação de links e transparência na UI:**
  - Verificação de links externos citados pelo modelo em relação às fontes consultadas, com aviso em *Cobertura da pesquisa* quando houver URLs não verificadas.
  - Pílulas visuais para `trechos lidos` e `só busca` e painel expansível **Ver trechos lidos** direto nas respostas do chat.

## Atualização

Instale o pacote correspondente ao seu sistema sobre a versão anterior. Nenhuma nova migração de banco de dados é necessária em relação à `1.10.3`.
