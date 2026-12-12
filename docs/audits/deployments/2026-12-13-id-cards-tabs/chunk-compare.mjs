// Proves a chunk changed only in what it imports: import statements and hashed names are dropped, then every
// minified import alias is renamed by order of first use before comparing.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
const [a, b, ...names] = process.argv.slice(2);
const file = (d, n) => join(d, readdirSync(d).find((f) => f.startsWith(`${n}-`) && f.endsWith('.js')));
const imports = (s) => [...s.matchAll(/^import\{([^}]*)\}from["'`]\.\/(.+?)-[A-Za-z0-9_-]{8}\.js["'`];|import\{([^}]*)\}from["'`]\.\/(.+?)-[A-Za-z0-9_-]{8}\.js["'`];/g)];
for (const n of names) {
  const load = (d) => {
    let s = readFileSync(file(d, n), 'utf8');
    const locals = imports(s).flatMap((m) => (m[1] ?? m[3]).split(',').map((x) => x.split(' as ').pop().trim()));
    s = s.replace(/import\{[^}]*\}from["'`]\.\/[^"'`]+["'`];/g, '').replace(/-[A-Za-z0-9_-]{8}\.(js|css|png)/g, '.$1');
    const order = new Map();
    for (const m of s.matchAll(/(?<![\w$.])[A-Za-z_$][\w$]*/g)) if (locals.includes(m[0]) && !order.has(m[0])) order.set(m[0], `__i${order.size}`);
    return s.replace(/(?<![\w$.])[A-Za-z_$][\w$]*/g, (w) => order.get(w) ?? w);
  };
  const x = load(a), y = load(b);
  if (x === y) { console.log(`same code  ${n}`); continue; }
  let i = 0; while (x[i] === y[i]) i++;
  console.log(`DIFFERENT  ${n} at ${i}\n   old: ${x.slice(i - 60, i + 80)}\n   new: ${y.slice(i - 60, i + 80)}`);
}
