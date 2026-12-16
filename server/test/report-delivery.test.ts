import test from 'node:test';
import assert from 'node:assert/strict';
import { reportDelivery } from '../report-delivery.ts';

test('recomenda o destino considerando a sessão, a fonte e o canal', () => {
  assert.equal(reportDelivery({ onApps: true, catalog: true, teams: true }).target, 'apps');
  assert.equal(reportDelivery({ onApps: true, catalog: false, teams: true }).target, 'external');
  assert.equal(reportDelivery({ onApps: false, catalog: true, teams: true }).target, 'external');
  assert.equal(reportDelivery({ onApps: false, catalog: true, teams: false }).target, 'local');
  assert.equal(reportDelivery({ onApps: true, catalog: false, teams: false }).target, 'local');
});
