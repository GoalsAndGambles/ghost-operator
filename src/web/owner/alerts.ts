// "Turn on call alerts" (task 6.5). Asks for notification permission, subscribes
// this browser to web push and saves the subscription on the server behind the
// owner key. The owner key is the one the dashboard keeps in sessionStorage.

const KEY_NAME = 'ghost-owner-key';

export function base64UrlToBytes(value: string): Uint8Array {
  const pad = '='.repeat((4 - (value.length % 4)) % 4);
  const raw = atob((value + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

async function ownerCall(path: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'x-owner-key': sessionStorage.getItem(KEY_NAME) ?? '', 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}

export function mountAlertsButton(host: HTMLElement): void {
  host.innerHTML =
    '<h2>Call alerts</h2>' +
    '<p class="note">Get a notification on this device when an unknown caller is on hold. Tap it to open the review card.</p>' +
    '<p><button type="button" class="small primary" id="alerts-on">Turn on call alerts</button></p>' +
    '<p id="alerts-status" role="status" aria-live="polite"></p>';
  const button = host.querySelector<HTMLButtonElement>('#alerts-on');
  const status = host.querySelector<HTMLElement>('#alerts-status');
  if (!button || !status) return;
  const say = (text: string): void => {
    status.textContent = text;
  };

  button.addEventListener('click', () => {
    void (async () => {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
        say('This browser cannot receive push alerts. Email alerts still work if they are set up.');
        return;
      }
      if ((sessionStorage.getItem(KEY_NAME) ?? '') === '') {
        say('Open the dashboard with your owner key first, then turn on alerts.');
        return;
      }
      button.disabled = true;
      try {
        const cfg = await ownerCall('/api/owner/push/config');
        if (cfg.status !== 200) {
          say(String(cfg.json['error'] ?? 'Could not check the alert settings. Check the owner key.'));
          return;
        }
        if (cfg.json['enabled'] !== true || typeof cfg.json['publicKey'] !== 'string') {
          say('Push alerts are not set up on the server. The README Phone variables paragraph says how.');
          return;
        }
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') {
          say('Notifications are blocked for this site. Allow them in the browser settings and try again.');
          return;
        }
        const registration = await navigator.serviceWorker.register('/sw.js');
        await navigator.serviceWorker.ready;
        const existing = await registration.pushManager.getSubscription();
        const subscription =
          existing ??
          (await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: base64UrlToBytes(cfg.json['publicKey']) as BufferSource,
          }));
        const saved = await ownerCall('/api/owner/push/subscribe', { subscription: subscription.toJSON() });
        if (saved.status === 200) say('Call alerts are on for this device.');
        else say(String(saved.json['error'] ?? 'Could not save this device for alerts.'));
      } catch {
        say('Could not turn on alerts in this browser.');
      } finally {
        button.disabled = false;
      }
    })();
  });
}
