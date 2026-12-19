# CatHub 1.10.14

Esta atualização limita a retenção de documentos na memória e acrescenta acompanhamento dos downloads de vídeo.

- O cache de documentos mantém até 12 notas, com orçamento estimado de 16 MB, descartando primeiro as menos acessadas. Documentos maiores continuam abrindo e sendo salvos; o orçamento se aplica somente ao cache.
- O pré-carregamento de notas fica limitado a duas solicitações simultâneas.
- O CatVideo e o diálogo de inserção em notas acompanham o download a cada segundo: etapa atual, bytes recebidos, percentual quando o tamanho é conhecido, velocidade e tempo restante estimado.
- A interface distingue preparação, transferência, processamento de áudio/vídeo e salvamento, e informa falhas ou períodos sem novos dados.
- Downloads acompanhados executam em segundo plano no servidor, com uma tarefa por usuário e até duas simultâneas no servidor. Os registros de acompanhamento são temporários e não sobrevivem ao reinício do servidor.
- O yt-dlp informa somente os metadados necessários, com saída de diagnóstico limitada para evitar retenção excessiva de texto na memória.
- O pacote CatVideo passa para a versão 0.3.1. Atualize ou reinstale o plugin pela Central de Plugins para receber a nova interface de acompanhamento.

Não há novo limite de tamanho para notas ou vídeos. O limite existente de 4 GB por vídeo foi mantido. Não há migração de banco de dados nesta release.

A redução total de RAM depende da biblioteca, da interface e dos demais processos em uso; esta release não estabelece uma porcentagem de redução.

Validação: build do aplicativo, checagem de tipos do Core e dos plugins, testes de cache/salvamento/download, teste com yt-dlp e FFmpeg reais usando uma origem local e testes de navegador das duas interfaces de download.
