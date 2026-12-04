# CatHub 1.7.0

Esta versão melhora o uso de livros grandes, textos completos de OCR e fontes da biblioteca nas conversas com IA local.

## Livros e documentos completos

- Removidos os tetos fixos de 20 MB dos anexos e os cortes de caracteres e blocos das notas e da importação TXT/Markdown.
- Upload e download de anexos usam streaming. PDFs aceitam requisições HTTP por intervalo de bytes.
- Texto pesquisável e OCR são preservados integralmente. A extração nativa percorre todas as páginas do PDF.
- Upload interrompido remove o arquivo parcial. Pedidos de cache verificam a existência do anexo antes de responder.

## Consulta da biblioteca com IA

- Notas anexadas recuperam o OCR vinculado pela nota ou pelo arquivo, além do texto do editor.
- A pergunta é pesquisada ao longo do documento. Os trechos relevantes substituem o envio apenas dos primeiros caracteres.
- Perguntas de continuação retomam o tema anterior. A busca reconhece acentos e algumas variações de termos, incluindo crucificação.
- Citações usam os marcadores de página disponíveis e a localização por linha. Sem marcadores, a página é indicada como não registrada.
- O link **Ver ocorrências** abre o relatório dos resultados textuais, inclusive dos trechos que não couberam no contexto do modelo.
- OCR e extração nativa realizados pelo usuário são indexados automaticamente para consulta da IA.

## Correções da revisão

- Trechos reduzidos mantêm a palavra encontrada e não misturam páginas adjacentes.
- A seleção entre fontes considera relevância antes da quantidade de menções.
- Anotações curtas são preservadas mesmo quando existe OCR associado.
- Abrir outro arquivo limpa o texto e a prévia anteriores no estúdio OCR.
- A reindexação reconhece documentos idênticos indexados com o formato anterior de hash.
- Troca de visualização, renomeação e restauração mantêm a versão correta do documento, evitando falsos conflitos no salvamento. Atualizações da listagem não avançam a versão de um conteúdo que ainda não foi recarregado.
- As fontes e os relatórios continuam respeitando o usuário e o bloqueio das notas.

## Uso e atualização

Instale na mesma pasta da versão anterior para continuar usando os dados configurados. O instalador não inclui dados pessoais.

OCR antigo já salvo no índice pode ser recuperado pela nota ou pelo vínculo ao arquivo. Se o texto existia apenas na janela de OCR, salve-o no índice ou extraia novamente. Conteúdo cortado por versões anteriores deve ser reimportado a partir do original.

O contexto de cada modelo local continua finito. O livro é preservado no armazenamento; a IA recebe evidências selecionadas. O relatório cobre as ocorrências dos termos e variações pesquisados e não garante todas as referências indiretas ao assunto. A qualidade final da resposta depende do modelo e da qualidade do OCR.

## Validação

Testes automatizados cobrem arquivos de 70 MB, textos de milhões de caracteres, buscas no final dos documentos, acesso a fontes protegidas e integridade dos dados. Os testes de navegador incluem extração de um PDF de 251 páginas e o envio de evidências para um provedor local simulado; não avaliam a qualidade de um modelo real.
