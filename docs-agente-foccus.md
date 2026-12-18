# Agente Foccus — desenho

## Objetivo
Coach de disciplina e revisão, sem recomendar compra/venda.

## MVP sem custo
- Revisão local no navegador usando dados já registrados.
- Períodos: hoje e últimos 7 dias.
- Saída: resultado, adesão ao plano, melhor setup, pior erro, melhor horário, R médio e meta prática.
- Nenhum dado sai do aparelho nesta etapa.

## Evolução com IA
- Edge Function no Supabase lê apenas dados do usuário autenticado.
- Chave do provedor fica em secret do Supabase, nunca no GitHub Pages.
- Provedor inicial sugerido: plano gratuito com limites; trocar sem mudar a interface.
- Limites por usuário/dia, cache da revisão e fallback local se a IA estiver indisponível.
- Para comercializar: consentimento, privacidade, limite por plano e custo monitorado.
