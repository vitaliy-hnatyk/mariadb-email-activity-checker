# MariaDB Email Activity Checker

This project connects to a MariaDB database, reads emails from the `users` table, checks each email, and updates the `is_active` column.

## What it does

For every row in the `users` table:

- If the email format is valid and the email domain has MX records, it sets:

```sql
is_active = 1
```

- If the email is invalid or the domain cannot receive email, it sets:

```sql
is_active = 0
```

## Important

This project checks:

```text
email format + domain MX records
```

It does **not** fully prove that the exact mailbox exists.

For example, this script can check whether `gmail.com` can receive emails, but it cannot reliably prove that `some_random_user@gmail.com` is a real inbox.

The most reliable way to verify a real mailbox is to send a verification email with a confirmation link or code.

## Requirements

- Node.js 18 or newer
- MariaDB database
- A `users` table with these columns:

```sql
id
email
is_active
```

Example table:

```sql
CREATE TABLE users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(255) NOT NULL,
  is_active TINYINT(1) DEFAULT 0
);
```

## Installation

Clone the project:

```bash
git clone https://github.com/your-username/mariadb-email-activity-checker.git
cd mariadb-email-activity-checker
```

Install dependencies:

```bash
npm install
```

Create your `.env` file:

```bash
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
```

## Run

```bash
npm start
```

## Dry run

Use dry run to check what would happen without updating the database:

```bash
npm run dry-run
```

Or manually:

```bash
DRY_RUN=true node src/check-emails.js
```

## Example output

```text
Found 3 users
Dry run: no
john@gmail.com => is_active=1
wrong-email => is_active=0
test@unknown-domain-example.zzz => is_active=0

Finished
Checked: 3
Set active: 1
Set inactive: 2
```

## Project structure

```text
mariadb-email-activity-checker/
├── src/
│   └── check-emails.js
├── .env.example
├── .gitignore
├── package.json
└── README.md
```

## Notes

The script uses safe identifier validation for table and column names before building SQL queries.

Only identifiers like this are allowed:

```text
users
email
is_active
user_id
```

Invalid names with spaces, symbols, or SQL fragments are blocked.
