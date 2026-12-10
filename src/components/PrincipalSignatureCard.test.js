import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../firebase.js', () => ({ functions: {} }));

import { SignaturePanel, readSignature, signatureError } from './PrincipalSignatureCard.jsx';

const html = (over) => renderToStaticMarkup(React.createElement(SignaturePanel, {
  current: { status: 'none', png: '' }, draft: '', name: 'Maria Santos', title: 'Principal IV', blocked: '', busy: '', error: '', notice: '', ...over,
}));
const button = (markup, label) => markup.match(new RegExp(`<button[^>]*>${label}</button>`))?.[0];

describe('signature panel', () => {
  it('says what happens without a signature and offers Upload', () => {
    expect(html()).toContain('No signature uploaded. Passes print with a space to sign by hand.');
    expect(button(html(), 'Upload')).not.toContain('disabled');
    expect(button(html(), 'Remove')).toBeUndefined();
    expect(html()).toContain('accept="image/png,image/jpeg"');
    expect(html()).toContain('Upload this only with the principal’s permission. It prints on every temporary pass, including PDFs that advisers save.');
  });
  it('shows the current signature above the principal, with Replace and Remove', () => {
    const markup = html({ current: { status: 'ready', png: 'QUJD' } });
    expect(markup).toContain('src="data:image/png;base64,QUJD"');
    expect(markup).toContain('alt="Signature of Maria Santos"');
    expect(markup).toContain('MARIA SANTOS');
    expect(button(markup, 'Replace')).toBeDefined();
    expect(button(markup, 'Remove')).toBeDefined();
  });
  it('explains a signature that stopped printing', () => {
    const markup = html({ current: { status: 'name-changed', png: '' } });
    expect(markup).toContain('The principal’s name changed, so the old signature no longer prints. Upload the new principal’s signature.');
    expect(button(markup, 'Remove')).toBeDefined();
  });
  it('previews a new one before saving', () => {
    const markup = html({ current: { status: 'ready', png: 'QUJD' }, draft: 'REVG' });
    expect(markup).toContain('src="data:image/png;base64,REVG"');
    expect(markup).not.toContain('QUJD');
    expect(button(markup, 'Save signature')).toBeDefined();
    expect(button(markup, 'Cancel')).toBeDefined();
    expect(button(markup, 'Remove')).toBeUndefined();
  });
  it('waits for the principal’s name to be saved', () => {
    const blocked = 'Save the principal’s name first.';
    expect(html({ blocked })).toContain(blocked);
    expect(button(html({ blocked }), 'Upload')).toContain('disabled');
    expect(button(html({ blocked, draft: 'REVG' }), 'Save signature')).toContain('disabled');
  });
  it('shows loading and failure', () => {
    expect(html({ current: { status: 'loading', png: '' } })).toContain('Loading the signature…');
    expect(html({ current: { status: 'failed', png: '' } })).toContain('Could not load the signature. Reload the page to try again.');
  });
});

describe('reading and errors', () => {
  it('turns the answer into what the panel shows', async () => {
    const get = vi.fn(async () => ({ status: 'ready', contentBase64: 'QUJD' }));
    expect(await readSignature('Maria Santos', get)).toEqual({ status: 'ready', png: 'QUJD' });
    expect(get).toHaveBeenCalledWith('Maria Santos');
    expect(await readSignature('Maria Santos', async () => ({ status: 'none', contentBase64: null }))).toEqual({ status: 'none', png: '' });
    expect(await readSignature('Maria Santos', async () => { throw new Error('down'); })).toEqual({ status: 'failed', png: '' });
  });
  it('asks for nothing while there is no principal', async () => {
    const get = vi.fn();
    expect(await readSignature('', get)).toEqual({ status: 'none', png: '' });
    expect(get).not.toHaveBeenCalled();
  });
  it('passes on the server’s reasons and hides the rest', () => {
    expect(signatureError({ code: 'functions/invalid-argument', message: 'The signature must be a PNG image.' })).toBe('The signature must be a PNG image.');
    expect(signatureError({ code: 'functions/internal', message: 'secret' })).toBe('The signature could not be saved. Please try again.');
  });
});
