# CatHub 1.0.0

Primeira versão consolidada do sistema, publicada na branch `main` com a tag `v1.0.0`.

Inclui biblioteca e editor avançado, revisões e lixeira, plano de estudos, avaliações, exercícios, flashcards, painel de aprendizagem, grafo, chat com IA local, PDF/OCR, sincronização de notas e verificação de atualizações.

Nesta consolidação:

- Versão sincronizada em npm, servidor, Tauri, Cargo e Android, incluindo lockfiles.
- Workflow corrigido: segredo Android acessado por variável de ambiente; testes antes do empacotamento; publicação somente por tag ou execução manual; pré-releases identificadas corretamente.
- Toolchain Android alinhada em AGP 8.9.1, Gradle 8.11.1, JDK 17 e API 35.
- Teste do chat distingue anexos de texto de imagens.
- Suíte de navegador inclui chat, acesso com senha e organização em lote.
- README atualizado e análise técnica registrada em `docs/AUDITORIA-V1.md`.

A versão de desenvolvimento anterior era `2.0.0-alpha.6`; a identificação pública foi reiniciada em `1.0.0`. Quem executa essa versão alpha deve instalar a V1 manualmente: a comparação SemVer considera `2.0.0-alpha.6` maior que `1.0.0`. As migrações existentes foram preservadas.

O Android funciona como cliente de um servidor. Sync não cobre todos os módulos e seu modo E2E não protege os dados do próprio servidor. A exportação JSON não substitui backup integral. OCR e modelos reais dependem dos recursos instalados na máquina.

Resultados locais: 89 testes de servidor, 14 de frontend e 1 de sincronização de versões aprovados; 11 scripts de navegador aprovados; build web/API e verificação Rust aprovados; auditoria npm de produção sem vulnerabilidades reportadas. Testes de IA usam provedores simulados. Binários de distribuição dependem dos builds da release no GitHub Actions; estes resultados locais não comprovam execução em Linux ou Android físico.
