'use strict';

// Downloads what scripts/build-routes.js needs. All of it is free to reuse.
//
//   node scripts/fetch-routes.js <folder>
//
// What is already in the folder is kept, so delete it to fetch it afresh.
// Reads: Virtual Radar Server standing data (CC0) and US DOT BTS T-100
// segments (public domain).

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const folder = process.argv[2];
if (!folder) {
  console.error('usage: node scripts/fetch-routes.js <folder>');
  process.exit(1);
}
fs.mkdirSync(folder, { recursive: true });
const at = (...parts) => path.join(folder, ...parts);
// Windows' own tar reads both .tar.gz and .zip.
const TAR = process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar';

const T100 = 'https://www.transtats.bts.gov/DL_SelectFields.aspx?gnoyr_VQ=FMG&QO_fu146_anzr=Nv4%20Pn44vr45';
const FIELDS = ['DEPARTURES_PERFORMED', 'DISTANCE', 'UNIQUE_CARRIER', 'UNIQUE_CARRIER_NAME', 'ORIGIN', 'DEST', 'AIRCRAFT_TYPE', 'AIRCRAFT_CONFIG', 'CLASS'];
const headers = { 'User-Agent': 'Mozilla/5.0' };

async function save(url, name, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  fs.writeFileSync(at(name), Buffer.from(await response.arrayBuffer()));
}

/** One year of T-100. The site has a form and no plain link, so fill it in. */
async function fetchT100(year) {
  if (fs.existsSync(at(`t100-${year}.csv`))) return;
  const form = await fetch(T100, { headers });
  const cookie = form.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const body = new URLSearchParams();
  for (const [, name, value] of (await form.text()).matchAll(/<input type="hidden" name="([^"]+)"[^>]*?value="([^"]*)"/g)) body.set(name, value.replace(/&amp;/g, '&'));
  for (const [name, value] of [['cboGeography', 'All'], ['cboYear', year], ['cboPeriod', 'All'], ['chkDownloadZip', 'on'], ['btnDownload', 'Download'], ...FIELDS.map((f) => [f, 'on'])]) body.set(name, value);
  await save(T100, `t100-${year}.zip`, { method: 'POST', headers: { ...headers, Cookie: cookie, Referer: T100 }, body });
  const text = execFileSync(TAR, ['-xOf', at(`t100-${year}.zip`), '*T100_SEGMENT*.csv'], { maxBuffer: 1 << 29 });
  fs.writeFileSync(at(`t100-${year}.csv`), text);
  fs.unlinkSync(at(`t100-${year}.zip`));
}

async function fetchStandingData() {
  if (fs.existsSync(at('standing-data', 'routes'))) return;
  await save('https://codeload.github.com/vradarserver/standing-data/tar.gz/refs/heads/main', 'standing-data.tar.gz');
  fs.mkdirSync(at('standing-data'), { recursive: true });
  execFileSync(TAR, ['-xzf', at('standing-data.tar.gz'), '-C', at('standing-data'), '--strip-components=1']);
  fs.unlinkSync(at('standing-data.tar.gz'));
}

(async () => {
  // The latest year is still filling up, so the one before completes it.
  const year = new Date().getFullYear();
  await Promise.all([fetchStandingData(), fetchT100(year - 1), fetchT100(year)]);
  console.log(fs.readdirSync(folder).join('\n'));
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
