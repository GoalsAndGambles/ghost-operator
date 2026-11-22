# Draft custom agent: security-reviewer

Create this inside Kiro so Kiro writes the real `.kiro/agents/security-reviewer.json`.

- **Purpose:** read-only review before each commit or merge.
- **Prompt idea:** "Review the diff for: secrets in code or logs, missing Twilio signature checks, unsigned or non-expiring review links, personal data sent to Scam Watch beyond number, category and area code, audio stored without the caller choosing voicemail, missing caps, em dashes. Report findings with file and line. Do not edit files."
- **Tools:** read only, plus shell for `git diff` and `npm run gate`. No write tools.
- **Used as:** a sub-agent called by a Stop hook or before each commit.
