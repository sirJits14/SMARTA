import { expect, it } from 'vitest';
import { startPrinting } from './printRoot.js';

it('marks <html> and adds the page rule, then removes both', () => {
  const classes = new Set(); const styles = [];
  const doc = {
    documentElement: { classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) } },
    createElement: () => { const el = { textContent: '', remove: () => styles.splice(styles.indexOf(el), 1) }; return el; },
    head: { appendChild: (el) => styles.push(el) },
  };
  const stop = startPrinting(doc, 'pass-printing', '@page { margin: 0; }');
  expect([...classes]).toEqual(['pass-printing']);
  expect(styles.map((s) => s.textContent)).toEqual(['@page { margin: 0; }']);
  stop();
  expect(classes.size + styles.length).toBe(0);
});
