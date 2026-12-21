# CatHub v1.12.2

Atualização de correção do GitHub Sync para bibliotecas com notas grandes e imagens incorporadas.

- Corrige `NOTE_TOO_LARGE` quando a extração de imagens permitidas reduz uma nota local acima de 8 MiB. O limite remoto de 8 MiB é preservado e passa a incluir a operação inteira.
- Notas incompatíveis ficam pendentes enquanto as demais sincronizam, preservando a versão remota anterior, anexos, hierarquia e baseline.
- Extrai imagens com identidade por hash, reutiliza arquivos idênticos e evita decodificar imagens duplicadas durante a mesma operação.
- Disponibiliza diagnóstico local somente leitura, identificação de notas bloqueadas, progresso e reprocessamento por nota.
- Mostra sincronização parcial no indicador existente e preserva as pendências após reiniciar.
- Mantém vídeos e formatos não autorizados locais, além das validações de MIME, assinatura, tamanho e profundidade do JSON.

Não há migração permanente do conteúdo das notas nem mudança no fluxo de autorização da GitHub App. Notas acima do limite local de processamento de 24 MiB continuam disponíveis localmente e são sinalizadas como pendentes.

Validação: 265 testes do servidor e 68 do frontend passaram; um teste legado de sincronização por pasta permanece ignorado. Typecheck e build passaram. Cenários incluem primeira sincronização com 34 notas e 11 pastas, dois dispositivos, conflitos, exclusões, recuperação e preservação de anexos.

Veja a [análise técnica, medições e procedimento seguro de diagnóstico](GITHUB-SYNC-NOTE-STORAGE-AUDIT.md). Antes de testar uma biblioteca real, mantenha uma cópia completa do banco e das mídias; o backup textual existente não inclui todos os uploads/assets.
