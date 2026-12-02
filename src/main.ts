/**
 * Browser entry point. Vite loads this file, which paints Fieldline
 * into the empty #app element in index.html.
 */

import './style.css';
import { startApp } from './app';

const root = document.querySelector('#app');
if (!(root instanceof HTMLElement)) {
  throw new Error('Fieldline could not find the #app element.');
}
startApp(root);
