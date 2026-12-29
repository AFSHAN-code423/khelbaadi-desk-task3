
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { parseCsv, csvCell } from '../src/csv.js';

function validDate(year, month, day) {
  const d = new Date(Date.UTC(year, month - 1, day));

  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) return null;

  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function parseDate(value) {
  const s = String(value ?? '').trim().toLowerCase().replace(/,/g, '');
  let m;

  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) {
    return validDate(+m[1], +m[2], +m[3]);
  }

  if ((m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})$/))) {
    const year = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    return validDate(year, +m[2], +m[1]);
  }

  const months = {
    jan: 1, january: 1, feb: 2, february: 2,
    mar: 3, march: 3, apr: 4, april: 4,
    may: 5, jun: 6, june: 6, jul: 7, july: 7,
    aug: 8, august: 8, sep: 9, sept: 9,
    september: 9, oct: 10, october: 10,
    nov: 11, november: 11, dec: 12, december: 12
  };

  if ((m = s.match(/^(\d{1,2})[\s-]+([a-z]+)(?:[\s-]+(\d{2}|\d{4}))?$/))) {
    const month = months[m[2]];
    if (!month) return null;

    const year = m[3]
      ? (m[3].length === 2 ? 2000 + +m[3] : +m[3])
      : (month === 12 ? 2026 : month === 1 ? 2027 : null);

    return year ? validDate(year, month, +m[1]) : null;
  }

  if ((m = s.match(/^([a-z]+)\s+(\d{1,2})(?:\s+(\d{2}|\d{4}))?$/))) {
    const month = months[m[1]];
    if (!month) return null;

    const year = m[3]
      ? (m[3].length === 2 ? 2000 + +m[3] : +m[3])
      : (month === 12 ? 2026 : month === 1 ? 2027 : null);

    return year ? validDate(year, month, +m[2]) : null;
  }

  return null;
}

function normaliseVenue(value) {
  const key = String(value ?? '')
    .toLowerCase()
    .replace(/[\s._-]/g, '');

  if (key === 'vn' || key === 'vijaynagar') return 'VN';
  if (key === 'rau') return 'RAU';
  if (key === 'pl' || key === 'palasia') return 'PL';

  return null;
}
function normaliseCourt(venue, value) {
  const key = String(value ?? '')
    .toLowerCase()
    .replace(/[\s.\_-]/g, '');

  if (venue === 'VN') {
    if (['box1', 'b1', 'c1', 'cricket1', 'cricketbox1'].includes(key)) return 'VN-C1';
    if (['box2', 'b2', 'c2', 'cricket2', 'cricketbox2'].includes(key)) return 'VN-C2';
  }

  if (venue === 'RAU') {
    if (['cricket', 'box', 'c1', 'cricketbox', 'boxcricket'].includes(key)) return 'RAU-C1';
    if (['football', 'fb', 'futsal', '5s', '5aside', 'f1'].includes(key)) return 'RAU-F1';
  }

  if (venue === 'PL') {
    if (['', 'rooftop', 'terrace', 'football', 'f1', 'fb'].includes(key)) return 'PL-F1';
  }

  return null;
}
function normalisePhone(value) {
  let phone = String(value ?? '').replace(/[\s-]/g, '');

  if (phone.startsWith('+91')) {
    phone = phone.slice(3);
  } else if (phone.length === 12 && phone.startsWith('91')) {
    phone = phone.slice(2);
  } else if (phone.length === 11 && phone.startsWith('0')) {
    phone = phone.slice(1);
  }

  return /^[6-9]\d{9}$/.test(phone) ? phone : null;
}
const rows = parseCsv(
  readFileSync('data/register-sample.csv', 'utf8')
);

const clean = [];
const unreadable = [];
const cancelled = [];



for (const row of rows) {
  if (/\b(cancel\w*|cxl)\b|\bshifted to\b/i.test(row.notes || '')) {
    cancelled.push({
      ...row,
      reason: 'CANCELLED'
    });
    continue;
  }

  const date = parseDate(row.date);
  const venue = normaliseVenue(row.venue);
  const court = normaliseCourt(venue, row.court);
  const phone = normalisePhone(row.phone);

  const reasons = [];

  if (!date) reasons.push(`Invalid date: ${row.date}`);
  if (!venue) reasons.push(`Unknown venue: ${row.venue}`);
  if (venue && !court) reasons.push(`Unknown court: ${row.court}`);
  if (!phone) reasons.push('Invalid or missing phone number');

  if (reasons.length) {
    unreadable.push({
      ...row,
      reason: reasons.join('; ')
    });
  } else {
    clean.push({
      ...row,
      venue,
      date,
      court,
      phone
    });
  }
}

function writeCsv(path, records) {
  if (!records.length) {
    writeFileSync(path, '');
    return;
  }

  const headers = Object.keys(records[0]);

  const lines = [
    headers.map(csvCell).join(','),
    ...records.map(row =>
      headers.map(h => csvCell(row[h])).join(',')
    )
  ];

  writeFileSync(path, lines.join('\n') + '\n');
}

mkdirSync('output', { recursive: true });

writeCsv('output/clean-register-sample.csv', clean);
writeCsv('output/unreadable-register-sample.csv', unreadable);
writeCsv('output/cancelled-register-sample.csv', cancelled);
console.log('Total rows:', rows.length);
console.log('Clean rows:', clean.length);
console.log('Unreadable rows:', unreadable.length);
console.log('Cancelled rows:', cancelled.length);
console.log('Files created successfully!');
