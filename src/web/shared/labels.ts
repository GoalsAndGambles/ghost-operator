// Plain words for decision names shown to people. Internal names such as hold_for_owner never reach the screen.
const WORDS: Readonly<Record<string, string>> = {
  connect: 'connect',
  voicemail: 'voicemail',
  callback: 'callback',
  block: 'block',
  decoy: 'decoy',
  hold_for_owner: 'hold for you',
};

export function plainAction(action: string): string {
  return WORDS[action] ?? action.split('_').join(' ');
}
