// Both environments read the same script. Only run the setup for this side.
import { header } from './page.js';
import { start } from './main.js';
import { work } from './worker.js';

if (typeof document === 'undefined') work();
else {
  header();
  start(document.currentScript.text);
}
