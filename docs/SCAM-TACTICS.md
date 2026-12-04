# Scam call tactics: a defender's view (Nov 22, 2026)

Research by a Claude Code subagent from primary sources (FCC, FTC, state AGs, industry reports). Defender level only: how calls reach us and what we can detect, not how to make them. Every fact has a source and date. Items older than 2024 are marked. Things we could not verify are marked "unverified".

## 1. Where illegal calls come from now
- Most traced calls start in the US now: calls traced to a foreign origin fell from about 50% in 2020 to under 10% in 2025. About 30 new providers appear in tracebacks every month, many claiming US addresses, some with stolen company identities. ([TransNexus summary of ITG briefing, Jan 21, 2026](https://transnexus.com/blog/2026/itg-traceback-observations-2025/))
- 2024 tracebacks: 3,606 tracebacks, 714 providers identified (275 new); about 7% involved a claimed compromised customer account. ([ITG filing in FCC TRACED Act report, Dec 2025](https://docs.fcc.gov/public/attachments/DA-25-1100A2.pdf))
- Foreign traffic still enters through US "gateway" providers. FCC 2026 cases: Voxbeam, $4.5M proposed fine for bank-impersonation calls from a Czech provider not in the Robocall Mitigation Database (60,873 calls from 2,812 caller IDs in 3 days) ([ABA, Apr 6, 2026](https://bankingjournal.aba.com/2026/04/aba-commends-fcc-enforcement-action-targeting-bank-impersonation-calls/)); RGTN, calls from Switzerland impersonating police, CBP, Amazon, Coinbase and Walmart, including a swatting call ([FCC, Aug 24, 2026](https://docs.fcc.gov/public/attachments/DOC-424283A1.txt)).
- Providers that do not answer tracebacks get removed from the FCC Robocall Mitigation Database (RMD), and other carriers must then block them: 185 and then over 1,200 removed in Aug 2025 ([FCC DA 25-694](https://docs.fcc.gov/public/attachments/DA-25-694A1.pdf), [Wiley](https://www.wiley.law/alert-FCC-Enforcement-Action-Removes-Over-1200-Providers-from-Robocall-Mitigation-Database)); 14 more on Sep 2, 2026 ([FCC](https://docs.fcc.gov/public/attachments/DOC-424692A1.txt)).
- 25 carriers carried 80% of the illegal calls in one ZipDX analysis (cited in [FCC 26-32, May 2026](https://docs.fcc.gov/public/attachments/FCC-26-32A1.txt)).
- State AG task force: warning letters to 37 providers (Aug 2025, [MN AG](https://ag.state.mn.us/Office/Communications/2025/08/07_Robocall-Roundup.asp)); investigations of large providers announced Dec 2025 ([NV AG](https://ag.nv.gov/News/PR/2025/Attorney_General_Ford_Begins_Phase_2_of_Operation_Robocall_Roundup,_Announces_Investigation_of_Major_Service_Providers_Inteliquent,_Bandwidth,_Lumen_and_Peerless/)). These are investigations, not findings.

## 2. How scammers get the numbers they show
- Renting real numbers from resellers and cycling through them is now central. The FCC Enforcement Bureau found most robocall investigations involve resold numbers; a March 2026 proposal would limit resale and asks about "number cycling" (proposal only). ([FCC 26-17, Mar 27, 2026](https://docs.fcc.gov/public/attachments/FCC-26-17A1.txt), [Mintz, Apr 15, 2026](https://www.mintz.com/insights-center/viewpoints/2026-04-15-fcc-proposes-new-numbering-policies-combat-illegal-robocalls))
- Scale: one North Carolina case, 17.3 million calls in a day through one provider, numbers rarely used more than twice; 49 AGs asked the FCC to ban number cycling. ([MN AG, Jul 14, 2026](https://ag.state.mn.us/Office/Communications/2026/07/14_Robocalls.asp))
- Spoofing still happens, sometimes even with "A" verification (hacked calling platforms, revoked certificates). ([TransNexus, Jan 2026](https://transnexus.com/blog/2026/itg-traceback-observations-2025/)) More than half of 12,900 calls spoofing 47 big banks, retailers and health providers carried A or B. ([ABA, Apr 2026](https://bankingjournal.aba.com/2026/04/aba-commends-fcc-enforcement-action-targeting-bank-impersonation-calls/))
- Neighbor spoofing (same area code and exchange as you) is small: about 3 to 6% of robocalls in a 66,606-line honeypot study, and campaigns rarely reused numbers. ([USENIX Security 2020, older than 2024](https://www.usenix.org/conference/usenixsecurity20/presentation/prasad))
- Know-your-customer rules are loose today; stricter ID checks are proposed (FCC 26-27, proposal only). ([Federal Register, May 26, 2026](https://www.federalregister.gov/documents/2026/05/26/2026-10407/enhancing-know-your-customer-requirements))

## 3. What caller ID verification (STIR/SHAKEN) does and does not tell us
- A = provider knows the customer and their right to the number; B = knows the customer only; C = no direct relationship (typical for gateway traffic).
- "A" does not mean safe: 89.4% of calls from the ten most prolific robocall providers were A-signed (TransUnion, cited in [FCC 26-32](https://docs.fcc.gov/public/attachments/FCC-26-32A1.txt)). Precedent for false A-signing: Lingo Telecom ([FCC 24-60, 2024](https://docs.fcc.gov/public/attachments/FCC-24-60A1.pdf)).
- Non-IP network hops strip or skip verification; no final rule closing that gap was found. ([Federal Register, Jun 16, 2025](https://www.federalregister.gov/documents/2025/06/16/2025-10998/call-authentication-trust-anchor))
- Only about 42% of phone companies have fully implemented the required technology (PIRG, via [ConsumerAffairs, 2026](https://www.consumeraffairs.com/news/robocall-scams-are-costing-consumers-more-in-2026-report-finds-102026.html)).
- Twilio passes `StirVerstat` only when identity headers are present ([Twilio](https://www.twilio.com/docs/voice/trusted-calling-with-shakenstir)). On AT&T forwarded calls it was blank in our real phone test (2026-12-03), so forwarded calls show "Not checked".

## 4. Signals Ghost Operator can use (ranked)
| # | Signal | How we get it | Strength |
|---|---|---|---|
| 1 | Crowd reports and bursts (one number, one area code and exchange, or one carrier, across many users) | Scam Exchange (Requirement 15) | Highest: beats number cycling |
| 2 | Caller ID rating failed, missing or C | Twilio `StirVerstat` | Adds risk; A never means safe |
| 3 | Spoof watch list: a call showing a bank, IRS, SSA, police, 911 or toll-free number | Owner-editable list plus news agent proposals | High for impersonation |
| 4 | Line type non-fixed VoIP plus carrier | [Twilio Lookup v2](https://www.twilio.com/docs/lookup/v2-api) (paid, cache it) | Medium |
| 5 | Invalid or unassigned number block | [NANPA CO-code files](https://nanpa.com/reports/co-code-reports/cocodes_assign) (free) | Medium |
| 6 | Recent FTC robocall complaints | [FTC DNC API](https://www.ftc.gov/node/27926) | Medium, unverified reports |
| 7 | Carrier named in FCC orders or removed from the RMD | RMD CSV diffs plus FCC orders | Weak (names do not map cleanly) |
| 8 | Neighbor match | String compare with owner's number | Mild |
| 9 | Short or silent calls | Our own call records | Medium (62% of honeypot calls had almost no audio, NCSU, older than 2024) |

None of these blocks on its own. The allow list and access codes always win.

## 5. Feeds a scam news agent can pull
- FTC consumer alerts RSS: https://consumer.ftc.gov/blog/gd-rss.xml (checked working Nov 22, 2026; parse dates leniently)
- FTC press releases RSS: https://www.ftc.gov/feeds/press-release.xml and https://www.ftc.gov/feeds/press-release-consumer-protection.xml ([list](https://www.ftc.gov/node/27287))
- FTC DNC complaints API: `https://api.ftc.gov/v0/dnc-complaints` (free api.data.gov key, 50 per page, weekday updates, data unverified) ([docs](https://www.ftc.gov/node/27926))
- FCC Robocall Mitigation Database CSV: https://fccprod.servicenowservices.com/rmd ([instructions](https://www.fcc.gov/files/rmd-instructions)); diff snapshots to see removals
- FCC enforcement orders: https://www.fcc.gov/enforcement/orders (the FCC RSS page returned 403 to our fetcher, unverified)
- NANPA CO-code files and annual reports ([2025 report](https://nanpa.com/sites/default/files/2026-03/2025_NANPA_AnnualReport_FINAL.pdf))
- No ITG feed and no shared state AG feed were found.

## 6. 2026 trends to watch
- Record losses: FTC about $16B in 2025, imposter scams $3.5B, government-imposter reports up 40% ([FTC, Jun 2026](https://ftc.gov/news-events/news/press-releases/2026/06/ftc-data-show-people-reported-losing-3-point-5-billion-imposter-scams-2025)); FBI IC3 $20.9B, with $893M AI-linked ([The Register, Apr 7, 2026](https://www.theregister.com/2026/04/07/cybercrime_losses_reach_alltime_high/)).
- AI voice clones in family-distress and "grandkid" calls (FTC alert Nov 18, 2026, via the RSS feed); 1 in 4 Americans got a deepfake voice call in a year, per a vendor survey ([Hiya, Mar 2, 2026](https://www.hiya.com/newsroom/press-releases/state-of-the-call-2026-ai-deepfake-voice-calls-hit-1-in-4-americans-as-consumers-say-scammers-are-beating-mobile-network-operators-2-to-1)).
- Government-impersonation complaints nearly doubled ([Route Fifty, Apr 2026](https://www.route-fifty.com/artificial-intelligence/2026/04/government-official-impersonation-scam-complaints-doubled-2025-fbi-report-shows/412669/)).
- Bank "fraud alert" callback scams ([FCC consumer alert, 2026, exact date unverified](https://docs.fcc.gov/public/attachments/DOC-423262A1.txt)).
- Spoofed calls to 911 and swatting (RGTN case above).

## 7. Not possible for us (carriers and regulators only)
Tracebacks and their results; the industry Do Not Originate list; blocking inside the phone network; signing calls or changing attestation; enforcing KYC or number-resale limits; real-time porting or number-age history; the full call path beyond what Twilio shows. Ghost Operator says so plainly and supports official reports with evidence packs instead.

## Not verified
- The industry Do Not Originate (DNO) list is distributed commercially, not published; its exact contents were not checked.
- The 2025 ITG figures come from a summary of an ITG briefing, not the ITG report itself.
- FCC RSS feeds and the PIRG 2026 page returned 403 to the fetcher.
