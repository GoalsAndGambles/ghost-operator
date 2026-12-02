// Landing page: one screen that says what the product does and starts a hard
// scam call in the simulator with one tap. Presentation only.
import './shared/switchboard.css';
import { operatorSvg, lampLabel } from './shared/art.js';

const PLAY_HREF = '/simulator.html?play=hard-scam';

const root = document.getElementById('app');
if (root) {
  root.className = 'page home';
  root.innerHTML =
    '<header class="hero">' +
    operatorSvg.replace('class="operator"', 'class="operator hero-ghost ghost-float"') +
    '<p class="hero-say">&ldquo;Number, please?&rdquo;</p>' +
    '<h1>Ghost Operator</h1>' +
    '<p class="promise">An AI gatekeeper for your real phone number. Every contact rings normally. Every unknown caller is screened before the phone rings.</p>' +
    '</header>' +
    '<ul class="lamps" aria-label="What it does">' +
    '<li class="lamp-card"><p class="lamp-title">' + lampLabel('lamp-steady', 'Protect') + '</p><p>Unknown callers are screened and held while you decide.</p></li>' +
    '<li class="lamp-card"><p class="lamp-title">' + lampLabel('lamp-steady', 'Confuse') + '</p><p>On high-confidence scam calls only, a decoy keeps the scammer talking.</p></li>' +
    '<li class="lamp-card"><p class="lamp-title">' + lampLabel('lamp-steady', 'Report') + '</p><p>A report is ready, tap to file.</p></li>' +
    '</ul>' +
    '<p class="play-wrap"><a class="big-play" href="' + PLAY_HREF + '">Play a scam call</a></p>' +
    '<p class="play-wrap second-action"><a class="big-play second" href="/pitch.html">Watch the 2 minute pitch</a></p>' +
    '<p class="note center">No phone, no login. Everything in the demo is simulated.</p>' +
    '<nav class="small-links" aria-label="More pages">' +
    '<a href="/simulator.html">Pick another caller</a>' +
    '<a href="/simulator.html?play=voice-clone">Cloned family voice</a>' +
    '<a href="/practice.html">Spot the scam practice</a>' +
    '<a href="/owner.html?demo=1">Owner desk with demo data</a>' +
    '<a href="/owner.html">Owner desk</a>' +
    '<a href="/setup.html">Setup</a>' +
    '<a href="/privacy.html">Privacy</a>' +
    '</nav>';
}
