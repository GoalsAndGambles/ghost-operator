---
inclusion: fileMatch
fileMatchPattern: "src/web/**"
---

# Ghost Operator UI (senior first, light)

- Who it is for: an older owner on a phone, often with weaker eyesight, plus a family helper. If a 75 year old cannot read it at arm's length and know what to tap next, it is wrong.
- One look on every page: the light theme of the simple desk (`docs/design/mockup-simple-home.png`). Page background #f4f8ff, white cards with soft shadows and 16 to 20 px rounded corners, navy text #14233f, the colored rounded icon badges from `src/web/shared/theme.css`, the friendly ghost with the headset. No dark or near-black page anywhere, no gold text on dark, no serif fonts. One font stack: system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif.
- The switchboard lives on as small touches, never as the page: a lamp dot that lights when someone is waiting, the "Number, please?" line, the ghost guide lines. Effects still mean something (a lamp lit for a held call, dark after a block, a cracked lamp for failed caller ID).
- Sizes: body text 18 px or more (20 px in the simple desk and call screen), headings 28 px or more, buttons and tiles 56 px tall or more, 12 px or more between tap targets. Contrast 7:1 for body text where we can, never under 4.5:1. Nothing told only by color: every verdict has a word and an icon.
- Answer first, details on request: every result screen shows the verdict, one short line of why, and the one next step in the first phone screen (390 x 844) without scrolling. Longer text sits behind "See the details". No page should need more than about 2 phone screens of scrolling before the user reaches what they came for.
- Lists are short rows, not paragraphs: icon, who, verdict chip, plain time ("Today 3:24 AM", "Yesterday"), one line of why. Tap a row for the full card. Never show raw timestamps like 2026-12-04 03:24.
- Plain words: "Blocked", "Rang through", "Sent to voicemail", "Held for you". No jargon on the senior views.
- `prefers-reduced-motion`: no flicker or animation, just state changes.
- Phone first: everything works one-handed at 375 px wide, with a bottom bar on the desk.
