---
inclusion: fileMatch
fileMatchPattern: "src/web/**"
---

# Haunted switchboard UI

- Look: a 1940s telephone switchboard at night. Brass jacks, cloth patch cords, small lamps above each jack, a headset hook. Deep green and brass on near-black, with a ghostly operator silhouette. All art made in code (CSS or SVG) or by us. No third-party logos, characters or copyrighted sounds or music.
- Every effect means something:
  - a lamp lights when a call is waiting on hold, and blinks faster as the 45 second limit nears
  - pressing Connect plugs a patch cord from the caller's jack into the owner's jack
  - Block pulls the cord and the lamp goes dark
  - a failed caller ID shows as a flickering, cracked lamp
- The review card reads top to bottom: caller ID verification, line type and carrier, caller name, number issued in, FTC complaints (unverified), what the caller said, suggested decision with reasons, then four big buttons.
- Readability first: body text 16 px or more, contrast 4.5:1 or better, nothing only in color, captions for any audio.
- `prefers-reduced-motion`: no flicker or cord animation, just state changes.
- Phone first: the owner card works one-handed at 375 px wide, and the four buttons are at least 48 px tall.
