
# Khelbaadi Desk – Task 3

## Project Overview

Khelbaadi Desk is a turf booking management application developed to help desk staff manage turf bookings, customer arrivals and payments.

The project also includes a register import system that reads the existing desk register CSV file, validates booking details and imports valid bookings into an SQLite database.

## Features

- View daily turf bookings in a day sheet.
- View bookings for different venues and pitches.
- Display booking details and booking status.
- Protect customer privacy by masking phone numbers.
- Mark customers as arrived or no-show.
- Record payments and track pending amounts.
- Import desk register CSV files into SQLite.
- Detect duplicate bookings and booking conflicts.
- Identify invalid dates, times, pitches and missing phone numbers.
- Generate an import report and summary.
- Support safe repeated imports without creating duplicate bookings.

## Technologies Used

- JavaScript
- Node.js
- SQLite
- HTML
- CSS
- Git and GitHub
- Node.js built-in test runner

## Project Requirements

- Node.js 22.13 or later.
- npm
- Git

## Installation

Clone the repository:

```bash
git clone https://github.com/AFSHAN-code423/khelbaadi-desk-task3.git
```

Move into the project folder:

```bash
cd khelbaadi-desk-task3
```

## Running the Application

Start the application:

```bash
npm start
```

For the demo with the specified date and time:

```bash
npm run demo
```

Open the local URL displayed in the terminal in your browser.

## Running Tests

Run all project tests:

```bash
npm test
```

The project includes 32 passing automated tests covering the day sheet, booking management, register import and parsing rules.

## Register Import

To import the full register:

```bash
npm run import -- data/register-export.csv --fresh
```

To run the import again without resetting the database:

```bash
npm run import -- data/register-export.csv
```

The import process validates register data, identifies conflicts and duplicates, and imports eligible bookings.

### Full Register Import Results

| Outcome | Count |
|---|---:|
| Register rows | 537 |
| Report lines | 717 |
| IMPORTED | 541 |
| DUPLICATE | 17 |
| CONFLICT_ONLINE | 12 |
| CONFLICT_REGISTER | 20 |
| PAST | 73 |
| CLOSED | 11 |
| CANCELLED | 17 |
| BAD_DATE | 6 |
| BAD_TIME | 7 |
| UNKNOWN_PITCH | 5 |
| NEEDS_PHONE | 8 |

**Imported booking value:** ₹6,80,300

**Paid before import:** ₹2,32,200

The import report is available at:

`output/import-report.csv`

The import summary is available at:

`output/import-summary.txt`

Additional import decisions and unresolved cases are documented in:

`IMPORT-NOTES.md`

## Screenshots and Documentation

The day sheet screenshot is available at:

`docs/day-sheet-VN-2026-12-19.png`

The day sheet PDF is available at:

`docs/day-sheet-VN-2026-12-19.pdf`

## Testing and Validation

All 32 automated tests passed successfully using `npm test`.

The project was also pushed to GitHub, and the GitHub Actions workflow completed successfully.

## Repository

GitHub:

https://github.com/AFSHAN-code423/khelbaadi-desk-task3

---

**Developed as part of Khelbaadi Desk Task 3.**
