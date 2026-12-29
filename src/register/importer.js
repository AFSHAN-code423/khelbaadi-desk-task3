// Imports the desk register into the bookings table. Rules: docs/register-import-rules.md.
import { clock } from '../clock.js';
import { parseCsv } from '../csv.js';
import { weekdayOf } from '../ist.js';
import { priceFor } from '../tariff.js';
import { getPitch, makeSlotId, openHoursOf } from '../venues.js';
import { isCancelled, normalisePhone, parseDate, parsePaid, parsePitch, parseRecurrence, parseTimeRange } from './parse.js';

export const GO_LIVE = '2026-12-15';
export const OUTCOMES = ['IMPORTED', 'DUPLICATE', 'CONFLICT_ONLINE', 'CONFLICT_REGISTER', 'PAST', 'CLOSED',
  'CANCELLED', 'BAD_DATE', 'BAD_TIME', 'UNKNOWN_PITCH', 'NEEDS_PHONE'];

/** Booking reference for a slot imported from a register row: RG-0412-20261219-18 (rule 4.5). */
export function refFor(rowNo, slotId) {
  const m = /^(.+)-(\d{4})-(\d{2})-(\d{2})-(\d{2})$/.exec(slotId);
  return `RG-${String(rowNo).padStart(4, '0')}-${m[2]}${m[3]}${m[4]}-${m[5]}`;
}

/** '2026-12-31' plus 1 day -> '2027-01-01'. */
export function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Imports the register CSV text and returns the report: one entry per line of
 * output/import-report.csv, sorted by row number (rule 6):
 *   { rowNo: 901, slotId: 'VN-C1-2026-12-19-18', outcome: 'IMPORTED', bookingRef: 'RG-0901-20261219-18', note: '' }
 * A row-level outcome (CANCELLED, BAD_DATE, ...) has slotId '' and bookingRef ''.
 *
 * Plan (sections 4 and 5 of the rules):
 *   1. parseCsv(csvText) gives one object per row, keyed by the column names.
 *   2. Start a transaction (all-or-nothing). Load every live booking already in the
 *      database (website bookings, and register bookings from an earlier run).
 *   3. Go through the rows in the order of rule 4.1 (not the file order!).
 *   4. Row checks (rule 4.2), then each slot of the row in date and hour order (rule 4.3).
 *   5. Insert IMPORTED slots with the tariff price and the money already paid (rule 4.4).
 *   6. Commit, then return the report sorted by row number.
 */

export function importRegister(db, csvText) {
  const rows = parseCsv(csvText).map((row) =>
    Object.fromEntries(
      Object.entries(row).map(([key, value]) => [
        key,
        String(value ?? '').trim(),
      ]),
    ),
  );

  if (rows.length === 0) return [];

  // Process rows by entry time, then row number.
  rows.sort((a, b) =>
    a.entered_at.localeCompare(b.entered_at) ||
    Number(a.row_no) - Number(b.row_no)
  );

  const report = [];

  const findOwnBooking = db.prepare(`
    SELECT ref FROM bookings
    WHERE slot_id = ? AND source = 'register'
      AND register_row = ? AND status = 'booked'
  `);

  const findLiveBooking = db.prepare(`
    SELECT ref, phone, source FROM bookings
    WHERE slot_id = ? AND status = 'booked'
  `);

  const insertBooking = db.prepare(`
    INSERT INTO bookings (
      ref, slot_id, pitch_id, date, hour, customer_name, phone,
      amount_paise, paid_paise, source, register_row, created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'register', ?, ?)
  `);

  db.exec('BEGIN');

  try {
    for (const row of rows) {
      const rowNo = Number(row.row_no);
      const notes = row.notes ?? '';

      const rowError = (outcome) => {
        report.push({
          rowNo,
          slotId: '',
          outcome,
          bookingRef: '',
          note: '',
        });
      };

      // Row-level checks must happen in this exact order.
      if (isCancelled(notes)) {
        rowError('CANCELLED');
        continue;
      }

      const date = parseDate(row.date);
      const recurrence = parseRecurrence(notes);

      if (!date || recurrence === 'BAD') {
        rowError('BAD_DATE');
        continue;
      }

      const hours = parseTimeRange(row.time);

      if (!hours) {
        rowError('BAD_TIME');
        continue;
      }

      const pitchId = parsePitch(row.venue, row.court);

      if (!pitchId || !getPitch(pitchId)) {
        rowError('UNKNOWN_PITCH');
        continue;
      }

      const phone = normalisePhone(row.phone);

      if (!phone) {
        rowError('NEEDS_PHONE');
        continue;
      }

      const pitch = getPitch(pitchId);
      const recurring = recurrence !== null;

      // Generate the booking dates.
      const dates = [];

      if (!recurring) {
        dates.push(date);
      } else {
        for (
          let current = date;
          current <= recurrence.until;
          current = addDays(current, 1)
        ) {
          if (recurrence.days.includes(weekdayOf(current))) {
            dates.push(current);
          }
        }
      }

      if (dates.length === 0) {
        rowError('BAD_DATE');
        continue;
      }

      const payment = parsePaid(row.paid);
      let advanceRemaining =
        !recurring && payment.kind === 'advance'
          ? payment.paise
          : 0;

      // Process dates first, then hours.
      for (const bookingDate of dates) {
        for (const hour of hours) {
          const slotId = makeSlotId(pitchId, bookingDate, hour);

          // 1. Past bookings.
          if (bookingDate < GO_LIVE) {
            report.push({
              rowNo,
              slotId,
              outcome: 'PAST',
              bookingRef: '',
              note: '',
            });
            continue;
          }

          // 2. Venue closed or slot outside opening hours.
          if (!openHoursOf(pitch.venue, bookingDate).includes(hour)) {
            report.push({
              rowNo,
              slotId,
              outcome: 'CLOSED',
              bookingRef: '',
              note: '',
            });
            continue;
          }

          // 3. Already imported by this same register row.
          const ownBooking = findOwnBooking.get(slotId, rowNo);

          if (ownBooking) {
            report.push({
              rowNo,
              slotId,
              outcome: 'IMPORTED',
              bookingRef: ownBooking.ref,
              note: '',
            });
            continue;
          }

          // 4–6. Check for another live booking.
          const existing = findLiveBooking.get(slotId);

          if (existing) {
            let outcome;

            if (existing.phone === phone) {
              outcome = 'DUPLICATE';
            } else if (existing.source === 'online') {
              outcome = 'CONFLICT_ONLINE';
            } else {
              outcome = 'CONFLICT_REGISTER';
            }

            report.push({
              rowNo,
              slotId,
              outcome,
              bookingRef: existing.ref,
              note: '',
            });
            continue;
          }

          // 7. Create a new booking.
          const amount = priceFor(pitchId, bookingDate, hour);

          let paid = 0;

          if (!recurring && payment.kind === 'full') {
            paid = amount;
          } else if (!recurring && payment.kind === 'advance') {
            paid = Math.min(advanceRemaining, amount);
            advanceRemaining -= paid;
          }

          const bookingRef = refFor(rowNo, slotId);

          insertBooking.run(
            bookingRef,
            slotId,
            pitchId,
            bookingDate,
            hour,
            row.customer || '(no name)',
            phone,
            amount,
            paid,
            rowNo,
            clock.now(),
          );

          report.push({
            rowNo,
            slotId,
            outcome: 'IMPORTED',
            bookingRef,
            note: '',
          });
        }
      }
    }

    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }

  // Final report is sorted by row number.
  report.sort((a, b) => a.rowNo - b.rowNo);

  return report;
}

