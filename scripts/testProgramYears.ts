import assert from 'node:assert/strict';
import {
  allWorks,
  matchesProgram,
  normalizeYears,
  workKey,
} from '../src/lib/programYears';

const current = '11002 GR – Casco Antiguo';
assert.equal(workKey(current), workKey('11002gr'));
assert.equal(workKey('GR-11002'), workKey(current));
assert.notEqual(workKey(current), workKey('11002 EE'));
assert.notEqual(workKey('11002 Grupo'), workKey(current));
assert.notEqual(workKey('211002 GR'), workKey(current));
const data = normalizeYears({
  years: ['2026', '2027', '2026', '0'],
  assigned: {
    '11002GR': '2026',
    '11096EE': '2027',
    '11129GR': '2027',
    unknown: '1995',
  },
  closed: ['2026'],
  preferred: '2026',
  finished: ['11096EE'],
});
assert.deepEqual(data.years, ['2027', '2026']);
assert.equal(data.preferred, '');
assert.equal(data.assigned.unknown, undefined);
const rows = [current, '11096EE', '11129 GR', 'Pendiente'].map((obra) => ({
  obra,
  fecha: '2027-01-15',
}));
const select = (year = '', status = '', work = '') =>
  rows
    .filter((r) => matchesProgram(data, { year, status, work }, r.obra))
    .map((r) => r.obra);
assert.deepEqual(select('2026'), [current]);
assert.deepEqual(select('2027'), ['11096EE', '11129 GR']);
assert.deepEqual(select('2027', 'open'), ['11129 GR']);
assert.deepEqual(select('2026', 'open'), []);
assert.deepEqual(select('', 'finished'), ['11096EE']);
assert.deepEqual(select('', 'closed'), [current]);
assert.deepEqual(select('?'), ['Pendiente']);
assert.deepEqual(select('2027', '', '11002GR'), []);
assert.equal(select().length, rows.length);
assert.ok(matchesProgram(normalizeYears(), allWorks, ''));
assert.ok(
  matchesProgram(
    normalizeYears({ ...data, closed: [] }),
    { ...allWorks, status: 'open' },
    current,
  ),
);
console.log(
  'PASS Anualidades PROFEA: códigos, histórico, año natural, filtros, cierre y reapertura.',
);
