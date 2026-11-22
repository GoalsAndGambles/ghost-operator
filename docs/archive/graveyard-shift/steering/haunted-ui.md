---
inclusion: fileMatch
fileMatchPattern: "src/web/**"
---

# Haunted answering machine UI

Applies when working on the web pages.

- Look: a 1980s answering machine on a dark desk at midnight. Two cassette reels, a red "new messages" LED, a green VU meter, chunky labeled buttons (PLAY, REWIND, ANSWER). Moonlight blue and sodium orange on near-black. All art drawn in code (CSS or SVG) or made by us. No third-party logos, characters or copyrighted sounds.
- Every effect means something:
  - reels spin while the machine listens; they slow when it speaks
  - VU meter follows the caller's microphone level
  - red LED blinks when there are unheard tapes
  - an emergency call makes the screen flicker once and the LED go solid red
- Readability first: body text at least 16 px, contrast at least 4.5:1, nothing important only in color, captions for every spoken line.
- Respect `prefers-reduced-motion`: no flicker or spin, just state changes.
- Phone first: the caller page must work one-handed at 375 px wide.
- Sounds (tape click, beep) are generated in code with the Web Audio API and are optional with a visible mute button.
