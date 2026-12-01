// /forms.js: the maker form kit for every app page that uses the fx- classes in apps.css (see shared/form-kit.ts).
import { enhanceForms, toast } from '../shared/form-kit.js';

(globalThis as unknown as { DogeForms: unknown }).DogeForms = { enhance: enhanceForms, toast };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => enhanceForms());
else enhanceForms();
