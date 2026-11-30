// Friendly 404 page. It says what happened and where to go next.
import './shared/switchboard.css';
import { operatorSvg } from './shared/art.js';

const root = document.getElementById('app');
if (root) {
  root.className = 'page home';
  root.innerHTML =
    '<header class="hero">' +
    operatorSvg.replace('class="operator"', 'class="operator hero-ghost ghost-float"') +
    '<h1>Wrong number</h1>' +
    '<p class="promise">I plugged in every jack I have and nobody is on this line. The page you wanted is not here, or it moved.</p>' +
    '</header>' +
    '<p class="play-wrap"><a class="big-play" href="/">Back to the switchboard</a></p>' +
    '<nav class="small-links" aria-label="Pages that do exist">' +
    '<a href="/simulator.html">Play a caller</a>' +
    '<a href="/owner.html">Owner desk</a>' +
    '<a href="/setup.html">Setup</a>' +
    '</nav>';
}
