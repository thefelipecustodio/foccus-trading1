# FOCCUS TRADING

Painel operacional de trading com plano do dia, disciplina/risco, registro de operações, calendário econômico, alertas push, importação, sincronização e relatórios.

## Estrutura

- `index.html` — estrutura e estilos da interface.
- `app.js` — lógica da aplicação.
- `service-worker.js` — PWA, cache offline e notificações push.
- `manifest.webmanifest` — instalação como aplicativo.
- `supabase/functions/economic-alerts/` — alertas do calendário econômico.
- `supabase/migrations/` — tabelas, políticas RLS e preferências.
- `tests/smoke.test.mjs` — testes automáticos de fumaça.

## Testes

```bash
node tests/smoke.test.mjs
```

## Arquitetura atual

- Frontend no GitHub Pages.
- Login, banco, Storage, Edge Functions e cron no Supabase.
- Acesso público fechado; novos usuários somente por convite/criação no painel.
- Comercialização futura: frontend na Vercel com domínio próprio, mantendo Supabase.
