
import { formatHour, formatRupees } from './format.js';

const $ = (id) => document.getElementById(id);

const els = {
  pick: $('pick'),
  venue: $('venue'),
  date: $('date'),
  print: $('print'),
  title: $('title'),
  status: $('status'),
  totals: $('totals'),
  thead: document.querySelector('#sheet thead'),
  tbody: document.querySelector('#sheet tbody'),
  payDialog: $('pay-dialog'),
  payForm: $('pay-form'),
  paySummary: $('pay-summary'),
  payAmount: $('pay-amount'),
  payError: $('pay-error'),
  payCancel: $('pay-cancel'),
};

let paying = null;

async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const text = await res.text();
  const data = text ? JSON.parse(text) : null;

  if (!res.ok) {
    throw new Error(data?.error?.message || `Request failed (${res.status})`);
  }

  return data;
}

const el = (tag, attrs = {}, ...children) => {
  const node = document.createElement(tag);

  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'class') {
      node.className = value;
    } else if (key.startsWith('on')) {
      node.addEventListener(key.slice(2), value);
    } else {
      node.setAttribute(key, value);
    }
  }

  for (const child of children) {
    if (child !== null && child !== undefined) {
      node.append(child);
    }
  }

  return node;
};

// Display all six daily totals.
function renderTotals(t) {
  const items = [
    ['Bookings', t.bookings],
    ['Arrived', t.arrived],
    ['No-show', t.noShow],
    ['Value', formatRupees(t.amountPaise)],
    ['Paid', formatRupees(t.paidPaise)],
    ['Still due', formatRupees(t.duePaise)],
  ];

  els.totals.replaceChildren(
    ...items.map(([label, value]) =>
      el(
        'div',
        { class: 'total' },
        el('span', {}, label),
        el('strong', {}, String(value)),
      ),
    ),
  );
}

// Display one booking with its details and buttons.
function bookingCell(b) {
  const booking = el(
    'div',
    { class: 'booking' },
    el('strong', {}, b.name),
    el('p', {}, `Phone ending ${b.phoneLast4}`),
    el('span', { class: 'badge' }, b.source),
    el('p', {}, `Amount: ${formatRupees(b.amountPaise)}`),
    el('p', {}, `Paid: ${formatRupees(b.paidPaise)}`),
    el('p', {}, `Due: ${formatRupees(b.duePaise)}`),
    el('p', { class: 'checkin-state' },
      `Status: ${b.checkin || 'Not checked in'}`,
    ),
  );

  const actions = el('div', { class: 'actions' });

  if (b.checkin === null) {
    actions.append(
      el('button', {
        type: 'button',
        onclick: () => checkin(b, 'arrived'),
      }, 'Arrived'),

      el('button', {
        type: 'button',
        onclick: () => checkin(b, 'no_show'),
      }, 'No-show'),
    );
  } else {
    actions.append(
      el('button', {
        type: 'button',
        onclick: () => checkin(b, null),
      }, 'Undo'),
    );
  }

  if (b.duePaise > 0) {
    actions.append(
      el('button', {
        type: 'button',
        onclick: () => openPayment(b),
      }, 'Take payment'),
    );
  }

  booking.append(actions);
  return booking;
}

// Draw the complete day sheet.
function renderSheet(day) {
  els.title.textContent =
    `${day.venue.name} - ${day.weekday} ${day.date}`;

  els.status.textContent = day.closed
    ? 'This venue is closed on this date.'
    : '';

  renderTotals(day.totals);

  const header = el(
    'tr',
    {},
    el('th', {}, 'Time'),
    ...day.pitches.map((pitch) =>
      el('th', {}, pitch.name || pitch.id),
    ),
  );

  els.thead.replaceChildren(header);
  els.tbody.replaceChildren();

  if (day.closed) {
    els.tbody.append(
      el(
        'tr',
        {},
        el(
          'td',
          { colspan: String(day.pitches.length + 1) },
          'No bookings: venue closed.',
        ),
      ),
    );
    return;
  }

  for (const row of day.rows) {
    const tr = el(
      'tr',
      {},
      el('th', {}, `${formatHour(row.start)} - ${formatHour(row.end)}`),
    );

    for (const booking of row.cells) {
      const cell = booking
        ? bookingCell(booking)
        : el('span', { class: 'free' }, 'Free');

      tr.append(el('td', {}, cell));
    }

    els.tbody.append(tr);
  }
}

// Load the selected day sheet.
async function loadDay() {
  const params = new URLSearchParams({
    venue: els.venue.value,
    date: els.date.value,
  });

  history.replaceState(null, '', `?${params}`);
  els.status.textContent = 'Loading...';

  try {
    const day = await api('GET', `/api/desk/day?${params}`);
    renderSheet(day);
  } catch (err) {
    els.status.textContent = err.message;
  }
}

// Update booking check-in status.
async function checkin(b, status) {
  try {
    await api(
      'POST',
      `/api/desk/bookings/${b.id}/checkin`,
      { status },
    );

    await loadDay();
  } catch (err) {
    els.status.textContent = err.message;
  }
}

// Open payment dialog.
function openPayment(b) {
  paying = b;

  els.paySummary.textContent =
    `${b.name} - Amount due: ${formatRupees(b.duePaise)}`;

  els.payAmount.value = '';
  els.payAmount.max = Math.floor(b.duePaise / 100);
  els.payError.textContent = '';

  els.payDialog.showModal();
}

// Submit payment.
els.payForm.addEventListener('submit', async (event) => {
  event.preventDefault();

  if (!paying) return;

  const rupees = Number(els.payAmount.value);

  const method = els.payForm.querySelector(
    'input[name="method"]:checked',
  )?.value;

  if (!Number.isSafeInteger(rupees) || rupees <= 0) {
    els.payError.textContent =
      'Enter a valid whole amount in rupees.';
    return;
  }

  try {
    await api(
      'POST',
      `/api/desk/bookings/${paying.id}/payments`,
      {
        amountPaise: rupees * 100,
        method,
      },
    );

    els.payDialog.close();
    paying = null;

    await loadDay();
  } catch (err) {
    els.payError.textContent = err.message;
  }
});

// Cancel payment.
els.payCancel.addEventListener('click', () => {
  els.payDialog.close();
  paying = null;
});

// Select venue and date.
els.pick.addEventListener('submit', (event) => {
  event.preventDefault();
  loadDay();
});

// Print day sheet.
els.print.addEventListener('click', () => {
  window.print();
});

// Load available venues.
const { venues } = await api('GET', '/api/venues');

for (const venue of venues) {
  els.venue.append(
    el('option', { value: venue.id }, venue.name),
  );
}

// Set selected venue and date.
const params = new URLSearchParams(location.search);

els.venue.value = params.get('venue') || 'VN';

els.date.value =
  params.get('date') ||
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
  }).format(new Date());

loadDay();
