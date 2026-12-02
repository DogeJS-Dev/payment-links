// /forms.js: the maker form kit for every app page that uses the fx- classes in apps.css (see shared/form-kit.ts),
// and the Simple | Advanced modes for pages marked with data-fx-flow (see shared/form-flow.ts).
import { enhanceForms, toast } from '../shared/form-kit.js';
import { initFlows } from '../shared/form-flow.js';

function start(): void {
  // the flow first: it moves "More options" into the form, so the kit then sees every field where it lives
  const flows = initFlows();
  enhanceForms();
  for (const f of flows) f.refresh();
}
(globalThis as unknown as { DogeForms: unknown }).DogeForms = { enhance: enhanceForms, toast, flows: () => initFlows() };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();
