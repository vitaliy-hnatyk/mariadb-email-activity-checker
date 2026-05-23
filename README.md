# MariaDB Email Activity Checker

This project connects to a MariaDB database, reads emails from the `users` table, checks each email, and updates the `is_active` column.

## Features

- Connects to MariaDB
- Reads emails from the `users` table
- Checks email format
- Checks MX records for the email domain
- Supports `created_at` filtering
- Supports black email / disposable email domain checking
- Can download and refresh a disposable email domain blacklist
- Supports local exact email-address blacklist
- Supports dry-run mode

## What it does

For every selected row in the `users` table:

- Sets `is_active = 1` when:
  - email format is valid
  - domain has MX records
  - email/domain is not blacklisted

- Sets `is_active = 0` when:
  - email format is invalid
  - domain has no MX records
  - email address is in your blacklist
  - email domain is in your blacklist

## Important

This project checks:

```text
email format + domain MX records + blacklist files
```

It does **not** fully prove that the exact mailbox exists.

The most reliable way to verify a real mailbox is to send a verification email with a confirmation link or code.

## Requirements

- Node.js 18 or newer
- MariaDB database
- A `users` table with these columns:

```sql
id
email
is_active
created_at
```

Example table:

```sql
CREATE TABLE users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(255) NOT NULL,
  is_active TINYINT(1) DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```

## Installation

```bash
git clone https://github.com/your-username/mariadb-email-activity-checker.git
cd mariadb-email-activity-checker
npm install
cp .env.example .env
```

Edit `.env`:

```env
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=your_password
DB_NAME=your_database

TABLE_NAME=users
ID_COLUMN=id
EMAIL_COLUMN=email
ACTIVE_COLUMN=is_active
CREATED_AT_COLUMN=created_at
```

## Step-by-step instruction

### 1. Prepare database table

Make sure your MariaDB database has a `users` table with at least these columns:

```sql
CREATE TABLE users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(255) NOT NULL,
  is_active TINYINT(1) DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```

If your table already exists but does not have `is_active`, add it:

```sql
ALTER TABLE users ADD COLUMN is_active TINYINT(1) DEFAULT 0;
```

If your table already exists but does not have `created_at`, add it:

```sql
ALTER TABLE users ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP;
```

### 2. Install project dependencies

```bash
npm install
```

### 3. Create `.env` configuration

```bash
cp .env.example .env
```

Then edit `.env` with your MariaDB credentials:

```env
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=your_password
DB_NAME=your_database

TABLE_NAME=users
ID_COLUMN=id
EMAIL_COLUMN=email
ACTIVE_COLUMN=is_active
CREATED_AT_COLUMN=created_at
```

### 4. Enable or disable blacklist checking

To check disposable/blacklisted email domains, set:

```env
CHECK_BLACK_EMAIL=true
```

To skip blacklist checking and only check email format + MX records, set:

```env
CHECK_BLACK_EMAIL=false
```

### 5. Download disposable email domain blacklist

Run:

```bash
npm run download:blacklist
```

This creates:

```text
data/email-domain-blacklist.txt
```

The script will use this file to block temporary email domains like disposable mailbox providers.

### 6. Add your own exact blocked emails

Create your local exact email blacklist:

```bash
cp data/email-address-blacklist.example.txt data/email-address-blacklist.txt
```

Add one email per line:

```text
blocked@example.com
baduser@gmail.com
```

### 7. Test first with dry run

Dry run shows what would happen without changing the database:

```bash
node src/check-emails.js --dry-run=true
```

With blacklist check enabled:

```bash
node src/check-emails.js --dry-run=true --check-black-email=true
```

### 8. Run for all users

```bash
npm start
```

Or directly:

```bash
node src/check-emails.js
```

### 9. Run only for users created on one day

Example: check users created on `2026-05-01`:

```bash
node src/check-emails.js --created-at-from=2026-05-01 --created-at-period-days=1
```

### 10. Run for a period from `created_at`

Example: check users created during 7 days starting from `2026-05-01`:

```bash
node src/check-emails.js --created-at-from=2026-05-01 --created-at-period-days=7
```

### 11. Run with automatic blacklist download

This refreshes the disposable domain list before checking users:

```bash
node src/check-emails.js \
  --check-black-email=true \
  --download-black-email-list-on-start=true
```

Together with a `created_at` period:

```bash
node src/check-emails.js \
  --created-at-from=2026-05-01 \
  --created-at-period-days=7 \
  --check-black-email=true \
  --download-black-email-list-on-start=true
```

### 12. Recommended production flow

For production, test with dry run first:

```bash
node src/check-emails.js \
  --created-at-from=2026-05-01 \
  --created-at-period-days=1 \
  --check-black-email=true \
  --dry-run=true
```

Then run without dry run:

```bash
node src/check-emails.js \
  --created-at-from=2026-05-01 \
  --created-at-period-days=1 \
  --check-black-email=true
```

### 13. Cron example

Example cron job to check yesterday's/new daily users depends on your server logic. A simple daily job for today's users can look like this:

```cron
0 2 * * * cd /path/to/mariadb-email-activity-checker && npm run download:blacklist && node src/check-emails.js --created-at-from=$(date +\%F) --created-at-period-days=1 --check-black-email=true
```

Use `\%` in cron because `%` has special meaning in crontab.

## Download blacklist

The project can download and merge disposable email domain lists.

```bash
npm run download:blacklist
```

This creates:

```text
data/email-domain-blacklist.txt
```

By default, it downloads from:

```text
https://raw.githubusercontent.com/disposable-email-domains/disposable-email-domains/main/disposable_email_blocklist.conf
https://raw.githubusercontent.com/groundcat/disposable-email-domain-list/master/domains.txt
```

You can change sources in `.env`:

```env
BLACK_EMAIL_LIST_URLS=https://example.com/list1.txt,https://example.com/list2.txt
```

Or from CLI:

```bash
node src/download-blacklist.js --urls=https://example.com/list.txt
```

## Local exact email-address blacklist

Copy the example file:

```bash
cp data/email-address-blacklist.example.txt data/email-address-blacklist.txt
```

Then add one blocked email per line:

```text
blocked@example.com
baduser@gmail.com
```

## Enable or disable black email checking

In `.env`:

```env
CHECK_BLACK_EMAIL=true
```

Or from CLI:

```bash
node src/check-emails.js --check-black-email=true
```

Disable it:

```bash
node src/check-emails.js --check-black-email=false
```

## Automatically download blacklist before checking users

In `.env`:

```env
DOWNLOAD_BLACK_EMAIL_LIST_ON_START=true
```

Or from CLI:

```bash
node src/check-emails.js --download-black-email-list-on-start=true
```

This refreshes `data/email-domain-blacklist.txt` before checking the database.

## Run for all users

```bash
npm start
```

## Dry run

Use dry run to check what would happen without updating the database:

```bash
npm run dry-run
```

Or:

```bash
node src/check-emails.js --dry-run=true
```

## Filter by `created_at`

### Check one exact day

This checks users created on `2026-05-01`.

```bash
node src/check-emails.js --created-at-from=2026-05-01 --created-at-period-days=1
```

### Check a period from a start date

This checks 7 days from `2026-05-01`.

```bash
node src/check-emails.js --created-at-from=2026-05-01 --created-at-period-days=7
```

### Check a date range

This checks users created from `2026-05-01` through `2026-05-10`.

```bash
node src/check-emails.js --created-at-from=2026-05-01 --created-at-to=2026-05-10
```

## CLI options

| Option | Example | Description |
|---|---|---|
| `--created-at-from` | `2026-05-01` | Start date, format `YYYY-MM-DD` |
| `--created-at-to` | `2026-05-10` | End date, inclusive by day |
| `--created-at-period-days` | `7` | Number of days from `created-at-from` |
| `--check-black-email` | `true` | Enable/disable blacklist checking |
| `--download-black-email-list-on-start` | `true` | Refresh blacklist before checking users |
| `--black-email-domain-file` | `data/email-domain-blacklist.txt` | Domain blacklist file |
| `--black-email-address-file` | `data/email-address-blacklist.txt` | Exact email-address blacklist file |
| `--created-at-column` | `created_at` | Custom created date column |
| `--table` | `users` | Custom table name |
| `--id-column` | `id` | Custom ID column |
| `--email-column` | `email` | Custom email column |
| `--active-column` | `is_active` | Custom active column |
| `--dry-run` | `true` | Do not update database |

## Example output

```text
Found 3 users
Dry run: no
Check black email: yes
Domain blacklist entries: 5480
Address blacklist entries: 2
Created_at filter: WHERE `created_at` >= ? AND `created_at` < ?
Filter values: 2026-05-01 00:00:00, 2026-05-08 00:00:00
john@gmail.com => is_active=1 (valid format + MX records + not blacklisted)
wrong-email => is_active=0 (invalid email format)
test@mailinator.com => is_active=0 (blocked email domain)

Finished
Checked: 3
Set active: 1
Set inactive: 2
Blacklisted: 1
```

## Project structure

```text
mariadb-email-activity-checker/
├── data/
│   ├── email-address-blacklist.example.txt
│   └── email-domain-blacklist.example.txt
├── src/
│   ├── check-emails.js
│   └── download-blacklist.js
├── .env.example
├── .gitignore
├── package.json
└── README.md
```

## Recommended workflow

For a server cron job:

```bash
npm run download:blacklist
node src/check-emails.js --created-at-from=2026-05-01 --created-at-period-days=1
```

Or one command:

```bash
node src/check-emails.js \
  --created-at-from=2026-05-01 \
  --created-at-period-days=1 \
  --check-black-email=true \
  --download-black-email-list-on-start=true
```
