# Security policy

## Reporting a vulnerability
Please report security problems privately through GitHub: open the **Security** tab of this repository and choose **Report a vulnerability**. Do not open a public issue for a security problem.

Please include what you found, the steps to reproduce it, and what an attacker could do with it. We aim to reply within 5 business days and to fix confirmed high-risk issues within 30 days. We will credit you in the fix unless you ask us not to.

## Scope
In scope: this repository's code, the judge simulator, the owner desk, the Twilio voice and SMS webhooks, the Scam Exchange routes and the MCP server.

Out of scope: denial of service by volume, social engineering, Twilio, Render or carrier systems themselves, and findings that need a stolen owner key.

## Safe harbor
We will not pursue legal action for good-faith research that stays in scope, avoids other people's data, does not place real calls or texts to people who did not agree to it, and gives us a reasonable time to fix the problem before it is made public.

## What is in place
Twilio webhook signatures checked in constant time; signed, expiring review links (15 minutes) and voice clip links (10 minutes); owner routes behind an owner key; body size caps; rate limits; secrets only in environment variables; access codes stored hashed and never logged; links in texts never opened. Details, known gaps and the threat model: `docs/SECURITY-REVIEW-2026-11-30.md` and `docs/THREAT-MODEL.md`.
