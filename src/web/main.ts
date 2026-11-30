// Landing page. Links to the judge simulator and the owner desk.
import './shared/switchboard.css';
import { masthead } from './shared/art.js';

const root = document.getElementById('app');
if (root) {
  root.className = 'page';
  root.innerHTML =
    masthead('The switchboard operator, resurrected') +
    '<section class="panel"><h2>Try it as a judge</h2>' +
    '<p>No phone and no login. Play a caller and watch the screening, the decision and the owner review card. Everything there is simulated.</p>' +
    '<p><a href="/simulator.html">Open the simulator</a></p></section>' +
    '<section class="panel"><h2>Owner desk</h2>' +
    '<p>Review links from your alerts open here. The dashboard needs your owner key.</p>' +
    '<p><a href="/owner.html">Open the owner desk</a></p></section>';
}
