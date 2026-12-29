// Reading the messy cells of the desk register. Rules: docs/register-import-rules.md, section 3.
// Every function returns null (or false) when the text cannot be read. None of them throw.
// The examples in test/parse.test.js show exactly what each function must return.
export { normalisePhone } from '../phone.js';

/**
 * Rule 3.1. Returns 'YYYY-MM-DD' or null.
 * '19/12/2026', '19/12/26', '19-12-2026', '2026-12-19', '19 Dec', 'Dec 19', '19-Dec-26' -> '2026-12-19'
 * The day always comes first in number dates. No year: December is 2026, January is 2027.
 */

export function parseDate(text) {
  const s = String(text ?? '').trim().toLowerCase().replace(/,/g, '');
  let m;

  function validDate(year, month, day) {
    const d = new Date(Date.UTC(year, month - 1, day));

    if (
      d.getUTCFullYear() !== year ||
      d.getUTCMonth() !== month - 1 ||
      d.getUTCDate() !== day
    ) return null;

    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) {
    return validDate(+m[1], +m[2], +m[3]);
  }

  if ((m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})$/))) {
    const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return validDate(year, Number(m[2]), Number(m[1]));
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
      ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]))
      : (month === 12 ? 2026 : month === 1 ? 2027 : null);

    return year ? validDate(year, month, Number(m[1])) : null;
  }

  if ((m = s.match(/^([a-z]+)\s+(\d{1,2})(?:\s+(\d{2}|\d{4}))?$/))) {
    const month = months[m[1]];
    if (!month) return null;

    const year = m[3]
      ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]))
      : (month === 12 ? 2026 : month === 1 ? 2027 : null);

    return year ? validDate(year, month, Number(m[2])) : null;
  }

  return null;
}


/**
 * Rule 3.2. Returns the start hours of the one-hour slots, or null.
 * '6-7 pm' -> [18], '7 to 9 PM' -> [19, 20], '11pm-12am' -> [23], '18:00-20:00' -> [18, 19],
 * '7-8' -> [7] (no am/pm means the 24-hour clock), '6 pm' -> [18] (one hour).
 */

export function parseTimeRange(text) {
  let s = String(text ?? '').trim().toLowerCase();

  if (!s) return null;

  s = s.replace(/\bnoon\b/g, 'pm')
       .replace(/[–—]/g, '-')
       .replace(/\s+to\s+/g, '-')
       .replace(/\s+/g, '');

  const match = s.match(
    /^(\d{1,2})(?::(\d{2}))?(am|pm)?(?:-(\d{1,2})(?::(\d{2}))?(am|pm)?)?$/
  );

  if (!match) return null;

  let [, h1, min1, ap1, h2, min2, ap2] = match;

  if ((min1 && min1 !== '00') || (min2 && min2 !== '00')) return null;

  let start = Number(h1);
  let end = h2 ? Number(h2) : null;

  if (!ap1 && !ap2) {
    if (start > 23 || (end !== null && end > 24)) return null;
  } else {
    if (start < 1 || start > 12 || (end !== null && (end < 1 || end > 12))) return null;

    if (ap1 && ap2) {
      start = start % 12 + (ap1 === 'pm' ? 12 : 0);
      if (end !== null) {
        end = end === 12 && ap2 === 'am' ? 24 : end % 12 + (ap2 === 'pm' ? 12 : 0);
      }
    } else if (ap2) {
      const period = ap2;
      if (end === null) return null;

      end = end === 12 && period === 'am' ? 24 : end % 12 + (period === 'pm' ? 12 : 0);
      start = start % 12 + (period === 'pm' ? 12 : 0);

      if (start >= end) start -= 12;
    } else {
      start = start % 12 + (ap1 === 'pm' ? 12 : 0);
      if (end !== null) end = end % 12 + (ap1 === 'pm' ? 12 : 0);
    }
  }

  if (end === null) end = start + 1;

  if (start < 0 || start >= end || end > 24 || end - start > 3) return null;

  const slots = [];
  for (let hour = start; hour < end; hour++) {
    slots.push(hour);
  }

  return slots.length ? slots : null;
}
/** Rule 3.3. ('Vijay Nagar', 'box-1') -> 'VN-C1'. Null for an unknown venue or court. */
export function parsePitch(venueText, courtText) {
  const clean = (value) =>
    String(value ?? '')
      .toLowerCase()
      .replace(/[\s._-]/g, '');

  const venue = clean(venueText);
  const court = clean(courtText);

  if (venue === 'vn' || venue === 'vijaynagar') {
    if (['box1', 'b1', 'c1', 'cricket1', 'cricketbox1'].includes(court)) {
      return 'VN-C1';
    }

    if (['box2', 'b2', 'c2', 'cricket2', 'cricketbox2'].includes(court)) {
      return 'VN-C2';
    }

    return null;
  }

  if (venue === 'rau') {
    if (['cricket', 'box', 'c1', 'cricketbox', 'boxcricket'].includes(court)) {
      return 'RAU-C1';
    }

    if (['football', 'fb', 'futsal', '5s', '5aside', 'f1'].includes(court)) {
      return 'RAU-F1';
    }

    return null;
  }

  if (venue === 'pl' || venue === 'palasia') {
    if (['', 'rooftop', 'terrace', 'football', 'f1', 'fb'].includes(court)) {
      return 'PL-F1';
    }

    return null;
  }

  return null;
}

/** Rule 3.5. True for 'cancelled', 'CXL', 'shifted to 24 Dec'. False for 'shifted from 19th'. */
export function isCancelled(notes) {
  const text = String(notes ?? '').toLowerCase();

  return /\b(cancel\w*|cxl)\b|\bshifted to\b/i.test(text);
}

/**
 * Rule 3.6. 'every Tue & Thu till 28 Jan' -> { days: ['Tue', 'Thu'], until: '2027-01-28' }.
 * null when the note has no every/weekly phrase; the text 'BAD' when it has one that cannot be read.
 */
export function parseRecurrence(notes) {
  const text = String(notes ?? '').trim();

  if (!/\b(every|weekly)\b/i.test(text)) {
    return null;
  }

  const match = text.match(
    /\b(?:every|weekly)\s+(.+?)\s+till\s+(.+)$/i
  );

  if (!match) return 'BAD';

  const dayText = match[1];
  const dateText = match[2].trim();

  const dayMap = {
    mon: 'Mon',
    tue: 'Tue',
    wed: 'Wed',
    thu: 'Thu',
    fri: 'Fri',
    sat: 'Sat',
    sun: 'Sun'
  };

  const days = dayText
    .split(/\s*(?:&|,|\band\b|\/)\s*/i)
    .map(day => {
      const key = day.trim().toLowerCase().slice(0, 3);
      return dayMap[key] || null;
    });

  if (!days.length || days.some(day => !day)) {
    return 'BAD';
  }

  const until = parseDate(dateText);

  if (!until) return 'BAD';

  return {
    days: [...new Set(days)],
    until
  };
}

/**
 * Rule 3.7. Returns { kind: 'full' | 'advance' | 'none', paise }.
 * 'Y', 'paid', 'PAID (UPI)' -> full; 'adv 500', '₹300 adv' -> advance (50000 / 30000 paise); anything else -> none.
 */
export function parsePaid(text) {
  const value = String(text ?? '').trim().toLowerCase();

  if (!value || /\b(pending|not paid|unpaid)\b/.test(value)) {
    return {
      kind: 'none',
      paise: 0
    };
  }

  if (/\b(y|paid)\b/.test(value)) {
    return {
      kind: 'full',
      paise: 0
    };
  }

  const match = value.match(
    /(?:adv(?:ance)?\s*₹?\s*([\d,]+)|₹\s*([\d,]+)\s*adv(?:ance)?)/i
  );

  if (match) {
    const amount = Number((match[1] || match[2]).replace(/,/g, ''));

    if (Number.isFinite(amount) && amount > 0) {
      return {
        kind: 'advance',
        paise: amount * 100
      };
    }
  }

  return {
    kind: 'none',
    paise: 0
  };
}
