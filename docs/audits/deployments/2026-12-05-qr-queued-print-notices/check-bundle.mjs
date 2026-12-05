// Read-only: the SIMS bundle about to be published must hold the production reCAPTCHA key (a build without it
// breaks every sign-in, see the 2026-10-21 outage) and no emulator addresses.
// node check-bundle.mjs <distDir> <path to the main checkout's .env>
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const [dist, envFile] = process.argv.slice(2);
const key = readFileSync(envFile, 'utf8').split(/\r?\n/).find((l) => l.startsWith('VITE_RECAPTCHA_SITE_KEY='))?.split('=').slice(1).join('=').replace(/^["']|["']$/g, '').trim();
if (!key || key.length < 30) { console.log('FAIL the main .env has no VITE_RECAPTCHA_SITE_KEY'); process.exit(1); }
const walk = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
const scripts = walk(join(dist, 'assets')).filter((f) => f.endsWith('.js'));
const withKey = scripts.filter((f) => readFileSync(f, 'utf8').includes(key));
const withEmulator = scripts.filter((f) => /127\.0\.0\.1:(80|90)\d\d|localhost:(80|90)\d\d/.test(readFileSync(f, 'utf8')));
console.log(`${withKey.length ? 'ok  ' : 'FAIL'} the reCAPTCHA site key is in ${withKey.length} script(s)`);
console.log(`${withEmulator.length === 0 ? 'ok  ' : 'FAIL'} emulator addresses in ${withEmulator.length} script(s)`);
process.exit(withKey.length === 1 && withEmulator.length === 0 ? 0 : 1);
