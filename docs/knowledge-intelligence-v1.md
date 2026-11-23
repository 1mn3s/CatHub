# Knowledge Intelligence V1

Implementação local-first, com cinco PRs encadeados sobre Knowledge Core V1:

| Etapa | Branch | PR | Relatório |
|---|---|---|---|
| A — Ingestão, arquivos, backup e fontes visuais | feature/knowledge-ingest-v1 | [#12](https://github.com/1mn3s/Catstudy/pull/12) | [A](knowledge-intelligence-A.md) |
| B — Web Clipper com pareamento | feature/knowledge-clipper-v1 | [#13](https://github.com/1mn3s/Catstudy/pull/13) | [B](knowledge-intelligence-B.md) |
| C — PDF, OCR e FTS5 | feature/knowledge-ocr-search-v1 | [#14](https://github.com/1mn3s/Catstudy/pull/14) | [C](knowledge-intelligence-C.md) |
| D — MCP autenticado de leitura | feature/knowledge-mcp-v1 | [#15](https://github.com/1mn3s/Catstudy/pull/15) | [D](knowledge-intelligence-D.md) |
| E — Chat com fontes selecionadas | feature/knowledge-chat-sources-v1 | [#16](https://github.com/1mn3s/Catstudy/pull/16) | [E](knowledge-intelligence-E.md) |

## Uso

1. Abra **Conhecimento** no cabeçalho da Biblioteca. Importe um arquivo ou salve uma captura. Capturas e documentos têm listas próprias; o arquivo original é separado do editor Tiptap.
2. Para usar o Clipper, carregue `extensions/cat-clipper` como extensão não empacotada. Informe seu ID em Conhecimento > pareamento, gere uma credencial e copie-a para o popup da extensão. Aprove a permissão do host local. Capture somente a aba atual, confira a prévia e salve.
3. Abra um PDF na lista e use **Extrair texto do PDF**. Para imagens ou PDFs digitalizados, instale um pacote local `.traineddata`, confirme o tamanho, selecione o idioma e solicite OCR. Há progresso, cancelamento e repetição manual.
4. Use **Pesquisar conhecimento local** para palavras/frases e filtros. Notas/documentos na lixeira não aparecem nos resultados autorizados.
5. MCP começa desligado. Para um cliente externo, ative-o explicitamente, marque recursos, gere uma credencial e configure o endpoint HTTP de loopback com o Bearer token. Sete ferramentas de leitura ficam disponíveis apenas dentro dessa seleção.
6. No Chat, use **Usar fontes do Cat Study**, marque fontes, confira a prévia e aprove os trechos. Envie a pergunta com um modelo local já configurado. A lista de referências não representa validação factual da resposta.
7. Exporte documentos e seus arquivos pelo **pacote de backup** em Conhecimento. O backup JSON antigo não omite documentos silenciosamente: quando existem documentos, orienta o uso do pacote. Para bibliotecas acima dos limites do pacote, use backup completo do diretório com a aplicação parada.

## Adoção

As migrações 011–015 são aditivas; 001–010 foram preservadas. Não iniciar esta versão sobre o banco pessoal sem backup completo validado e um teste prévio de restauração em diretório descartável. A sessão de implementação usou bancos temporários. Não houve merge nem implantação sobre os dados pessoais.

Dependências de aplicação já instaladas, fontes locais e idiomas OCR preparados permitem uso sem internet. Nenhuma captura, documento, pesquisa ou OCR é enviado à nuvem. O envio de trechos ao endpoint de inferência local exige seleção/aprovação e a autorização existente do Chat. Clientes MCP recebem apenas o acesso explicitamente concedido. Credenciais não são incluídas em exportações de conteúdo; um backup integral de SQLite preserva estado de credenciais e deve ser restaurado sob controle do proprietário.
