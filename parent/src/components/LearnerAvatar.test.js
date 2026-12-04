import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import LearnerAvatar from './LearnerAvatar.jsx';

vi.mock('../firebase.js', () => ({ auth: { currentUser: null }, callable: () => async () => ({ data: {} }) }));

// A server render runs no effects: this is the first paint, before any photo request.
describe('LearnerAvatar', () => {
  it('shows initials first, hidden from screen readers', () => {
    const html = renderToStaticMarkup(createElement(LearnerAvatar, { name: 'Ana B. Cruz', studentId: 'S1', version: 5 }));
    expect(html).toBe('<span class="learner-avatar" aria-hidden="true">AC</span>');
  });
  it('shows initials when the learner has no photo', () => {
    const html = renderToStaticMarkup(createElement(LearnerAvatar, { name: 'Ben Dy', studentId: 'S2' }));
    expect(html).toContain('>BD<');
    expect(html).not.toContain('<img');
  });
});
