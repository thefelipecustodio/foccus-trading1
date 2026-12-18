import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync('index.html', 'utf8');
assert.ok(html.includes('./app.js'), 'app.js ligado ao index');
const appJs = fs.readFileSync('app.js', 'utf8');
new vm.Script(appJs, { filename: 'app.js' });
new vm.Script(fs.readFileSync('service-worker.js', 'utf8'), { filename: 'service-worker.js' });

const manifest = JSON.parse(fs.readFileSync('manifest.webmanifest', 'utf8'));
assert.equal(manifest.display, 'standalone');
assert.ok(manifest.icons.length >= 2);

for (const marker of [
  'Plano do dia · disciplina e risco',
  'Seguiu o plano?',
  'Risco planejado (R$)',
  'Print do gráfico (opcional)',
  'Importar CSV / Excel',
  'fila de sincronização',
  'Próxima notícia relevante',
  'Salvar preferências',
  'economicCalendarNode',
  'captureDrafts',
  "['configuracoes', 'Configurações'",
]) assert.ok((html + appJs).includes(marker), `marcador ausente: ${marker}`);

const alerts = fs.readFileSync('supabase/functions/economic-alerts/index.ts', 'utf8');
for (const marker of ['daily_summary', 'min_importance', 'lead_minutes', 'quiet_start', 'push_vapid_keys']) {
  assert.ok(alerts.includes(marker), `alertas sem ${marker}`);
}
const migration = fs.readFileSync('supabase/migrations/20261217_alert_preferences.sql', 'utf8');
assert.ok(migration.includes('daily_summary'));
console.log('Smoke tests do Foccus Trading aprovados.');
