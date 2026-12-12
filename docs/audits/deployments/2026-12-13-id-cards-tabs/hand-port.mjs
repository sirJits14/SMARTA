// Files where the live tree differs from master. The tree has no useStaffCollectionResource, so the temporary
// pass panel keeps the live tree's own queries. Imported by port-sims.mjs.
import { execFileSync } from 'node:child_process';
import { relative } from 'node:path';

export function handPort({ root, app, FROM, TO, git, lf, read, write }) {
  const to = (p) => lf(git('show', `${TO}:${p}`));
  const swap = (text, anchor, replacement, label) => {
    const parts = text.split(anchor);
    if (parts.length !== 2) throw new Error(`${label}: anchor found ${parts.length - 1} times: ${String(anchor).slice(0, 70)}`);
    return parts[0] + replacement + parts[1];
  };
  const done = [];

  const PAGE = 'src/pages/IDCardsPage.jsx';
  let page = to(PAGE);
  page = swap(page, "import { collection, query } from 'firebase/firestore';", "import { collection, query, where } from 'firebase/firestore';", PAGE);
  page = swap(page, 'useSharedQueryResource, useStaffCollectionResource } from', 'useSharedQueryResource } from', PAGE);
  page = swap(page, "import { S } from '../styles.js';", "import { passGrades } from '../../shared/tempPass.js';\nimport { S } from '../styles.js';", PAGE);
  const start = page.indexOf('// The temporary pass tabs read through the staff-scoped queries');
  const end = page.indexOf('  const data = {', start);
  if (start < 0 || end < 0) throw new Error(`${PAGE}: PassesPanel not found`);
  page = page.slice(0, start) + `// The temporary pass tabs read only sections, enrollments, learners and passes. The live tree reads whole
// collections for the first three, and a grade level coordinator's pass query carries the grade filter the rules need.
function PassesPanel({ tab, me, schoolYear, pending }) {
  const grades = passGrades(me);
  const sections = useCollectionResource('sections');
  const enrollments = useSchoolYearEnrollments(schoolYear);
  const students = useCollectionResource('students');
  const passes = useSharedQueryResource(\`temp_passes|\${grades === null ? 'all' : grades.join(',')}\`, () => {
    if (grades === null) return query(collection(db, 'temp_passes'));
    return grades.length ? query(collection(db, 'temp_passes'), where('gradeLevel', 'in', grades)) : null;
  });
  const resources = [sections, enrollments, students, passes];
  if (resources.some(r => r.loading || r.error)) return <ResourceState resources={resources}/>;
` + page.slice(end);
  page = swap(page, '  const data = { me, schoolYear, sections, enrollments, students, passes, pending, onRequestsChanged: pending.reload };',
    '  const data = { me, schoolYear, sections: sections.data, enrollments: enrollments.data, students: students.data, passes: passes.data, pending, onRequestsChanged: pending.reload };', PAGE);
  write(PAGE, page);
  done.push(PAGE);

  const STAFF_MOCK = /^ {2}useStaffCollectionResource: .*\n/m;
  const TAB_TEST = 'src/pages/idCards/TempPassesTab.test.js';
  let tabTest = to(TAB_TEST);
  if (STAFF_MOCK.test(tabTest)) tabTest = tabTest.replace(STAFF_MOCK, '');
  write(TAB_TEST, tabTest);
  done.push(TAB_TEST);

  const PAGE_TEST = 'src/pages/IDCardsPage.test.js';
  let pageTest = to(PAGE_TEST);
  if (!STAFF_MOCK.test(pageTest)) throw new Error(`${PAGE_TEST}: staff mock not found`);
  pageTest = pageTest.replace(STAFF_MOCK, '');
  pageTest = swap(pageTest, 'from staff-scoped queries', 'from their own pass queries', PAGE_TEST);
  const a = pageTest.indexOf("    expect(fixture.subscribed.filter(([kind]) => kind === 'all')).toEqual([]);");
  const b = pageTest.indexOf('    // Only administrators may read the New learners collection.', a);
  if (a < 0 || b < 0) throw new Error(`${PAGE_TEST}: staff assertions not found`);
  pageTest = pageTest.slice(0, a) + `    const asked = fixture.subscribed.map(([, name]) => name);
    expect(asked).not.toContain('id_card_batch');
    expect(asked).not.toContain('id_card_approved|all');
    expect(asked).toContain(me.role === 'logistic' ? 'temp_passes|all' : 'temp_passes|8');
` + pageTest.slice(b);
  pageTest = swap(pageTest, "expect(fixture.subscribed.filter(([kind]) => kind === 'query')).toEqual([['query', 'id_card_approved|none']]);\n  });\n  it('opens a coordinator",
    "expect(fixture.subscribed.filter(([kind, name]) => kind === 'query' && name.startsWith('id_card'))).toEqual([['query', 'id_card_approved|none']]);\n  });\n  it('opens a coordinator", PAGE_TEST);
  write(PAGE_TEST, pageTest);
  done.push(PAGE_TEST);

  // These differ only in places the PR does not touch, so its own patch applies.
  const patched = ['src/lib/idCardQueue.js', 'src/lib/idCardQueue.test.js', 'tests/browser/README.md',
    'tests/browser/registrar-fixture.js', 'tests/browser/registrar-recovery.jsx'];
  const directory = relative(root, app).replaceAll('\\', '/');
  for (const path of patched) {
    const patch = git('diff', '--binary', FROM, TO, '--', path);
    try {
      execFileSync('git', ['-C', root, 'apply', `--directory=${directory}`], { input: patch, stdio: ['pipe', 'pipe', 'pipe'] });
      write(path, read(path));   // git apply follows core.autocrlf; the tree is LF
      done.push(path);
    } catch (error) {
      if (!path.startsWith('tests/')) throw new Error(`${path}: patch did not apply: ${error.stderr}`);
      console.log(`not applied (not shipped): ${path}`);
    }
  }
  return done;
}
