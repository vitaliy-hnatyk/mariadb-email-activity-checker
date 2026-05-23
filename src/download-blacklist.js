require("dotenv").config();

const fs = require("node:fs/promises");
const path = require("node:path");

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

const defaultUrls = [
  "https://raw.githubusercontent.com/disposable-email-domains/disposable-email-domains/main/disposable_email_blocklist.conf",
  "https://raw.githubusercontent.com/groundcat/disposable-email-domain-list/master/domains.txt",
];

function getSourceUrls() {
  const value = getOption("urls", "BLACK_EMAIL_LIST_URLS", defaultUrls.join(","));

  return value
    .split(",")
    .map((url) => url.trim())
    .filter(Boolean);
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

function parseDomains(text) {
  const domains = new Set();

  for (const line of text.split(/\r?\n/)) {
    const domain = normalizeDomain(line);

    if (domain) {
      domains.add(domain);
    }
  }

  return domains;
}

async function fetchText(url) {
  const response = await fetch(url, {
    headers: {
      "User-Agent": "mariadb-email-activity-checker/1.2.0",
    },
  });

  if (!response.ok) {
    throw new Error(`Failed to download ${url}: HTTP ${response.status}`);
  }

  return response.text();
}

async function downloadBlacklist() {
  const outputFile = getOption("output", "BLACK_EMAIL_DOMAIN_FILE", "data/email-domain-blacklist.txt");
  const urls = getSourceUrls();
  const allDomains = new Set();

  console.log(`Downloading blacklist from ${urls.length} source(s)`);

  for (const url of urls) {
    console.log(`Downloading: ${url}`);

    const text = await fetchText(url);
    const domains = parseDomains(text);

    console.log(`Parsed ${domains.size} domains from source`);

    for (const domain of domains) {
      allDomains.add(domain);
    }
  }

  const sortedDomains = [...allDomains].sort();
  const outputPath = path.resolve(outputFile);

  await fs.mkdir(path.dirname(outputPath), { recursive: true });

  const fileContent = [
    "# Auto-generated disposable/black email domain list",
    `# Generated at: ${new Date().toISOString()}`,
    "# One domain per line",
    "",
    ...sortedDomains,
    "",
  ].join("\n");

  await fs.writeFile(outputPath, fileContent, "utf8");

  console.log("");
  console.log(`Saved ${sortedDomains.length} unique domains to ${outputPath}`);
}

downloadBlacklist().catch((error) => {
  console.error("Blacklist download failed:", error.message);
  process.exitCode = 1;
});
