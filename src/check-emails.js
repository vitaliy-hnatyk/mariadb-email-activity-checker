require("dotenv").config();

const mariadb = require("mariadb");
const dns = require("node:dns").promises;

const config = {
  db: {
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    connectionLimit: 5,
  },
  tableName: process.env.TABLE_NAME || "users",
  idColumn: process.env.ID_COLUMN || "id",
  emailColumn: process.env.EMAIL_COLUMN || "email",
  activeColumn: process.env.ACTIVE_COLUMN || "is_active",
  dryRun: String(process.env.DRY_RUN || "false").toLowerCase() === "true",
};

function validateIdentifier(identifier, name) {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(identifier)) {
    throw new Error(`Invalid ${name}: ${identifier}`);
  }

  return `\`${identifier}\``;
}

function isValidEmailFormat(email) {
  if (!email || typeof email !== "string") return false;

  const normalizedEmail = email.trim();

  if (normalizedEmail.length > 254) return false;

  const regex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return regex.test(normalizedEmail);
}

async function hasMxRecords(email) {
  if (!isValidEmailFormat(email)) {
    return false;
  }

  const domain = email.trim().split("@")[1].toLowerCase();

  try {
    const mxRecords = await dns.resolveMx(domain);
    return Array.isArray(mxRecords) && mxRecords.length > 0;
  } catch {
    return false;
  }
}

async function updateUserStatus(conn, userId, isActive, columns) {
  if (config.dryRun) {
    return;
  }

  await conn.query(
    `
    UPDATE ${columns.tableName}
    SET ${columns.activeColumn} = ?
    WHERE ${columns.idColumn} = ?
    `,
    [isActive, userId]
  );
}

async function main() {
  const columns = {
    tableName: validateIdentifier(config.tableName, "table name"),
    idColumn: validateIdentifier(config.idColumn, "ID column"),
    emailColumn: validateIdentifier(config.emailColumn, "email column"),
    activeColumn: validateIdentifier(config.activeColumn, "active column"),
  };

  const pool = mariadb.createPool(config.db);
  let conn;

  let checked = 0;
  let activated = 0;
  let deactivated = 0;

  try {
    conn = await pool.getConnection();

    const users = await conn.query(`
      SELECT ${columns.idColumn} AS id, ${columns.emailColumn} AS email
      FROM ${columns.tableName}
    `);

    console.log(`Found ${users.length} users`);
    console.log(`Dry run: ${config.dryRun ? "yes" : "no"}`);

    for (const user of users) {
      const exists = await hasMxRecords(user.email);
      const isActive = exists ? 1 : 0;

      await updateUserStatus(conn, user.id, isActive, columns);

      checked += 1;

      if (isActive === 1) {
        activated += 1;
      } else {
        deactivated += 1;
      }

      console.log(`${user.email || "(empty email)"} => is_active=${isActive}`);
    }

    console.log("");
    console.log("Finished");
    console.log(`Checked: ${checked}`);
    console.log(`Set active: ${activated}`);
    console.log(`Set inactive: ${deactivated}`);
  } catch (error) {
    console.error("Script failed:", error.message);
    process.exitCode = 1;
  } finally {
    if (conn) conn.release();
    await pool.end();
  }
}

main();
