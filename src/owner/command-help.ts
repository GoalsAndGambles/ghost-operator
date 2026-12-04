// The plain words about owner text commands (Requirement 41.13). One copy, used by the help page and by the HELP email.
// Nothing here names a family phrase, a reference value or a code.

export const TEXT_COMMANDS_TITLE = 'Text commands';

export const TEXT_COMMANDS_HELP: readonly string[] = [
  'Text commands let you act on an alert without opening the desk. From your own phone, text the command and the reference shown in the alert to your Ghost Operator number.',
  'BLOCK {REF} blocks the number. ALLOW {REF} lets the number ring through next time.',
  'VOICEMAIL {REF} and CONNECT {REF} work only while the caller is still waiting.',
  'CODE {REF} makes an access code that works for 1 day. Add 1h for 1 hour, and ONCE for a single use. The code is sent to your email only, never by text.',
  'HELP lists these commands.',
  'The answer comes by email, because this line does not send texts yet.',
  'A reference works for 15 minutes. Your phone number alone is not enough, because anyone can fake a number on a text. A command without a live reference does nothing. At most 10 commands an hour.',
];
