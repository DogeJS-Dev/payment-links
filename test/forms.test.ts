// @vitest-environment jsdom
// AH2: the maker form kit (/forms.js, shared/form-kit.ts). It only reads the page's own message line, never decides.
import { beforeEach, describe, expect, it } from 'vitest';
import { countText, enhanceForms, shortParts } from '../shared/form-kit.js';

const tick = () => new Promise((r) => setTimeout(r, 0));

function page(html: string): void {
  document.body.innerHTML = `<main class="ui">${html}</main>`;
  enhanceForms(document);
}
const ADDR_FIELD = `<div class="fx-sec"><div class="fx-field" data-fx-addr>
  <label class="fx-lab" for="addr">Your Dogecoin address</label>
  <div class="fx-control"><input id="addr" placeholder="Starts with D"><span class="fx-tools"><button type="button" class="fx-tool" data-fx-paste hidden>Paste</button><button type="button" class="fx-tool" data-fx-scan hidden>Scan</button></span></div>
  <p class="u-help ap-state" id="addr-state">Payments arrive here.</p></div></div>`;
const $ = <T extends HTMLElement>(s: string): T => document.querySelector(s) as T;
function setState(text: string, kind?: 'ok' | 'bad'): void {
  const s = $('#addr-state');
  s.textContent = text;
  s.className = 'u-help ap-state' + (kind ? ' u-' + kind : '');
}

describe('helpers', () => {
  it('shortens an address to its first and last characters', () => {
    expect(shortParts('DJXsBEi8eaVmyMj5ESvS66BxP1YUp6VPAF')).toEqual(['DJXsB', '6VPAF']);
    expect(shortParts('  DJXsBEi8eaVmyMj5ESvS66BxP1YUp6VPAF  ', 4)).toEqual(['DJXs', 'VPAF']);
    expect(shortParts('short')).toBeNull();
  });
  it('counts only near the limit', () => {
    expect(countText(10, 280, '{n} left').text).toBe('');
    expect(countText(230, 280, '{n} left')).toEqual({ text: '50 left', cls: 'is-near' });
    expect(countText(280, 280, '')).toEqual({ text: '0 left', cls: 'is-full' });
    expect(countText(50, 60, '{n} left').text).toBe('10 left');
    expect(countText(5, 0, '').text).toBe('');
  });
});

describe('fields', () => {
  beforeEach(() => page(ADDR_FIELD));

  it('shows a refusal calmly while typing and clearly after the field is left', async () => {
    const f = $('.fx-field');
    const i = $<HTMLInputElement>('#addr');
    i.value = 'DJXs';
    setState('Not finished yet.', 'bad');
    await tick();
    expect(f.classList.contains('is-bad')).toBe(true);
    expect(f.classList.contains('is-touched')).toBe(false);
    expect(i.hasAttribute('aria-invalid')).toBe(false);
    i.dispatchEvent(new Event('blur'));
    await tick();
    expect(f.classList.contains('is-touched')).toBe(true);
    expect(i.getAttribute('aria-invalid')).toBe('true');
  });

  it('a cleared secret is shown at once (empty field, refusal)', async () => {
    const i = $<HTMLInputElement>('#addr');
    i.value = '';
    setState('That looks like a private key, so we cleared it.', 'bad');
    await tick();
    expect($('.fx-field').classList.contains('is-touched')).toBe(true);
  });

  it('an accepted address gets the tick, the short form as text only, and the section is done', async () => {
    const i = $<HTMLInputElement>('#addr');
    i.value = 'DJXsBEi8eaVmyMj5ESvS66BxP1YUp6VPAF';
    setState('Looks good.', 'ok');
    await tick();
    const f = $('.fx-field');
    expect(f.classList.contains('is-ok')).toBe(true);
    expect(i.hasAttribute('aria-invalid')).toBe(false);
    const short = $('.fx-short');
    expect(short.getAttribute('aria-hidden')).toBe('true');
    expect(short.textContent).toBe('DJXsB…6VPAF');
    expect($('.fx-sec').classList.contains('is-done')).toBe(true);
    // the page's own message line is never changed by the kit
    expect($('#addr-state').textContent).toBe('Looks good.');
  });

  it('hostile text is shown as text, never as markup', async () => {
    const i = $<HTMLInputElement>('#addr');
    i.value = '<img src=x onerror=alert(1)>DJXsBEi8eaVmyMj5ESvS66<b>x</b>';
    setState('Looks good.', 'ok');
    await tick();
    expect(document.querySelector('.fx-short img, .fx-short script')).toBeNull();
    expect(document.querySelectorAll('.fx-short b').length).toBe(2);
  });

  it('hides Paste and Scan where the browser cannot do them', () => {
    expect($<HTMLButtonElement>('[data-fx-paste]').hidden).toBe(true); // jsdom has no clipboard.readText
    expect($<HTMLButtonElement>('[data-fx-scan]').hidden).toBe(true); // nor a BarcodeDetector
  });

  it('is safe to run twice', () => {
    enhanceForms(document);
    enhanceForms(document);
    const i = $<HTMLInputElement>('#addr');
    i.value = 'DJXsBEi8eaVmyMj5ESvS66BxP1YUp6VPAF';
    setState('Looks good.', 'ok');
    return tick().then(() => expect(document.querySelectorAll('.fx-short').length).toBe(1));
  });
});

describe('the gear counts what is set behind it', () => {
  it('counts sections changed from their first values, ignores page-filled ones', async () => {
    page(`<button id="gear" data-fx-badge-for="dlg" data-fx-badge-label="{n} set">More options</button>
      <dialog id="dlg">
        <div class="fx-msec"><input id="a" value="5"><input id="b" value="10"></div>
        <div class="fx-msec"><input type="checkbox" id="c"></div>
        <div class="fx-msec"><input id="d" data-fx-ignore></div>
        <div class="fx-msec"><span id="pic" data-fx-track></span></div>
      </dialog>`);
    const badge = $('#gear .fx-badge');
    expect(badge.hidden).toBe(true);
    $<HTMLInputElement>('#a').value = '6';
    $<HTMLInputElement>('#b').value = '11';
    $<HTMLInputElement>('#d').value = 'C';
    document.body.dispatchEvent(new Event('input', { bubbles: true }));
    await tick();
    expect(badge.hidden).toBe(false);
    expect(badge.firstChild?.textContent).toBe('1');
    $<HTMLInputElement>('#c').checked = true;
    $('#pic').append(document.createElement('img'));
    document.body.click();
    await tick();
    expect(badge.firstChild?.textContent).toBe('3');
    expect(badge.querySelector('.ap-sr')?.textContent).toBe(' 3 set');
  });
});

describe('counters and Form | Preview', () => {
  it('shows "left" only near maxlength', async () => {
    page(`<div class="fx-field"><label class="fx-lab" for="t">Title</label><div class="fx-control"><input id="t" maxlength="60" data-fx-count="{n} left"></div></div>`);
    const i = $<HTMLInputElement>('#t');
    const c = $('.fx-count');
    expect(c.textContent).toBe('');
    i.value = 'x'.repeat(55);
    i.dispatchEvent(new Event('input'));
    expect(c.textContent).toBe('5 left');
  });

  it('switches the view and the pressed state', () => {
    page(`<div class="fx-split" data-fx-view="form"><div class="fx-main"><div class="fx-tabs"><button data-fx-show="form">Form</button><button data-fx-show="preview">Preview</button></div></div><aside class="fx-preview"></aside></div>`);
    const [form, prev] = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-fx-show]')) as [HTMLButtonElement, HTMLButtonElement];
    expect(form.getAttribute('aria-pressed')).toBe('true');
    prev.click();
    expect($('.fx-split').getAttribute('data-fx-view')).toBe('preview');
    expect(prev.getAttribute('aria-pressed')).toBe('true');
    expect(form.getAttribute('aria-pressed')).toBe('false');
  });
});
