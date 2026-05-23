require("dotenv").config();

const mariadb = require("mariadb");
const dns = require("node:dns").promises;
const fs = require("node:fs/promises");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

function parseArgs(argv) {
  const args = {};

  for (const item of argv) {
    if (!item.startsWith("--")) continue;

    const withoutPrefix = item.slice(2);
    const equalIndex = withoutPrefix.indexOf("=");

    if (equalIndex === -1) {
      args[withoutPrefix] = "true";
    } else {
      const key = withoutPrefix.slice(0, equalIndex);
      const value = withoutPrefix.slice(equalIndex + 1);
      args[key] = value;
    }
  }

  return args;
}

const args = parseArgs(process.argv.slice(2));

function getOption(cliName, envName, fallback = undefined) {
  return args[cliName] ?? process.env[envName] ?? fallback;
}

function getBooleanOption(cliName, envName, fallback = false) {
  return String(getOption(cliName, envName, String(fallback))).toLowerCase() === "true";
}

const config = {
  db: {
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    connectionLimit: 5,
  },
  tableName: getOption("table", "TABLE_NAME", "users"),
  idColumn: getOption("id-column", "ID_COLUMN", "id"),
  emailColumn: getOption("email-column", "EMAIL_COLUMN", "email"),
  activeColumn: getOption("active-column", "ACTIVE_COLUMN", "is_active"),
  createdAtColumn: getOption("created-at-column", "CREATED_AT_COLUMN", "created_at"),
  createdAtFrom: getOption("created-at-from", "CREATED_AT_FROM"),
  createdAtTo: getOption("created-at-to", "CREATED_AT_TO"),
  createdAtPeriodDays: getOption("created-at-period-days", "CREATED_AT_PERIOD_DAYS"),
  checkBlackEmail: getBooleanOption("check-black-email", "CHECK_BLACK_EMAIL", true),
  downloadBlackEmailListOnStart: getBooleanOption(
    "download-black-email-list-on-start",
    "DOWNLOAD_BLACK_EMAIL_LIST_ON_START",
    false
  ),
  blackEmailDomainFile: getOption("black-email-domain-file", "BLACK_EMAIL_DOMAIN_FILE", "data/email-domain-blacklist.txt"),
  blackEmailAddressFile: getOption("black-email-address-file", "BLACK_EMAIL_ADDRESS_FILE", "data/email-address-blacklist.txt"),
  dryRun: getBooleanOption("dry-run", "DRY_RUN", false),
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

function getEmailDomain(email) {
  if (!isValidEmailFormat(email)) return null;

  return email.trim().split("@")[1].toLowerCase();
}

async function hasMxRecords(email) {
  if (!isValidEmailFormat(email)) {
    return false;
  }

  const domain = getEmailDomain(email);

  try {
    const mxRecords = await dns.resolveMx(domain);
    return Array.isArray(mxRecords) && mxRecords.length > 0;
  } catch {
    return false;
  }
}

function parseDateOnly(value, optionName) {
  if (!value) return null;

  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error(`${optionName} must use YYYY-MM-DD format`);
  }

  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));

  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new Error(`${optionName} is not a valid date`);
  }

  return date;
}

function addDays(date, days) {
  const result = new Date(date.getTime());
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

function formatDateTimeForSql(date) {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");

  return `${year}-${month}-${day} 00:00:00`;
}

function buildCreatedAtFilter(columns) {
  const whereParts = [];
  const params = [];

  const fromDate = parseDateOnly(config.createdAtFrom, "--created-at-from / CREATED_AT_FROM");
  const toDate = parseDateOnly(config.createdAtTo, "--created-at-to / CREATED_AT_TO");

  let periodDays = null;

  if (config.createdAtPeriodDays !== undefined && config.createdAtPeriodDays !== "") {
    periodDays = Number(config.createdAtPeriodDays);

    if (!Number.isInteger(periodDays) || periodDays <= 0) {
      throw new Error("--created-at-period-days / CREATED_AT_PERIOD_DAYS must be a positive integer");
    }

    if (!fromDate) {
      throw new Error("--created-at-period-days requires --created-at-from");
    }
  }

  if (fromDate) {
    whereParts.push(`${columns.createdAtColumn} >= ?`);
    params.push(formatDateTimeForSql(fromDate));
  }

  if (periodDays !== null) {
    const exclusiveEndDate = addDays(fromDate, periodDays);
    whereParts.push(`${columns.createdAtColumn} < ?`);
    params.push(formatDateTimeForSql(exclusiveEndDate));
  } else if (toDate) {
    const exclusiveEndDate = addDays(toDate, 1);
    whereParts.push(`${columns.createdAtColumn} < ?`);
    params.push(formatDateTimeForSql(exclusiveEndDate));
  }

  return {
    sql: whereParts.length ? `WHERE ${whereParts.join(" AND ")}` : "",
    params,
  };
}

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function normalizeDomain(rawValue) {
  if (!rawValue || typeof rawValue !== "string") return null;

  let value = rawValue.trim().toLowerCase().replace(/^@+/, "");

  if (!value || value.startsWith("#")) return null;

  value = value.split("#")[0].trim();
  value = value.split(/\s+/)[0].trim();
  value = value.replace(/^https?:\/\//, "");
  value = value.split("/")[0].trim();

  if (!value) return null;

  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(value)) {
    return null;
  }

  return value;
}

async function readSetFromFile(filePath, normalizer) {
  const result = new Set();
  const absolutePath = path.resolve(filePath);

  try {
    const text = await fs.readFile(absolutePath, "utf8");

    for (const line of text.split(/\r?\n/)) {
      const item = normalizer(line);

      if (item) {
        result.add(item);
      }
    }
  } catch (error) {
    if (error.code === "ENOENT") {
      return result;
    }

    throw error;
  }

  return result;
}

async function downloadBlacklistOnStartIfEnabled() {
  if (!config.downloadBlackEmailListOnStart) {
    return;
  }

  console.log("Downloading black email domain list before checking users...");

  const result = spawnSync(process.execPath, [path.join(__dirname, "download-blacklist.js")], {
    stdio: "inherit",
    env: process.env,
  });

  if (result.status !== 0) {
    throw new Error("Failed to download black email domain list");
  }
}

async function loadBlacklist() {
  if (!config.checkBlackEmail) {
    return {
      domainBlacklist: new Set(),
      addressBlacklist: new Set(),
    };
  }

  await downloadBlacklistOnStartIfEnabled();

  const domainBlacklist = await readSetFromFile(config.blackEmailDomainFile, normalizeDomain);
  const addressBlacklist = await readSetFromFile(config.blackEmailAddressFile, (line) => {
    const email = normalizeEmail(line.split("#")[0]);

    if (!email || !isValidEmailFormat(email)) {
      return null;
    }

    return email;
  });

  return {
    domainBlacklist,
    addressBlacklist,
  };
}

function isBlackEmail(email, blacklist) {
  if (!config.checkBlackEmail) {
    return {
      blacklisted: false,
      reason: null,
    };
  }

  const normalizedEmail = normalizeEmail(email);
  const domain = getEmailDomain(normalizedEmail);

  if (normalizedEmail && blacklist.addressBlacklist.has(normalizedEmail)) {
    return {
      blacklisted: true,
      reason: "blocked email address",
    };
  }

  if (domain && blacklist.domainBlacklist.has(domain)) {
    return {
      blacklisted: true,
      reason: "blocked email domain",
    };
  }

  return {
    blacklisted: false,
    reason: null,
  };
}

async function evaluateEmail(email, blacklist) {
  if (!isValidEmailFormat(email)) {
    return {
      isActive: 0,
      reason: "invalid email format",
    };
  }

  const blackEmail = isBlackEmail(email, blacklist);

  if (blackEmail.blacklisted) {
    return {
      isActive: 0,
      reason: blackEmail.reason,
    };
  }

  const mxExists = await hasMxRecords(email);

  if (!mxExists) {
    return {
      isActive: 0,
      reason: "missing MX records",
    };
  }

  return {
    isActive: 1,
    reason: "valid format + MX records + not blacklisted",
  };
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
    createdAtColumn: validateIdentifier(config.createdAtColumn, "created_at column"),
  };

  const createdAtFilter = buildCreatedAtFilter(columns);
  const blacklist = await loadBlacklist();

  const pool = mariadb.createPool(config.db);
  let conn;

  let checked = 0;
  let activated = 0;
  let deactivated = 0;
  let blacklistedCount = 0;

  try {
    conn = await pool.getConnection();

    const users = await conn.query(
      `
      SELECT ${columns.idColumn} AS id, ${columns.emailColumn} AS email
      FROM ${columns.tableName}
      ${createdAtFilter.sql}
      `,
      createdAtFilter.params
    );

    console.log(`Found ${users.length} users`);
    console.log(`Dry run: ${config.dryRun ? "yes" : "no"}`);
    console.log(`Check black email: ${config.checkBlackEmail ? "yes" : "no"}`);

    if (config.checkBlackEmail) {
      console.log(`Domain blacklist entries: ${blacklist.domainBlacklist.size}`);
      console.log(`Address blacklist entries: ${blacklist.addressBlacklist.size}`);
    }

    if (createdAtFilter.sql) {
      console.log(`Created_at filter: ${createdAtFilter.sql.replace(/\s+/g, " ").trim()}`);
      console.log(`Filter values: ${createdAtFilter.params.join(", ")}`);
    } else {
      console.log("Created_at filter: none");
    }

    for (const user of users) {
      const result = await evaluateEmail(user.email, blacklist);

      await updateUserStatus(conn, user.id, result.isActive, columns);

      checked += 1;

      if (result.isActive === 1) {
        activated += 1;
      } else {
        deactivated += 1;
      }

      if (result.reason === "blocked email address" || result.reason === "blocked email domain") {
        blacklistedCount += 1;
      }

      console.log(`${user.email || "(empty email)"} => is_active=${result.isActive} (${result.reason})`);
    }

    console.log("");
    console.log("Finished");
    console.log(`Checked: ${checked}`);
    console.log(`Set active: ${activated}`);
    console.log(`Set inactive: ${deactivated}`);
    console.log(`Blacklisted: ${blacklistedCount}`);
  } catch (error) {
    console.error("Script failed:", error.message);
    process.exitCode = 1;
  } finally {
    if (conn) conn.release();
    await pool.end();
  }
}

main();
