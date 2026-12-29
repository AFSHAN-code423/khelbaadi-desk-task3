
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  parseDate,
  parseTimeRange,
  parsePitch,
  isCancelled,
  parseRecurrence,
  parsePaid
} from '../src/register/parse.js';

test('3.1 a two-digit year means 20xx', () => {
  assert.equal(parseDate('01/01/27'), '2027-01-01');
});

test('3.1 an impossible calendar date is rejected', () => {
  assert.equal(parseDate('31/02/2027'), null);
});

test('3.2 12-1 pm means noon to 1 pm', () => {
  assert.deepEqual(parseTimeRange('12-1 pm'), [12]);
});

test('3.3 court names with different formats map to the same pitch', () => {
  assert.equal(parsePitch('Vijay Nagar', 'box-1'), 'VN-C1');
});

test('3.5 shifted to means cancelled, but shifted from does not', () => {
  assert.equal(isCancelled('shifted to 24 Dec'), true);
  assert.equal(isCancelled('shifted from 19th'), false);
});

test('3.6 a repeat crossing into January uses the next year', () => {
  assert.deepEqual(
    parseRecurrence('every Tue & Thu till 28 Jan'),
    {
      days: ['Tue', 'Thu'],
      until: '2027-01-28'
    }
  );
});

test('3.7 an advance payment is converted into paise', () => {
  assert.deepEqual(parsePaid('₹300 adv'), {
    kind: 'advance',
    paise: 30000
  });
});
