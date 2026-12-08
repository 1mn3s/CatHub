# Cadernos de análise

No Chat de IA, abra **Cadernos** ou **Abrir cadernos**. Crie um caderno, adicione fontes e aguarde o status **Pronto**. A conversa usa apenas as fontes selecionadas desse caderno; para voltar aos anexos temporários ou à pesquisa web, escolha **Conversa geral**. Trocar o caderno inicia uma nova conversa. Ao reabrir uma conversa salva, o caderno correspondente é restaurado.

## Fontes e processamento

- Importação de vários PDFs e arquivos de texto, texto colado e vínculos com notas/documentos indexados da biblioteca.
- Até 100 fontes por caderno. Na importação de arquivos, até 50 MB por arquivo; textos importados diretamente têm limite de 20 milhões de caracteres por fonte. Requisições também respeitam o limite global de 65 MB. Conteúdo acima dos limites é recusado, nunca cortado silenciosamente.
- PDF.js extrai o texto de cada página. Páginas sem texto passam pelo Tesseract local, em português e inglês. O primeiro uso de OCR pode exigir download de recursos. O OCR não interpreta imagens, tabelas ou diagramas como um modelo de visão e não garante leitura correta de PDFs complexos.
- A extração inicial ocorre no navegador e exige manter a aba aberta. **O caderno guarda o texto extraído; não arquiva o arquivo PDF original.** Guarde o original separadamente. Interromper uma importação preserva as fontes já salvas.
- Após o texto chegar ao servidor, uma fila SQLite processa lotes de até 32 trechos. O cursor é persistido em cada transação: reiniciar o servidor retoma o último lote concluído. A fila depende do servidor em execução, sem exigir uma aba aberta.
- Trechos têm até 1.800 caracteres e sobreposição aproximada de 160 caracteres, sem atravessar páginas ou títulos Markdown. Mantêm offsets, linha, página quando registrada e seção.
- As fontes podem ser desmarcadas, removidas ou reprocessadas. Reprocessar uma nota/documento vinculado usa o conteúdo atual da biblioteca. A consulta detecta alterações e agenda reindexação, sem usar trechos antigos nessa resposta.
- Fontes da biblioteca continuam sujeitas ao usuário proprietário e às senhas de pastas. Fontes bloqueadas/removidas não podem ser consultadas nem abertas como texto. Se o desbloqueio da sessão expirar ou o servidor reiniciar, uma fonte protegida pode exigir desbloqueio e reprocessamento.

## Busca textual e semântica

A busca textual usa FTS5/BM25 por trecho. Não exige outro serviço. A busca considera apenas as fontes habilitadas e prontas do caderno.

Para habilitar busca por significado, instale um modelo de embeddings no seu Ollama (por exemplo, `ollama pull embeddinggemma`). Em **Busca semântica local**, informe o servidor aprovado e o nome exato do modelo. O servidor precisa estar incluído em `CATSTUDY_AI_ENDPOINTS`; por padrão, é aceito `http://127.0.0.1:11434`.

O backend usa `POST /api/embed` com lotes de oito trechos, sem truncamento automático. Gera vetores locais, armazena-os no mesmo SQLite e combina os rankings lexical e semântico por reciprocal rank fusion. O modelo de embeddings é independente do modelo usado para conversar. Mudar o modelo/endpoint invalida os vetores anteriores e agenda sua reconstrução. Falhas semânticas preservam o índice textual; reprocessar a fonte tenta novamente.

Os vetores são percorridos em streaming com similaridade de cosseno, conservando somente os melhores candidatos em memória. Essa primeira implementação evita uma extensão nativa adicional de banco vetorial; o custo da busca semântica ainda cresce com o número de trechos indexados. Bibliotecas muito grandes precisam de medição antes de expandir os limites.

Na pergunta pontual, o chat envia somente trechos que caibam no orçamento de contexto do modelo. Prioriza diversidade entre fontes recuperadas e informa omissões/indisponibilidade. Sem correspondências, a amostra inicial é identificada como amostra.

## Modos de análise e materiais de estudo

O seletor **Tipo de análise** separa três fluxos:

- **Pergunta pontual:** recuperação lexical/semântica dos trechos pertinentes. Não representa leitura integral.
- **Resumo completo:** percorre todos os trechos indexados de todas as fontes selecionadas, produz sínteses intermediárias por lote e consolida primeiro cada fonte e depois o conjunto. O progresso mostra fontes e trechos percorridos; a resposta informa a cobertura. Síntese completa significa cobertura do processamento, não transcrição de todos os detalhes nem garantia de interpretação correta.
- **Comparar fontes:** percorre cada fonte separadamente, consolida concordâncias, diferenças e lacunas, e inclui uma síntese individual de cada fonte consultada. Ausência de informação não deve ser tratada como discordância. Aceita de duas a doze fontes por execução.

Resumo e comparação exigem fontes prontas e acessíveis. Uma mudança de seleção, texto, versão ou autorização interrompe a execução para evitar misturar versões. O orçamento de leitura é independente do histórico normal do chat. Se o contexto disponível for insuficiente, o app pede para aumentar o contexto ou reduzir o pedido; não omite partes silenciosamente. As etapas são sequenciais, usam o provedor/modelo já autorizado e respeitam cancelamento e o limite geral de geração. O progresso das análises não é retomado após encerramento; a retomada persistente da fila refere-se à indexação das fontes.

Em **Formato do resultado**, escolha resposta, nota de estudo, quadro comparativo, perguntas com gabarito ou flashcards. Nas ações de uma resposta salva, **Criar quadro**, **Criar perguntas** e **Criar flashcards** transformam aquela resposta, percorrendo suas partes e preservando referências originais, sem depender de ela caber no histórico do chat. Essa operação se identifica como material derivado da resposta anterior, não como nova leitura completa dos documentos.

**Salvar como nota** preserva a estrutura Markdown e os links de evidência. **Revisar e salvar flashcards** abre uma revisão editável: escolha o baralho, ajuste perguntas e respostas, remova cartões e salve no sistema de flashcards existente. Duplicados no mesmo baralho são ignorados. O verso mantém as referências clicáveis.

## Referências verificáveis

Cada trecho recebe um marcador emitido pelo servidor. O modelo deve citá-lo junto das afirmações. Antes de liberar a resposta, o servidor converte somente os marcadores conhecidos em links e confere versão, permissão, offsets e correspondência do texto com a fonte. Marcadores ou destinos inventados são removidos com aviso. Quando o modelo não fornece referências válidas, o app informa a lacuna e lista trechos consultados separadamente das afirmações.

O link abre uma página com o trecho destacado, contexto ao redor, página quando registrada e linha. Reprocessar, alterar ou remover uma fonte torna referências antigas indisponíveis ou desatualizadas, com mensagem explícita. Uma fonte posteriormente desmarcada ainda pode ser aberta por uma referência antiga, desde que continue existindo e autorizada; ela não entra em novas análises nem em geração de materiais.

Essa verificação confirma existência e localização da evidência. Não comprova que o trecho sustenta a conclusão nem elimina erros do modelo. Durante a geração, o app mostra o progresso; o texto do caderno é apresentado depois da verificação das referências.

## Persistência e backup

A migração 034 acrescenta tabelas de cadernos, fontes, trechos e FTS, além do vínculo opcional das conversas. Não altera os textos originais da biblioteca. Excluir um caderno apaga suas fontes/índices e desvincula as conversas, preservando o histórico e os originais da biblioteca.

Os dados ficam no SQLite existente e acompanham a proteção do cofre quando ele está habilitado. **O backup JSON e a sincronização de notas não incluem os cadernos.** Para preservá-los, use a cópia nativa do banco/cofre e do diretório de dados. Essa exclusão também aparece no inventário do backup JSON.

## Validação

- `node --import tsx --test server/src/notebooks.test.ts`: divisão sem lacunas, retomada, isolamento, busca híbrida, bloqueios, leitura de início/meio/fim, comparação de fontes, materiais derivados e referências válidas/inventadas/desatualizadas.
- `npm run test:notebooks`: build e navegador com PDF/texto de teste, retomada da fila, busca, resumo completo, comparação em tabela, abertura de evidência destacada, revisão e salvamento de flashcards e notas com referências. Capturas em `artifacts/notebooks/`.
- Os provedores simulados validam o protocolo e o fluxo; não medem a qualidade nem a velocidade de um modelo real.
