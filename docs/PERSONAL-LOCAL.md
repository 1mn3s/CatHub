# Etapa A — modo pessoal local

## Acesso local simplificado — atualização de 25/11/2026

O padrão agora é `PERSONAL_PASSWORD`: somente um campo de senha, sem usuário,
cadastro ou confirmação. A senha inicial é `catstudy`; defina
`CATSTUDY_LOCAL_PASSWORD` no `.env` para alterá-la. A biblioteca e as credenciais
anteriores permanecem preservadas. O desbloqueio usa cookie HttpOnly por até 14 dias;
“Bloquear biblioteca” encerra a sessão. As APIs de dados exigem o desbloqueio.

`npm run start:local` usa esse modo, restringindo o acesso ao computador local.
Para abrir diretamente sem senha, configure `CATSTUDY_MODE=PERSONAL_LOCAL`.
`npm start` e `npm run dev` seguem o `.env`, com `PERSONAL_PASSWORD` como padrão
quando não há modo configurado. `AUTHENTICATED` mantém o fluxo antigo por opção.
As seções abaixo registram o comportamento original da Etapa A em `PERSONAL_LOCAL`.

Implementado em 17/11/2026 sobre `2.0.0-alpha.6`. Relatório do marco A.

Este é o relatório do marco A. Posteriormente, a
[Etapa B — gerenciador de modelos](MODELOS-OLLAMA.md) foi implementada e testada.
As etapas C e D permanecem pendentes.

## Inspeção e decisões

Foram inspecionados Git, alterações não commitadas, documentos de IA e estabilidade,
configuração, inicialização HTTP, autenticação, módulos de IA, migrações 001–007,
App.tsx e integração frontend de IA. O trabalho anterior permanece local e preservado.

Problemas para uso pessoal: todas as APIs de dados exigiam sessão; o status enviava
o usuário para login; a validação de Origin existia apenas em mutações de API e não
havia defesa global contra Host adulterado, DNS rebinding ou acesso por socket LAN.

O novo modo reaproveita o proprietário e os serviços existentes. Não exige migração
008: nenhuma tabela ou migração 001–007 foi alterada por esta etapa. Usuários e sessões
continuam no esquema para preservar referências e o modo autenticado.

## Executar

Após fechar gravações em outras instâncias da aplicação:

```powershell
npm run backup:local
npm run build
npm run start:local
```

Abra `http://127.0.0.1:8787` (ou a porta definida em PORT). O launcher força
PERSONAL_LOCAL, bind 127.0.0.1 e origem HTTP correspondente; usa o DATA_DIR existente.
Não abre navegador, não instala nada e não altera `.env`. `npm start` e `npm run dev`
continuam seguindo a configuração existente, por padrão AUTHENTICATED.

Alternativamente, configure `CATSTUDY_MODE=PERSONAL_LOCAL`, `HOST=127.0.0.1` e
PUBLIC_ORIGIN local no `.env`. Em desenvolvimento, `http://localhost:5173` pode ser
a origem aprovada do Vite. Não use proxy de rede ou Docker com bind curinga neste modo.

Com um proprietário existente, seu ID, credenciais, notas e demais dados permanecem
iguais. Sem proprietário, cria-se um perfil interno e o conteúdo inicial, sem senha
utilizável e sem sessão. Esse perfil novo não pode efetuar login no modo autenticado;
uma futura transição para acesso remoto exige um fluxo explícito de credencial.
Com múltiplos proprietários, a inicialização recusa escolher automaticamente: defina
`CATSTUDY_LOCAL_OWNER_ID` com um ID já existente. Não ocorre fusão ou transferência.

## Segurança e comportamento

- Bind permitido: somente 127.0.0.1 ou ::1 literais. HOST curinga/LAN/DNS aborta.
- Middleware global protege API, status, uploads e frontend estático.
- O endereço vem do socket real do adaptador Hono; sem socket válido, recusa.
- Host deve corresponder a origem loopback e porta aprovada; nomes externos e
  variações de DNS rebinding são recusados. X-Forwarded-* e Forwarded são recusados.
- Origin externo ou `Sec-Fetch-Site: cross-site` é recusado inclusive em GET.
  Mutações exigem Origin aprovado, inclusive chamadas por terminal.
- Não há cookie novo, verificação de senha ou consulta de sessão em PERSONAL_LOCAL.
  Setup/login/logout ficam indisponíveis e o botão Sair é omitido.
- A seleção de proprietário é interna: IDs de usuário enviados pelo cliente não
  alteram autorização. Os serviços continuam filtrando os dados por proprietário.
- Biblioteca permanece home, com AppSidebar compartilhado de 274 px, mesma ordem,
  temas, editor e guardas de salvamento. IA sem preferência continua OFF;
  preferências existentes não são apagadas nem ativadas por este modo.

O limite de confiança é a máquina do usuário. Outros processos locais capazes de
fazer HTTP e forjar Origin não são isolados por esta proteção. Não é um mecanismo
para compartilhar o serviço na LAN, nem protege contra malware local.

## Backup verificado

`scripts/backup-local.mjs` usa a API online de backup do SQLite, cobrindo o WAL.
Copia uploads, compara hashes antes/depois e no destino, recusa links simbólicos,
executa integrity_check e foreign_key_check e grava manifesto SHA-256.
Falha não produz mensagem de sucesso. O diretório fica fora de data e ignorado no Git.

Backup pessoal criado antes das alterações:
`data-backup-2026-11-17T17-24-23-220Z`, com SQLite e um upload verificados.
Nenhuma migração nem substituição foi executada no banco pessoal nesta etapa.

SQLite e arquivos não compartilham transação: feche gravações enquanto faz backup.
A comparação detecta alterações nos uploads durante a cópia, mas não promete um
snapshot atômico entre filesystem e banco enquanto outro processo está escrevendo.

## Validação e limites

- Typecheck, npm test, test:web, build e test:browser executados.
- Resultado: 45 testes de servidor e quatro de frontend aprovados (49 no total),
  além das duas suítes de navegador, sem falhas pendentes.
- Perfil em banco novo e V6/V7 existente: preservação, idempotência, múltiplos donos,
  credenciais e conteúdo; nenhuma mudança nas migrações antigas.
- HTTP real via adaptador Hono, acesso sem sessão, mutações e backup sem cookie,
  isolamento de notas, OFF, recusa de autenticação, Host/Origin/forwarding/rebinding.
- Bind inválido recusado em subprocesso antes de abrir banco; socket LAN simulado
  recusado para API e frontend. Não foi usado um segundo dispositivo físico na LAN.
- Backup de fixture V6 com WAL ativo e upload: hashes, leitura e integridade conferidos.
- Chrome Windows: 1440×1000 e 390×844, banco V6 temporário com proprietário e nota,
  Biblioteca direta, recarga sem cookie, largura do aside e ausência de overflow.
  Capturas em artifacts/personal-local-1440.png e personal-local-390.png.
- Regressão autenticada existente: biblioteca, editor, currículo, exercícios,
  avaliações, importação, backups, temas, salvamento e IA com runtime simulado.

Durante a implementação, o teste de backup falhou por depender do diretório atual
do npm workspace; foi corrigido para usar a raiz absoluta do projeto. As demais
falhas iniciais eram expectativas do teste sobre o envelope de settings e uso de
Host em fetch; a verificação de Host real usa node:http.

Não foram validados Linux, Docker, Safari ou modelo Ollama real. Nenhum modelo foi
baixado e nenhuma inferência real foi iniciada. Não há garantia de funcionamento
offline completo de todos os recursos externos; isto é a fundação de acesso local.

## Arquivos desta etapa e sequência

- Configuração/composição: server/src/config.ts, app.ts e http/middleware.ts.
- Novos: http/local-security.ts e modules/auth/local-profile.ts.
- Autenticação/UI: modules/auth/routes.ts e web/src/App.tsx.
- Ferramentas: scripts/backup-local.mjs, start-personal-local.mjs,
  verify-personal-local.mjs; regressão verify-curriculum.mjs; package.json.
- Testes: server/src/personal-local.test.ts.
- Documentação: este arquivo, README.md, .env.example e tudo.txt.

Próxima etapa: B, gerenciador Ollama com catálogo confiável, confirmação de origem
e espaço, pull com progresso/cancelamento, modelos em execução e exclusão confirmada.
Depois, C (assistant-ui e conversas persistentes) e D (fontes explícitas e FTS5).
Esses recursos não foram implementados nem declarados concluídos nesta entrega.
