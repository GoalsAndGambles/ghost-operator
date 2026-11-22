# Voice bot check: research (Nov 22, 2026)

Research by a Claude Code subagent. Defender level only. Every fact has a source; [UNVERIFIED] means seen only in a secondary source or vendor claim; [PRE-2024] marks older work.

## The idea, Cloudflare style
Cloudflare Turnstile runs quiet background checks first, scores risk, and shows a challenge only when it is unsure ([docs](https://developers.cloudflare.com/turnstile/), [blog, 2022, PRE-2024](https://blog.cloudflare.com/turnstile-private-captcha-alternative/)). Ghost Operator does the same on a call: quiet signals first (number reputation, caller ID rating, answer timing, grounded answers, audio score), a short challenge only in the uncertain middle band, and voicemail as the fallback. Never a silent drop.

## 1. Timing between answers
- Humans: response gaps are short and very variable, with a median around +100 ms, a mean around +208 ms, and frequent overlaps ([Stivers et al., PNAS 2009, PRE-2024](https://pmc.ncbi.nlm.nih.gov/articles/PMC2705608)).
- Common AI voice agents (speech to text, then an LLM, then text to speech) target about 0.9 to 1.4 s per turn ([Twilio, Nov 17, 2025](https://www.twilio.com/en-us/blog/developers/best-practices/guide-core-latency-ai-voice-agents)); vendor medians 680 to 850 ms ([Telnyx, 2025, UNVERIFIED](https://telnyx.com/resources/voice-ai-latency-benchmark)).
- Newer full-duplex speech models answer in about 0.2 to 0.3 s and can match human timing ([Moshi, Oct 2024](https://arxiv.org/abs/2410.00037); [Full-Duplex-Bench, 2025](https://arxiv.org/html/2503.04721v3)). They almost never make "mm-hm" sounds (backchannel rate near zero, same source).
- So: a gap that stays almost the same (about 0.7 to 1.5 s) on every answer, with no overlaps and no "mm-hm", is bot-like. Fast timing does not prove a human.

## 2. What we ask and how they answer
- People cannot tell clones by ear: 58% of voice clones were judged human ([PLOS One, Sep 2025](https://pmc.ncbi.nlm.nih.gov/articles/PMC12459763/)).
- Bots now pass: "repeat this word or number", simple math, "are you a robot?".
- Bots are weaker on questions tied to this exact call ("which of the two words I said was a color?", "what day did I say the owner is back?") and on coherent answers about who they are calling and why. Unmeasured; we will measure it ourselves.
- Vocal tasks (whisper, hum, cup your mouth) catch voice converters well in research (best challenges AUC 86.7% vs 56% with none, [arXiv 2402.18085, Feb 2024](https://arxiv.org/html/2402.18085v1); [D-CAPTCHA, 2023, PRE-2024](https://arxiv.org/abs/2301.03064)) but are hard for disabled and elderly callers. Last resort only, with a keypad or voicemail option.
- Classic audio CAPTCHAs are already beaten by AI about 42 to 50% of the time ([arXiv 2601.08516, 2026](https://arxiv.org/pdf/2601.08516)).

## 3. Fake voice detection on phone audio
- State of the art still struggles: ASVspoof 5 baseline EER about 29%, and phone codecs are among the hardest conditions ([ASVspoof 5, 2024 to 2026](https://arxiv.org/html/2601.03944)).
- Open-source models (about 300M parameters, trained on 16 kHz audio): [XLS-R + SLS](https://github.com/QiShanZhang/SLSforASVspoof-2021-DF), [wav2vec2 + AASIST](https://github.com/TakHemlata/SSL_Anti-spoofing), [AASIST (MIT)](https://github.com/clovaai/aasist). Twilio audio is 8 kHz, so expect worse results without fine-tuning. Too heavy for this 7.9 GB PC during the contest.
- Hosted: Reality Defender has a free tier of 50 audio scans a month ([announcement](https://www.prnewswire.com/news-releases/reality-defender-launches-public-api-and-free-tier-to-bring-enterprise-grade-deepfake-detection-to-every-developer-302517503.html)); Pindrop is enterprise sales; Hiya has no public developer API found.
- A real person using a text-to-speech device is correctly "synthetic". The detector answers "is this audio synthetic", not "is this a scammer".

## 4. Voice translators
- No study found that detects a live translator on a call. Speech-to-speech translators lag several seconds (about 4 s start, 6 s end, [SimulMEGA, 2025](https://arxiv.org/pdf/2509.01200)); some apps announce themselves ([Pixel Live Translate](https://support.google.com/pixelphone/answer/16477051)). Voice changers add under 100 ms and cannot be spotted by timing.
- A legitimate non-English speaker using a translator looks the same. Never block on this.

## 5. People we must never shut out
- Relay calls for deaf callers (711, TRS): relay operators must not refuse calls and must stay on the line ([47 CFR 64.604](https://www.law.cornell.edu/cfr/text/47/64.604)). Relay calls sound bot-like (operator or synthetic voice, typing delays, "this is a relay call").
- People using text-to-speech or AAC devices; the FCC proposed exempting them from AI-voice rules ([Federal Register, Sep 10, 2024](https://www.govinfo.gov/content/pkg/FR-2024-09-10/html/2024-19028.htm)); final status unverified.
- People who stutter (61% of voice assistant users who stutter get cut off, [Apple research](https://machinelearning.apple.com/research/speech-recognition)), elderly callers, people with accents, translator users.
- 911 and 911 call centers: providers may not block emergency calls ([47 CFR 64.1200(k)(5)](https://www.govinfo.gov/content/pkg/FR-2020-09-14/html/2020-17268.htm)).
- FCC 2024 ruling: AI voices in robocalls are "artificial" under the TCPA and need consent ([FCC 24-17](https://docs.fcc.gov/public/attachments/FCC-24-17A4.pdf)). It governs callers, not screeners, but it backs the "bot calls need consent" story.

## 6. What Twilio gives us
- `<Gather input="speech">`: `SpeechResult`, optional `Confidence`, `partialResultCallback` partial results we can timestamp; coarse timing, no per-word times ([docs](https://www.twilio.com/docs/voice/twiml/gather)).
- Media Streams: raw 8 kHz audio in 20 ms frames over a WebSocket, best for precise gaps, overlaps and an audio score ([docs](https://www.twilio.com/docs/voice/media-streams/websocket-messages)).
- Answering machine detection works only on outbound calls ([docs](https://www.twilio.com/docs/voice/answering-machine-detection)); its idea (first-utterance length, talking without waiting) transfers.

## Signals to build (ranked)
1. Number reputation and caller ID rating (already Requirements 2, 15, 18).
2. Grounded answers: code checks that the answers name the owner or a real reason and fit this call (Gather text).
3. Repeat scripts: the same number, or many numbers, giving word-for-word identical answers (crowd data).
4. Answer timing: near-constant gaps with no overlaps and no "mm-hm" across 2 to 3 answers (Gather partials first, Media Streams later).
5. Talk-over probe: whether the caller talks over a longer prompt and recovers sensibly.
6. Audio score from a hosted detector on 4 to 8 s of audio, only after an eval proves it beats the baseline (rule 3), and only with disclosure.
7. Translator hints: long, steady multi-second lag, translator announcements. Voicemail, never block.

## Never do
- Never block or hang up on "sounds synthetic", slow, accented, stuttering or long-paused speech alone. Fallback is voicemail plus a flag to the owner.
- Never challenge or block 911 or 911 centers, 711 or relay service numbers, or calls that announce they are relay calls.
- Never require a spoken-only or vocal-trick challenge without a keypad or voicemail option.
- Never present the bot verdict as certain; show a score with reasons and keep logs for appeal.
- Never send caller audio to an outside detector without the recording notice and a consent check.
- Never tell the caller "you are a bot" or play tricks back at them.
- Measure false positives on a test set that includes relay, text-to-speech, translator, stutter and elderly callers before turning any of this on.
