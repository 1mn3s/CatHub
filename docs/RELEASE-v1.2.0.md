# CatHub v1.2.0

O chat agora permite escolher Google Gemini como provedor, além dos servidores locais existentes.

- Streaming de respostas, histórico de conversas, fontes, arquivos de texto e imagens.
- Consulta dos modelos disponíveis na API do Google, sem fixar um modelo sujeito a descontinuação.
- Chave `GEMINI_API_KEY` somente no ambiente do backend, fora do frontend, banco e exportações.
- Autorização explícita na configuração para enviar mensagens e contexto ao Google.
- Tratamento de cota, erros, interrupções e cancelamento sem salvar respostas parciais.
- Migração 22 preserva configurações e dados anteriores.

## Ativar

Crie uma chave no [Google AI Studio](https://aistudio.google.com/apikey), configure `GEMINI_API_KEY` no `.env` do servidor e reinicie o CatHub. No Chat → Configurações, escolha Google Gemini, autorize o envio, consulte os modelos, selecione um e salve a conexão. A credencial OAuth do Drive é independente dessa chave.

As mensagens e os anexos incluídos no contexto são processados nos servidores do Google. Cotas e cobrança dependem do projeto Google usado.

## Validação

TypeScript, build de frontend/backend, suíte automatizada do projeto e teste de navegador do ChatWorkspace. Os testes do Gemini simulam a API; uma chamada real depende de uma chave configurada pelo usuário.
