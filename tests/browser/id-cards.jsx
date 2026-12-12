import React from 'react';
import { createRoot } from 'react-dom/client';
import '/shared/theme/theme.css';
import '/src/registrar.css';
import IDCardsPage from '/src/pages/IDCardsPage.jsx';

// ?me=admin (default) | glc | logistic   ?fail=qr   ?theme=dark
const params = new URLSearchParams(location.search);
if (params.get('theme') === 'dark') document.documentElement.dataset.theme = 'dark';
document.body.style.margin = '0';

const PEOPLE = {
  admin: { role: 'admin', uid: 'synthetic-admin', email: 'admin@example.test' },
  glc: { role: 'glc', gradeLevel: 8, uid: 'synthetic-glc', email: 'glc@example.test' },
  logistic: { role: 'logistic', uid: 'synthetic-logistic', email: 'logistic@example.test' },
};
const me = PEOPLE[params.get('me')] ?? PEOPLE.admin;
// The fixture lists only the coordinator's grade, as the server does.
window.previewMe = me;

const host = document.getElementById('root');
Object.assign(host.style, { minHeight: '100dvh', padding: '24px', background: 'var(--t-canvas)' });
createRoot(host).render(<div id="sims-main" style={{ maxWidth: 1100, margin: '0 auto' }}><IDCardsPage me={me} schoolYear="2026-2027" /></div>);
