import { test } from 'node:test';
import assert from 'node:assert/strict';
import { APP_SPACING_DEFAULT, APP_SPACINGS, parseAppSpacing, spacingRem } from './appSpacing.ts';

test('Compact is where the app starts, and an unknown kept value falls back to it', () => {
  assert.equal(APP_SPACING_DEFAULT, 'compact');
  assert.equal(parseAppSpacing(null), 'compact');
  assert.equal(parseAppSpacing('huge'), 'compact');
  assert.equal(parseAppSpacing('roomy'), 'roomy');
  assert.equal(parseAppSpacing('normal'), 'normal');
});

test('Normal is Tailwind’s own step; Roomy and Compact are a fifth either side', () => {
  assert.equal(spacingRem('normal'), 0.25);
  assert.ok(Math.abs(spacingRem('roomy') / 0.25 - 1.2) < 1e-9);
  assert.ok(Math.abs(spacingRem('compact') / 0.25 - 0.8) < 1e-9);
  assert.deepEqual(APP_SPACINGS.map((s) => s.id), ['roomy', 'normal', 'compact']);
});
