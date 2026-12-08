# Pesquisa web com modelos locais

O CatHub faz a busca e a leitura dos sites no backend; o Ollama ou servidor compatível recebe as evidências e escreve a resposta. Ativar **Web** ou **Pesquisa Profunda** usa internet para consultar buscadores e páginas, mantendo a geração no provedor local selecionado.

## O que mudou

- **Web em modelos locais:** faz uma consulta e tenta ler até três páginas relevantes, em vez de enviar apenas os resumos do buscador.
- **Pesquisa Profunda:** planeja até três consultas, reúne resultados, remove links repetidos com parâmetros de rastreamento, distribui as primeiras fontes entre domínios e tenta ler até seis páginas.
- As consultas preservam expressões entre aspas, anos e operadores `site:`. Termos técnicos podem ganhar um ângulo de documentação oficial. URLs públicas informadas na pergunta entram como fontes candidatas e podem ser lidas diretamente.
- O leitor remove menus e scripts e seleciona passagens relacionadas à pergunta em diferentes posições da página. Uma resposta importante no meio ou no fim do artigo não depende de estar nos primeiros caracteres.
- O contexto é distribuído entre evidências de acordo com o tamanho configurado do modelo, sem aumentar automaticamente `num_ctx`, consumo de RAM ou parâmetros de geração.
- O prompt dos modelos locais apresenta as evidências depois do histórico, com títulos, URLs e distinção entre trechos da página e resumo do buscador. Solicita respostas concretas, exemplos, comparação quando útil e links junto das afirmações.
- Fontes mostram **trechos lidos** ou **só busca**. Falhas de leitura, ausência de resultados e fontes omitidas por limite de contexto geram avisos. O app não descreve recortes como leitura integral.

## Como direcionar os sites

Use o operador na própria pergunta:

```text
Como funciona o checkpoint WAL? site:sqlite.org
Explique este recurso usando "termo exato" site:docs.exemplo.org
Analise este artigo: https://www.exemplo.org/artigo
```

O filtro de domínio é conferido nos resultados: uma resposta de Wikipédia não substitui silenciosamente uma consulta restrita a outro site. Um domínio institucional recebe apenas um pequeno desempate de ordenação; isso não significa garantia de confiabilidade.

## Buscadores

O fluxo mantém SearXNG opcional, DuckDuckGo HTML e Wikipédia como alternativa. Para usar uma instância SearXNG já configurada com respostas JSON, defina no ambiente do servidor e reinicie:

```dotenv
CATSTUDY_SEARXNG_URL=http://127.0.0.1:8080
```

Esse endereço representa uma instância que você administra; o CatHub não instala um buscador nem contrata serviços. Sem essa configuração, continuam valendo as alternativas existentes. O limite de tempo de um buscador deixa espaço para tentar o próximo, dentro de um prazo global.

## Limites

Sites podem bloquear requisições, exigir JavaScript, login ou retornar conteúdo não suportado. O leitor aceita HTML e texto; não executa JavaScript, não atravessa paywalls e não processa PDFs neste fluxo. As páginas têm limites de tempo e tamanho. O leitor não usa cookies da sessão do usuário.

As URLs dos artigos, resoluções DNS e cada redirecionamento são verificados antes da conexão, impedindo leitura de endereços privados pelo leitor público. A conexão de leitura é fixada no endereço público resolvido.

Modelos pequenos continuam tendo limitações de raciocínio, seguimento de instruções e síntese. O novo fluxo melhora a evidência disponível; não garante a qualidade de modelos maiores ou de serviços de pesquisa em nuvem. Fontes insuficientes e contexto muito pequeno devem ser tratados como limitações, sem inventar resultados.

## Verificação

`server/src/research-quality.test.ts` verifica filtro de sites, diversidade, duplicados, evidência no fim de páginas, orçamento de contexto, cancelamento, bloqueio de destinos privados e entrega real das evidências ao transporte de um modelo simulado. Os testes não fazem pontuação de qualidade de um LLM real.
