# Update and patch attacks: plan (Nov 22, 2026)

Research by a Claude Code subagent. Every fact has a source; [not re-verified] and [pre-2024] mark weaker items. No legal advice.

## Bottom line
Tony's worry is right: attackers build exploits from public patches within days, and they take over update channels. His idea (fake public updates, real updates in private) would not stop them and would hurt us:
- Attackers diff the real shipped code (npm tarballs, APKs, live behavior), not changelogs, so fake notes do not slow them.
- "Private" updates still ship to users, so the real code becomes public the moment it ships.
- Fake releases mislead customers (the FTC treated misleading security-update messages as deceptive in the 2015 Oracle Java case, [FTC](https://www.ftc.gov/news-events/news/press-releases/2015/12/oracle-agrees-settle-ftc-charges-it-deceived-consumers-about-java), [pre-2024]), break app store rules on accurate metadata ([Apple 2.3](https://developer.apple.com/app-store/review/guidelines/)), and break the Kiroween rule that the public repo holds all the real source code (`docs/RULES.md`).
- Scammers already use fake update prompts to spread malware (SocGholish, [Sucuri, Jun 2024](https://blog.sucuri.net/2024/06/socgholish-malware.html)); we should never teach users to trust surprise updates.

**Keep the safe part of the idea:** deceive only intruders, never users. Honeytokens and canary tokens, decoy admin routes, fake keys that alert when touched, real staged (canary) releases, and short honest public notes that hold back exploit details until everyone is patched.

## How attacks on updates happen (examples)
- Speed: average time from disclosure to exploit was 5 days for 2023 bugs ([Google/Mandiant, Oct 15, 2024](https://cloud.google.com/blog/topics/threat-intelligence/time-to-exploit-trends-2023)); 23.6% of known-exploited bugs in 2024 were exploited on or before disclosure day ([VulnCheck](https://www.vulncheck.com/blog/2024-exploitation-trends)).
- Backdoored releases: xz-utils, Mar 2024 ([CISA](https://www.cisa.gov/news-events/alerts/2024/03/29/reported-supply-chain-compromise-affecting-xz-utils-data-compression-library-cve-2024-3094)); 3CX, 2023 ([Mandiant](https://cloud.google.com/blog/topics/threat-intelligence/3cx-software-supply-chain-compromise), [pre-2024]).
- Hijacked scripts and tags: Polyfill.io CDN served malware to over 100,000 sites, Jun 2024 ([Sansec](https://sansec.io/research/polyfill-supply-chain-attack)); tj-actions tags repointed to steal CI secrets, Mar 2025 ([CISA](https://www.cisa.gov/news-events/alerts/2025/03/18/supply-chain-compromise-third-party-github-action-cve-2025-30066)).
- npm takeovers: a phished maintainer shipped a crypto-drainer in debug/chalk for about 2 hours, Sep 2025 ([Palo Alto](https://www.paloaltonetworks.com/blog/cloud-security/npm-supply-chain-attack/)); the Shai-Hulud worm stole developer tokens and republished 500+ packages ([CISA, Sep 23, 2025](https://www.cisa.gov/news-events/alerts/2025/09/23/widespread-supply-chain-compromise-impacting-npm-ecosystem)), with a second wave in Nov 2025 ([NCSC NZ](https://www.ncsc.govt.nz/alerts/supply-chain-compromise-impacting-npm-ecosystem/)). npm then revoked classic tokens and capped write tokens at 90 days ([GitHub, Dec 2025](https://github.blog/changelog/2025-12-09-npm-classic-tokens-revoked-session-based-auth-and-cli-token-management-now-available/)).

## The better plan (works with our no-GitHub-Actions rule)

### Ship fixes fast and quietly, then disclose
1. Fix in a temporary private fork with a draft GitHub security advisory ([GitHub docs](https://docs.github.com/en/code-security/security-advisories/working-with-repository-security-advisories/collaborating-in-a-temporary-private-fork-to-resolve-a-repository-security-vulnerability)); checks do not run there, so run `scripts/pre-merge.sh` locally.
2. Deploy to Render and confirm every instance is updated (keep one-command rollback).
3. Publish a short true note ("security fix, please update"). Full details only after users have had time to update.
4. Mobile: staged rollouts that can be halted ([Google Play](https://support.google.com/googleplay/android-developer/answer/6346149)) and a signed minimum-version check that forces old apps to update through the store.

### Lock the doors attackers use
- Passkeys or hardware 2FA on GitHub, npm, Render, Apple, Google Play, the domain registrar and DNS.
- Short-lived, least-privilege tokens; rotate any secret that sat on a machine that ran `npm install` since Sep 2025.
- Protect `main` and release tags; pin anything external by commit SHA or hash, never by a movable tag; self-host third-party scripts or use SRI hashes.

### Make dependencies boring
- Commit the lockfile and install with `npm ci`.
- Cooldown: wait 3 to 7 days before adopting a brand-new dependency version (npm `min-release-age`, [npm config docs](https://docs.npmjs.com/cli/v11/using-npm/config); the npm version that added it is unverified). Urgent security fixes are approved by hand.
- Block install scripts by default with an allow-list (Shai-Hulud ran through install scripts) [not re-verified]. Note: Kiro saw esbuild's install script skipped by an allow-scripts policy in task 1, and the gate still passed.
- `npm audit signatures` as a gate ([npm docs](https://docs.npmjs.com/verifying-registry-signatures/)).

### Sign what we ship and watch for surprises
- Signed release artifacts with published SHA-256 checksums (Sigstore cosign) [not re-verified]; Play App Signing with the upload key kept offline.
- Nightly Render cron: compare our npm publishes, GitHub releases, tags, deploy keys and collaborators to an expected list; alert Tony on anything unexpected.
- Canary tokens: a fake cloud key in dev `.env` files, a fake npm token, a decoy `/admin` route on one Render app; each alerts Tony's phone when touched and never grants real access.
- Secret scanning: gitleaks in `scripts/pre-merge.sh` and the Render pre-deploy command [not re-verified].

## Priorities for Goals and Gambles LLC
**This week**
1. Passkeys or hardware 2FA everywhere; revoke unused tokens; rotate old secrets.
2. Before ghost-operator goes public (by Dec 4): scan the full git history for secrets, turn on secret scanning, push protection and private vulnerability reporting, add `SECURITY.md`, protect `main`.
3. In every repo: lockfile plus `npm ci`, a 7-day cooldown, install scripts off with an allow-list, `npm audit signatures` and gitleaks in the gate scripts.
4. Remove hot-linked third-party scripts or add SRI hashes.
5. Plant 3 to 5 canary tokens with alerts to Tony.

**This month**
6. Render cron watching for unexpected publishes, tags, deploy keys and collaborators.
7. A one-page security-fix runbook (private advisory, private fork, local gate, deploy, verify, short note, full advisory later).
8. Signed releases with checksums; confirm Play App Signing on Cheaper Rides, CueSave, Meteor Gambles and I'm A Zombie: Sanctuary.
9. Signed minimum-version check in the mobile apps.
10. SBOM per release and a nightly vulnerability scan via Render cron.

For Ghost Operator, Kiro builds the code-side items (gate script additions, decoy route, publish monitor) as tasks, and Tony does the account items. Nothing here has been set up yet.

## Never do
- Never publish fake or misleading releases, version numbers, changelogs or store listings.
- Never ask users to install updates from anywhere but the store or our signed channel.
- Never pin scripts, CDNs or tools to movable tags or URLs.
- Never keep long-lived publish tokens on dev machines or in unneeded Render env vars.
- Never put real secrets in honeypots, app bundles or the public contest repo.
- Never disclose vulnerability details before the fix is deployed.
- Never adopt brand-new dependency versions without a cooldown.
