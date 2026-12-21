# CatHub 1.12.2 · Perfil do editor

Medições locais de 21/12/2026. Cada célula mostra **antes → depois**. A referência é a compilação que já continha as correções de autosave e ciclo de vida. Os [resultados por execução](perfil-editor-1.12.2.json) incluem as amostras de memória antes e depois da coleta de lixo.

## Conclusões

Na nota de 1 milhão de caracteres, o pico amostrado do heap caiu 53% e a CPU dos renderers caiu 21%. Não houve ganho consistente de latência de digitação. A mediana de entrada aumentou nos três tamanhos. O RSS do servidor também aumentou em alguns cenários, especialmente em 10 mil caracteres. Com duas rodadas, pequenas diferenças nos tempos de gravação e serialização são inconclusivas.

O corretor enviou quatro blocos nas quatro pausas da nota maior após a verificação inicial. Antes, percorria o texto de 2.000 parágrafos a cada pausa. Ainda há uma passagem pelos nós para identificar blocos já processados. A fila prioriza o bloco do cursor e a área visível. Cada lote tem até 128 blocos e mira 32 mil caracteres. Um parágrafo muito longo pode ultrapassar esse volume. A tokenização acontece no Worker local.

As métricas reutilizam os blocos imutáveis do ProseMirror. O LRU existente mantém seus limites e reutiliza os pesos calculados. O servidor evita reler conteúdo para verificações de existência e consulta os ancestrais da página para verificar bloqueios. Os ganhos medidos refletem o conjunto das mudanças.

A revisão de mídia encontrou vídeos com preload desativado, proteção contra respostas após desmontagem e limpeza de listeners de imagem. A temporização de feedback de cópia agora é cancelada na desmontagem. Não se comprovou vazamento de mídia. O ensaio não exercitou reprodução prolongada nem a WebView física.

## Método

Intel Core i5-12450H, Linux, Node 22.24.0 e Chromium headless 159.0.8154.6 com viewport de 1440 × 900. Duas execuções independentes por compilação, com servidor local e base temporária nova por execução. O diretório temporário estava em tmpfs. Os tempos de escrita não representam a latência de um SSD. O corretor português/inglês, autosave e checkpoints ficaram ativos.

As tabelas mostram a média das duas execuções. Cada execução usou parágrafos de 500 caracteres em português e inglês, com texto repetido. O teste escreveu quatro sequências de dez caracteres no fim de cada nota, com intervalos de pelo menos 32 ms. A cada sequência, aguardou a confirmação da limpeza do rascunho. Conferiu o texto final no servidor. A carga não representa todos os padrões de vocabulário, mídia ou documentos com um único parágrafo gigante.

## Edição e persistência

Tempos em ms. Latência de entrada mede do evento beforeinput até o próximo requestAnimationFrame, com 40 entradas por tamanho em cada rodada. É uma aproximação do tempo até o próximo quadro. Não inclui a apresentação física no monitor. Os demais tempos são medianas por rodada. PATCH e rascunho vão do início do fetch aos cabeçalhos da resposta. Confirmação vai da última entrada até a resposta do PATCH e inclui o debounce. Limpeza inclui também a resposta da remoção do rascunho.

| Caracteres | Entrada p50 | Entrada p95 | Rascunho | PATCH | Confirmação | Limpeza |
|---|---:|---:|---:|---:|---:|---:|
| 10 mil | 5,2 → 5,5 | 16,1 → 16,6 | 10,4 → 9,4 | 11,2 → 9,8 | 764,9 → 763,5 | 776,2 → 773,3 |
| 100 mil | 6,7 → 8,4 | 17,4 → 16,5 | 16,5 → 13,9 | 23,6 → 21,6 | 779,3 → 776,5 | 793,5 → 789,0 |
| 1 milhão | 22,2 → 23,1 | 34,0 → 33,5 | 78,0 → 77,6 | 136,4 → 131,0 | 913,0 → 908,5 | 974,4 → 973,8 |

Tempo acumulado por 40 entradas em ms. CPU do renderer soma tempo de CPU dos processos renderer do Chromium, incluindo trabalho em threads. Tarefas da thread principal vêm do contador TaskDuration do CDP e não devem ser somadas à CPU. CPU do servidor soma usuário e sistema de process.cpuUsage. O tempo de parede inclui pausas. As duas últimas colunas são microbenchmarks separados, com 11 lotes por tamanho no navegador. Valores próximos de zero ficam sujeitos à resolução do relógio.

| Caracteres | Parede | CPU renderer | Tarefas principais | CPU servidor | PM toJSON | JSON.stringify |
|---|---:|---:|---:|---:|---:|---:|
| 10 mil | 6039 → 6007 | 1225 → 1200 | 613 → 604 | 251 → 153 | 0,01 → 0,01 | 0,03 → 0,03 |
| 100 mil | 6119 → 6124 | 1400 → 1320 | 785 → 715 | 270 → 275 | 0,05 → 0,05 | 0,28 → 0,34 |
| 1 milhão | 7543 → 7515 | 4075 → 3215 | 2911 → 2210 | 1012 → 967 | 0,70 → 0,55 | 5,90 → 6,10 |

## Memória em MiB

Heap é o heap JavaScript do alvo principal via CDP, sem o heap isolado do Worker. O pico é o maior de quatro pontos de amostragem, não o máximo absoluto. A coluna pós-GC usa duas coletas forçadas. RSS é memória residente ao final do cenário. A soma dos renderers via /proc pode contar páginas compartilhadas, e exclui os processos GPU e principal do Chromium. O servidor é medido separadamente, sem forçar GC no Node.

| Caracteres | Pico do heap | Heap pós-GC | RSS renderers | RSS servidor |
|---|---:|---:|---:|---:|
| 10 mil | 13,0 → 12,2 | 10,2 → 10,2 | 232,8 → 233,4 | 206,4 → 232,4 |
| 100 mil | 16,7 → 13,8 | 11,5 → 11,1 | 241,9 → 241,8 | 210,3 → 207,8 |
| 1 milhão | 63,8 → 29,8 | 21,9 → 17,0 | 301,1 → 296,7 | 244,2 → 246,5 |

## Trocas de documento

100 trocas entre 16 notas de 10 mil caracteres, excedendo o limite de 12 páginas do LRU. A cada 25 trocas houve pausa de 800 ms, amostragem e GC. Os tempos incluem o custo da instrumentação e das pausas. As contagens após GC incluem o restante da aplicação.

| Trocas | Heap bruto | Heap pós-GC | RSS renderer pós-GC | Nós DOM | Listeners JS | Editores destruídos vivos | Workers |
|---|---:|---:|---:|---:|---:|---:|---:|
| 0 | 19,5 → 15,8 | 14,0 → 13,6 | 267,7 → 269,7 | 1499 → 1498 | 741 → 598 | 1 → 0 | 1 → 1 |
| 25 | 27,5 → 18,7 | 15,0 → 13,5 | 274,9 → 275,8 | 1604 → 1603 | 771 → 628 | 1 → 0 | 1 → 1 |
| 50 | 26,9 → 17,5 | 15,1 → 13,6 | 279,2 → 277,6 | 1604 → 1603 | 771 → 628 | 1 → 0 | 1 → 1 |
| 75 | 26,9 → 20,9 | 15,2 → 13,7 | 272,6 → 273,1 | 1604 → 1603 | 771 → 628 | 1 → 0 | 1 → 1 |
| 100 | 27,1 → 21,1 | 15,7 → 14,1 | 274,7 → 273,9 | 1604 → 1603 | 771 → 628 | 1 → 0 | 1 → 1 |

As 100 trocas, incluindo as pausas, levaram 40,00 s antes e 39,34 s depois.

Após voltar à biblioteca, aguardar 12 segundos e forçar GC, o RSS dos renderers em MiB ficou em 265,1 → 201,8, o heap em 15,2 → 13,4, os Workers em 1 → 0 e os editores destruídos ainda alcançáveis em 1 → 0.

O snapshot anterior mostrou um caminho forte do cache cachedPreserveItemsPlugins de prosemirror-history até o último editor editado. A retenção era limitada a uma instância neste ensaio. A correção usa o plugin de histórico em um estado mínimo isolado ao destruir um editor editado. Nenhuma transação é enviada ao editor real. O Worker compartilhado agora termina depois de oito segundos sem usuários ou ao desativar a correção. A queda após GC e os contadores estáveis não sustentam a hipótese de vazamento linear por troca. O RSS inclui alocações nativas e memória reservada pelo alocador.

## Cofre offline

Após a fase de navegador, o teste ativou o cofre e executou seis alterações do título da nota maior. A instrumentação existe apenas no processo filho do benchmark. Mede todas as chamadas a serialize e saveDatabase no intervalo, incluindo gravações auxiliares. A duração do PATCH inclui verificação de acesso, SQLite, criptografia, escrita e transferência da resposta completa. Não se deve interpretar a diferença de medianas como tempo de uma operação isolada.

| Métrica | Antes → depois |
|---|---:|
| Imagem SQLite (MiB) | 9,96 → 9,77 |
| Imagens gravadas | 7,0 → 7,0 |
| Serialização integral (ms) | 1,19 → 1,34 |
| Proteção e escrita (ms) | 23,39 → 23,64 |
| PATCH completo (ms) | 126,62 → 137,31 |
| RSS servidor (MiB) | 305,0 → 277,1 |

A gravação integral por confirmação e a política criptográfica foram preservadas. O tamanho da imagem pode variar entre execuções. O benchmark mede a implementação existente e não simula falta de energia.

## Reprodução

Use Node e Chromium compatíveis com o projeto. Após instalar as dependências e o navegador do Playwright, execute `npm run build` e `npm run bench:editor`. O script escreve o JSON em stdout e o progresso em stderr. Para uma compilação anterior preservada, defina BENCH_BUILD com o caminho da raiz que contém server/dist e web/dist e as dependências do servidor. BENCH_HEAP é opcional e deve apontar para um arquivo novo e privado fora do repositório. O perfil do heap pode conter texto de documentos. Todos os documentos deste ensaio foram sintéticos.

Nos dados brutos, words conta o número de palavras únicas por envio no protocolo interno antigo e blocks conta blocos enviados ao Worker novo. A aplicação anterior percorria todos os parágrafos antes de deduplicar palavras. A versão atual envia apenas os blocos ainda sem resultado. Esses dois contadores usam unidades diferentes.

## Validação final

Após as rodadas comparativas, o teste adicional de OCR em parágrafo único excedeu o limite de 140 segundos. A amostragem da pilha apontou para o cálculo de posição por caractere em `posAtCoords` na identificação da área visível. A versão final consulta o elemento visível com `elementFromPoint` e `posAtDOM` e dispensa o cálculo quando só existe um bloco de texto. O teste de navegador então confirmou a colagem, gravação e reabertura dos 4.900.016 caracteres exatos. As tabelas acima antecedem esse último ajuste e não medem seu efeito.

O build e o typecheck passaram. A suíte automatizada teve 355 aprovações e duas integrações ignoradas, por sincronização por pasta pausada e dependências opcionais de vídeo. Os testes usaram bases temporárias.
