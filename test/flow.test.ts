// @vitest-environment jsdom
// AI1: Simple | Advanced (shared/form-flow.ts). Step logic, validity states, and the guided flow on a small form.
import { beforeEach, describe, expect, it } from 'vitest';
import {
  activeSteps, fieldState, FLOW_EN, Flow, initFlows, MODE_KEY, nextOf, prevOf, progressPct, readField, readMode, startAt, stepSkippable, stepValid, whenOk, writeMode,
} from '../shared/form-flow.js';
import { enhanceForms } from '../shared/form-kit.js';

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

describe('validity states', () => {
  it('reads the page: ok / bad from the message line; unjudged text counts once typed, except an address', () => {
    expect(fieldState({ value: '', mark: '' })).toBe('empty');
    expect(fieldState({ value: 'Riverside', mark: '' })).toBe('ok');
    expect(fieldState({ value: 'DJXs', mark: 'bad' })).toBe('bad');
    expect(fieldState({ value: 'DJXs', mark: '', strict: true })).toBe('idle');
    expect(fieldState({ value: 'DJXsBEi8', mark: 'ok', strict: true })).toBe('ok');
    // a refused secret was cleared: empty but bad once the page has judged it
    expect(fieldState({ value: '', mark: 'bad', judged: true })).toBe('bad');
    expect(fieldState({ value: '', mark: 'bad' })).toBe('empty');
    expect(fieldState({ value: '   ', mark: '' })).toBe('empty');
  });
  it('a step: required fields must be ok, optional ones only not bad; a choice needs a pick', () => {
    expect(stepValid({ optional: false, fields: [{ state: 'ok', optional: false }] })).toBe(true);
    expect(stepValid({ optional: false, fields: [{ state: 'idle', optional: false }] })).toBe(false);
    expect(stepValid({ optional: false, fields: [{ state: 'empty', optional: true }] })).toBe(true);
    expect(stepValid({ optional: true, fields: [{ state: 'empty', optional: false }] })).toBe(true);
    expect(stepValid({ optional: true, fields: [{ state: 'bad', optional: false }] })).toBe(false);
    expect(stepValid({ optional: false, fields: [], choice: null })).toBe(false);
    expect(stepValid({ optional: false, fields: [], choice: 'yes' })).toBe(true);
    expect(stepValid({ optional: false, fields: [], need: false })).toBe(false);
    expect(stepValid({ optional: false, fields: [], need: true })).toBe(true);
    expect(stepSkippable({ optional: true, fields: [{ state: 'empty', optional: false }] })).toBe(true);
    expect(stepSkippable({ optional: true, fields: [{ state: 'ok', optional: false }] })).toBe(false);
    expect(stepSkippable({ optional: false, fields: [{ state: 'empty', optional: false }] })).toBe(false);
  });
});

describe('step logic', () => {
  it('conditional steps count until the choice says otherwise', () => {
    expect(whenOk(null, {})).toBe(true);
    expect(whenOk('goal=yes', { goal: null })).toBe(true);
    expect(whenOk('goal=yes', { goal: 'yes' })).toBe(true);
    expect(whenOk('goal=yes', { goal: 'no' })).toBe(false);
    const whens = [null, null, null, 'goal=yes'];
    expect(activeSteps(whens, { goal: null })).toEqual([0, 1, 2, 3]);
    expect(activeSteps(whens, { goal: 'no' })).toEqual([0, 1, 2]);
  });
  it('moves forward and back over the steps in use', () => {
    const a = [0, 1, 3];
    expect(nextOf(0, a)).toBe(1);
    expect(nextOf(1, a)).toBe(3);
    expect(nextOf(3, a)).toBe(-1);
    expect(prevOf(3, a)).toBe(1);
    expect(prevOf(0, a)).toBe(-1);
  });
  it('starts at the saved step but never past the first unanswered one', () => {
    const a = [0, 1, 2, 3];
    expect(startAt(2, a, (i) => i < 3)).toBe(2);
    expect(startAt(3, a, (i) => i < 1)).toBe(1);
    expect(startAt(9, a, () => true)).toBe(0);
    expect(startAt(0, [], () => true)).toBe(-1);
  });
  it('the green bar fills step by step and is full at the finish', () => {
    expect(progressPct(0, 4, false, false)).toBe(0);
    expect(progressPct(0, 4, true, false)).toBe(20);
    expect(progressPct(3, 4, true, false)).toBe(80);
    expect(progressPct(1, 4, false, true)).toBe(100);
  });
  it('the mode is shared on the device, Simple by default, and survives blocked storage', () => {
    const m = new Map<string, string>();
    const st = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    expect(readMode(st)).toBe('simple');
    writeMode(st, 'advanced');
    expect(m.get(MODE_KEY)).toBe('advanced');
    expect(readMode(st)).toBe('advanced');
    const broken = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
    expect(readMode(broken)).toBe('simple');
    expect(() => writeMode(broken, 'simple')).not.toThrow();
    expect(readMode(null)).toBe('simple');
  });
});

/* A small maker: name, address (judged by "the page"), a goal choice and an amount with a currency, one setting in a
   "More options" dialog, a Create button and a result panel. */
const FORM = `
<main class="ui" data-fx-flow="t" data-fx-go="create" data-fx-done="result" data-fx-inline="adv" data-fx-doge="d.webp">
 <div data-fx-modebar></div>
 <section class="u-card fx-card">
  <div class="fx-field" data-fx-step data-fx-ask="Name?" data-fx-yay="Nice."><label class="fx-lab" for="name">Name</label><div class="fx-control"><input id="name"></div><p class="u-help ap-state" id="name-state">Heading</p></div>
  <div class="fx-field" data-fx-addr data-fx-step data-fx-ask="Address?"><label class="fx-lab" for="addr">Address</label><div class="fx-control"><input id="addr"></div><p class="u-help ap-state" id="addr-state">Starts with D</p></div>
  <div data-fx-step data-fx-ask="Goal?"><div class="fx-cards" data-fx-choice="goal" data-fx-derive="goal"><button data-fx-pick="yes">Yes</button><button data-fx-pick="no" data-fx-clear="goal">No</button></div></div>
  <div class="fx-field" data-fx-optional data-fx-step data-fx-required data-fx-when="goal=yes" data-fx-ask="How much?"><label class="fx-lab" for="goal">Goal</label><div class="fx-control"><input id="goal"><select id="unit" data-fx-chips><option>DOGE</option><option>USD</option></select></div><p class="u-help ap-state" id="goal-state"></p></div>
  <div class="fx-sec fx-more" data-fx-more="adv"><div class="fx-more-in"></div></div>
  <div class="fx-actions"><button id="create" disabled>Create page</button><button id="gear" data-fx-badge-for="adv">More options</button></div>
 </section>
 <section id="result" hidden><h2>Ready</h2></section>
 <dialog id="adv"><div class="m-body"><div class="fx-msec"><h4>Thanks</h4><div class="fx-field"><label class="fx-lab" for="thanks">Thanks</label><div class="fx-control"><input id="thanks"></div></div></div></div></dialog>
</main>`;

let made = 0;
function mount(): Flow {
  localStorage.clear();
  sessionStorage.clear();
  document.body.innerHTML = FORM;
  made = 0;
  const $ = (id: string) => document.getElementById(id) as HTMLInputElement;
  // "the page": judges the address and the goal, enables Create, shows the result on Create
  const judge = (): void => {
    const a = $('addr').value.trim();
    const s = $('addr-state');
    s.className = 'u-help ap-state' + (!a ? '' : /^D[1-9A-HJ-NP-Za-km-z]{25,33}$/.test(a) ? ' u-ok' : ' u-bad');
    const g = $('goal').value.trim();
    $('goal-state').className = 'u-help ap-state' + (!g ? '' : /^\d+$/.test(g) ? ' u-ok' : ' u-bad');
    ($('create') as unknown as HTMLButtonElement).disabled = !($('name').value.trim() && s.classList.contains('u-ok') && !$('goal-state').classList.contains('u-bad'));
  };
  for (const id of ['name', 'addr', 'goal', 'unit']) $(id).addEventListener('input', judge);
  $('create').addEventListener('click', () => {
    made++;
    $('result').hidden = false;
  });
  const [f] = initFlows();
  enhanceForms();
  return f as Flow;
}
const type = (id: string, v: string): void => {
  const i = document.getElementById(id) as HTMLInputElement;
  i.value = v;
  i.dispatchEvent(new Event('input', { bubbles: true }));
};
const cur = (): string => document.querySelector('.fx-g-cur')?.getAttribute('data-fx-ask') ?? '';
const next = () => (document.querySelector('.fx-g-next') as HTMLButtonElement);

describe('the guided flow on a page', () => {
  beforeEach(() => void mount());

  it('defaults to Simple with a switch, a green bar with a count, Doge and one question', async () => {
    await tick();
    const root = document.querySelector('main') as HTMLElement;
    expect(root.getAttribute('data-fx-mode')).toBe('simple');
    const radios = Array.from(document.querySelectorAll('.fx-mode [role=radio]'));
    expect(radios.map((r) => r.textContent)).toEqual([FLOW_EN.simple, FLOW_EN.advanced]);
    expect(radios[0]?.getAttribute('aria-checked')).toBe('true');
    expect(cur()).toBe('Name?');
    expect(document.querySelector('.fx-g-say')?.textContent).toBe('Name?');
    const bar = document.querySelector('[role=progressbar]') as HTMLElement;
    expect(bar.getAttribute('aria-valuetext')).toBe('Step 1 of 4');
    expect(document.querySelector('.fx-g-count')?.textContent).toBe('1 of 4');
    expect(next().disabled).toBe(true);
    // the other questions and the page's own buttons are out of the way
    expect(document.querySelector('.fx-actions')?.classList.contains('fx-g-off')).toBe(true);
    expect((document.querySelector('[data-fx-ask="Address?"]') as HTMLElement).classList.contains('fx-g-off')).toBe(true);
  });

  it('a valid answer: green check (with words for screen readers), Doge reacts, Next opens', async () => {
    type('name', 'Riverside');
    await tick();
    const f = document.querySelector('[data-fx-ask="Name?"]') as HTMLElement;
    expect(f.classList.contains('is-ok')).toBe(true);
    expect(f.querySelector('.fx-mark')).not.toBeNull();
    const ids = (document.getElementById('name') as HTMLElement).getAttribute('aria-describedby') ?? '';
    const note = ids.split(' ').map((i) => document.getElementById(i)).find((n) => n?.classList.contains('fx-oknote'));
    expect(note?.textContent).toBe(FLOW_EN.ok);
    expect(document.querySelector('.fx-g-say')?.textContent).toBe('Nice.');
    expect(next().disabled).toBe(false);
  });

  it('an address the page refuses stays calm while typing; Enter does not move on', async () => {
    type('name', 'Riverside');
    await tick();
    next().click();
    await tick();
    expect(cur()).toBe('Address?');
    type('addr', 'Dxx');
    await tick();
    const f = document.querySelector('[data-fx-ask="Address?"]') as HTMLElement;
    expect(f.classList.contains('is-bad')).toBe(true);
    expect(f.classList.contains('is-touched')).toBe(false);
    expect(document.getElementById('addr')?.hasAttribute('aria-invalid')).toBe(false);
    document.getElementById('addr')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await tick(5);
    expect(cur()).toBe('Address?');
  });

  it('walks to the end by Enter and choices, presses Create once, then shows the finish', async () => {
    const enter = (id: string): void => void document.getElementById(id)?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    type('name', 'Riverside');
    await tick();
    enter('name');
    await tick(5);
    type('addr', 'DJXsBEi8eaVmyMj5ESvS66BxP1YUp6VPAF');
    await tick();
    enter('addr');
    await tick(5);
    expect(cur()).toBe('Goal?');
    (document.querySelector('[data-fx-pick=yes]') as HTMLButtonElement).click();
    await tick(300);
    expect(cur()).toBe('How much?');
    expect(document.querySelector('.fx-g-count')?.textContent).toBe('4 of 4');
    // currency as chips, kept in step with the select
    const usd = Array.from(document.querySelectorAll('.fx-chip')).find((c) => c.textContent === 'USD') as HTMLButtonElement;
    usd.click();
    expect((document.getElementById('unit') as HTMLSelectElement).value).toBe('USD');
    expect(usd.getAttribute('aria-checked')).toBe('true');
    type('goal', '500');
    await tick();
    expect(next().textContent).toBe('Create page');
    next().click();
    await tick(5);
    expect(made).toBe(1);
    const root = document.querySelector('main') as HTMLElement;
    expect(root.getAttribute('data-fx-state')).toBe('done');
    expect((document.querySelector('[role=progressbar]') as HTMLElement).getAttribute('aria-valuetext')).toBe(FLOW_EN.ready);
    expect(document.querySelector('#result .fx-g-end')).not.toBeNull();
  });

  it('No goal clears the amount and drops its step', async () => {
    type('goal', '50');
    (document.querySelector('[data-fx-pick=no]') as HTMLButtonElement).click();
    await tick();
    expect((document.getElementById('goal') as HTMLInputElement).value).toBe('');
    expect(document.querySelector('.fx-g-count')?.textContent?.endsWith('of 3')).toBe(true);
  });

  it('Advanced shows every setting on the page (the dialog sections inline, no gear); switching keeps the answers', async () => {
    type('name', 'Riverside');
    type('thanks', 'Thank you');
    const root = document.querySelector('main') as HTMLElement;
    (document.querySelectorAll('.fx-mode [role=radio]')[1] as HTMLButtonElement).click();
    await tick();
    expect(root.getAttribute('data-fx-mode')).toBe('advanced');
    expect(localStorage.getItem(MODE_KEY)).toBe('advanced');
    expect(document.querySelector('.fx-more #thanks')).not.toBeNull();
    expect(document.getElementById('gear')?.classList.contains('fx-g-gearoff')).toBe(true);
    expect(document.querySelectorAll('.fx-g-off').length).toBe(0);
    expect((document.getElementById('name') as HTMLInputElement).value).toBe('Riverside');
    expect((document.getElementById('thanks') as HTMLInputElement).value).toBe('Thank you');
    // whatever still opens the old dialog now lands on the inline settings in Advanced
    (document.querySelectorAll('.fx-mode [role=radio]')[0] as HTMLButtonElement).click();
    await tick();
    expect(root.getAttribute('data-fx-mode')).toBe('simple');
    (document.getElementById('adv') as HTMLDialogElement).showModal();
    await tick();
    expect(root.getAttribute('data-fx-mode')).toBe('advanced');
  });

  it('the switch works with the arrow keys', async () => {
    const [s, a] = Array.from(document.querySelectorAll<HTMLButtonElement>('.fx-mode [role=radio]'));
    s?.focus();
    s?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await tick();
    expect(a?.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(a);
  });

  it('after a reload it opens in the mode last used, at the step reached (not past an empty answer)', async () => {
    type('name', 'Riverside');
    await tick();
    next().click();
    await tick();
    expect(sessionStorage.getItem('dogejs.forms.step.t')).toBe('1');
    // a reload where the browser kept the answers
    const keep = (document.getElementById('name') as HTMLInputElement).value;
    document.body.innerHTML = FORM;
    (document.getElementById('name') as HTMLInputElement).value = keep;
    initFlows();
    await tick();
    expect(cur()).toBe('Address?');
    // and one where it did not
    document.body.innerHTML = FORM;
    initFlows();
    await tick();
    expect(cur()).toBe('Name?');
  });

  it('the page filling the form itself (Edit from My pages) starts again at question one with the answers', async () => {
    type('name', 'Riverside');
    type('addr', 'DJXsBEi8eaVmyMj5ESvS66BxP1YUp6VPAF');
    type('goal', '7');
    (document.getElementById('result') as HTMLElement).hidden = false; // shown by the page, not by Create
    await tick(5);
    const root = document.querySelector('main') as HTMLElement;
    expect(root.getAttribute('data-fx-state')).toBe('steps');
    expect(cur()).toBe('Name?');
    // the goal choice follows the saved data
    expect(document.querySelector('[data-fx-pick=yes]')?.getAttribute('aria-checked')).toBe('true');
  });

  it('readField: selects and numbers count when set; a disabled field is empty', () => {
    const d = document.createElement('div');
    d.innerHTML = '<div class="fx-field" id="a"><div class="fx-control"><select><option value="x">x</option></select></div></div><div class="fx-field" id="b"><div class="fx-control"><input value="3" type="number"></div></div><div class="fx-field" id="c"><div class="fx-control"><input value="3" disabled></div></div>';
    document.body.append(d);
    expect(readField(document.getElementById('a') as HTMLElement)).toBe('ok');
    expect(readField(document.getElementById('b') as HTMLElement)).toBe('ok');
    expect(readField(document.getElementById('c') as HTMLElement)).toBe('empty');
  });
});
