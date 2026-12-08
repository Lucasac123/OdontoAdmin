import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeUserGender,
  getDentistTitlePrefix,
  formatDentistGreetingName,
} from './userGender';

test('normalizeUserGender handles valid, trimmed/cased, and invalid values', () => {
  assert.equal(normalizeUserGender('masculino'), 'masculino');
  assert.equal(normalizeUserGender('  FEMININO  '), 'feminino');
  assert.equal(normalizeUserGender('Outros'), 'outros');
  assert.equal(normalizeUserGender('prefiro_nao_dizer'), 'prefiro_nao_dizer');
  assert.equal(normalizeUserGender(''), '');
  assert.equal(normalizeUserGender('unknown'), '');
  assert.equal(normalizeUserGender(null), '');
  assert.equal(normalizeUserGender(undefined), '');
  assert.equal(normalizeUserGender(123), '');
});

test('getDentistTitlePrefix returns Dr., Dra., or Dr(a). appropriately', () => {
  assert.equal(getDentistTitlePrefix('masculino'), 'Dr.');
  assert.equal(getDentistTitlePrefix('feminino'), 'Dra.');
  assert.equal(getDentistTitlePrefix('outros'), 'Dr(a).');
  assert.equal(getDentistTitlePrefix('prefiro_nao_dizer'), 'Dr(a).');
  assert.equal(getDentistTitlePrefix(''), 'Dr(a).');
  assert.equal(getDentistTitlePrefix(undefined), 'Dr(a).');
});

test('formatDentistGreetingName formats names across all gender options and fallbacks', () => {
  assert.equal(formatDentistGreetingName('Carlos Silva', 'masculino'), 'Dr. Carlos');
  assert.equal(formatDentistGreetingName('Ana Souza', 'feminino'), 'Dra. Ana');
  assert.equal(formatDentistGreetingName('Alex Lima', 'outros'), 'Dr(a). Alex');
  assert.equal(formatDentistGreetingName('Alex Lima', 'prefiro_nao_dizer'), 'Dr(a). Alex');
  assert.equal(formatDentistGreetingName('Alex Lima'), 'Dr(a). Alex');

  // Empty and default fallback names
  assert.equal(formatDentistGreetingName('', 'masculino'), 'Doutor');
  assert.equal(formatDentistGreetingName('Cirurgião(ã)-Dentista', 'feminino'), 'Doutora');
  assert.equal(formatDentistGreetingName('', 'outros'), 'Doutor(a)');
  assert.equal(formatDentistGreetingName('Cirurgião(ã)-Dentista', 'prefiro_nao_dizer'), 'Doutor(a)');
  assert.equal(formatDentistGreetingName(''), 'Doutor(a)');

  // Existing title prefix in name
  assert.equal(formatDentistGreetingName('Dr. João Mendes'), 'Dr. João');
  assert.equal(formatDentistGreetingName('Dra. Maria Clara'), 'Dra. Maria');
  assert.equal(formatDentistGreetingName('Dr(a). Sam', 'feminino'), 'Dra. Sam');
  assert.equal(formatDentistGreetingName('Dr. Sam', 'outros'), 'Dr(a). Sam');
});
