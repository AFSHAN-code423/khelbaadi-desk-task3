
// Front-desk day sheet API logic.
import { ApiError } from './http.js';
import { getVenue, openHoursOf, makeSlotId } from './venues.js';
import { isValidDate, weekdayOf } from './ist.js';

const IST_OFFSET = '+05:30';
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function bookingView(b) {
  return {
    id: b.id,
    ref: b.ref,
    slotId: b.slot_id,
    start: `${String(b.hour).padStart(2, '0')}:00`,
    name: b.customer_name,
    phoneLast4: b.phone.slice(-4),
    source: b.source,
    amountPaise: b.amount_paise,
    paidPaise: b.paid_paise,
    duePaise: b.amount_paise - b.paid_paise,
    checkin: b.checkin,
  };
}

function getBooking(db, id) {
  if (!/^\d+$/.test(String(id)) || !Number.isSafeInteger(Number(id))) {
    throw new ApiError(404, 'NO_SUCH_BOOKING', 'Booking not found.');
  }

  const booking = db.prepare('SELECT * FROM bookings WHERE id = ?').get(Number(id));

  if (!booking) {
    throw new ApiError(404, 'NO_SUCH_BOOKING', 'Booking not found.');
  }

  if (booking.status === 'cancelled') {
    throw new ApiError(409, 'CANCELLED', 'This booking has been cancelled.');
  }

  return booking;
}

function startInstant(date, hour) {
  return Date.parse(`${date}T${String(hour).padStart(2, '0')}:00:00${IST_OFFSET}`);
}

function dayEndInstant(date) {
  return Date.parse(`${date}T00:00:00${IST_OFFSET}`) + DAY_MS;
}

function emptyTotals() {
  return {
    bookings: 0,
    arrived: 0,
    noShow: 0,
    amountPaise: 0,
    paidPaise: 0,
    duePaise: 0,
  };
}

// D1-D3: Build the venue's day sheet.
export function daySheet(db, venueId, date) {
  const venue = getVenue(venueId);

  if (!venue) {
    throw new ApiError(404, 'NO_SUCH_VENUE', 'Venue not found.');
  }

  if (!isValidDate(date)) {
    throw new ApiError(400, 'INVALID_INPUT', 'Enter a valid date.');
  }

  const hours = openHoursOf(venue, date);
  const pitches = venue.pitches;
  const totals = emptyTotals();

  if (hours.length === 0) {
    return {
      venue: { id: venue.id, name: venue.name },
      date,
      weekday: weekdayOf(date),
      closed: true,
      pitches,
      rows: [],
      totals,
    };
  }

  const pitchIds = new Set(pitches.map((p) => p.id));

  const bookings = db.prepare(
    `SELECT * FROM bookings
     WHERE date = ? AND status = 'booked'
     ORDER BY hour, pitch_id, id`,
  ).all(date).filter((b) => pitchIds.has(b.pitch_id));

  const bookingBySlot = new Map();

  for (const b of bookings) {
    bookingBySlot.set(b.slot_id, b);

    totals.bookings += 1;
    if (b.checkin === 'arrived') totals.arrived += 1;
    if (b.checkin === 'no_show') totals.noShow += 1;
    totals.amountPaise += b.amount_paise;
    totals.paidPaise += b.paid_paise;
    totals.duePaise += b.amount_paise - b.paid_paise;
  }

  const rows = hours.map((hour) => ({
    start: `${String(hour).padStart(2, '0')}:00`,
    end: `${String(hour + 1).padStart(2, '0')}:00`,
    cells: pitches.map((pitch) => {
      const slotId = makeSlotId(pitch.id, date, hour);
      const booking = bookingBySlot.get(slotId);
      return booking ? bookingView(booking) : null;
    }),
  }));

  return {
    venue: { id: venue.id, name: venue.name },
    date,
    weekday: weekdayOf(date),
    closed: false,
    pitches,
    rows,
    totals,
  };
}

// D4: Check in, mark no-show, or undo a check-in.
export function setCheckin(db, id, body, now) {
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    ![null, 'arrived', 'no_show'].includes(body.status)
  ) {
    throw new ApiError(400, 'INVALID_INPUT', 'Choose arrived, no_show, or null.');
  }

  const booking = getBooking(db, id);

  if (now >= dayEndInstant(booking.date)) {
    throw new ApiError(422, 'DAY_CLOSED', 'This booking day has ended.');
  }

  if (body.status === 'arrived') {
    const earliest = startInstant(booking.date, booking.hour) - 30 * 60 * 1000;

    if (now < earliest) {
      throw new ApiError(422, 'TOO_EARLY', 'Check-in opens 30 minutes before the booking.');
    }
  }

  if (body.status === 'no_show') {
    const earliest = startInstant(booking.date, booking.hour) + 15 * 60 * 1000;

    if (now < earliest) {
      throw new ApiError(422, 'TOO_EARLY', 'No-show can be marked 15 minutes after the booking starts.');
    }
  }

  db.prepare(
    'UPDATE bookings SET checkin = ?, checkin_at = ? WHERE id = ?',
  ).run(body.status, body.status === null ? null : now, booking.id);

  const updated = db.prepare('SELECT * FROM bookings WHERE id = ?').get(booking.id);
  return bookingView(updated);
}

// D5: Record a cash or UPI payment.
export function addPayment(db, id, body, now) {
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    !Number.isSafeInteger(body.amountPaise) ||
    body.amountPaise <= 0 ||
    !['cash', 'upi'].includes(body.method)
  ) {
    throw new ApiError(400, 'INVALID_INPUT', 'Enter a positive payment amount and choose cash or UPI.');
  }

  const booking = getBooking(db, id);
  const due = booking.amount_paise - booking.paid_paise;

  if (body.amountPaise > due) {
    throw new ApiError(422, 'OVERPAY', 'Payment cannot be more than the amount due.');
  }

  db.exec('BEGIN');

  try {
    db.prepare(
      `INSERT INTO desk_payments (booking_id, amount_paise, method, created_at)
       VALUES (?, ?, ?, ?)`,
    ).run(booking.id, body.amountPaise, body.method, now);

    db.prepare(
      'UPDATE bookings SET paid_paise = paid_paise + ? WHERE id = ?',
    ).run(body.amountPaise, booking.id);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const updated = db.prepare('SELECT * FROM bookings WHERE id = ?').get(booking.id);
  return bookingView(updated);
}
