---
inclusion: fileMatch
fileMatchPattern: ["src/intake/**", "src/model/**", "evals/**"]
---

# Grounding rules for anything the AI says

Applies when working on intake logic, model adapters or evals.

1. The model proposes; code disposes. Model output is parsed into a typed object and validated. Anything that fails validation is dropped, and the rules-only path answers instead.
2. Urgency comes from `config/demo-business.json` emergency rules applied by code to the caller's words. The model may suggest urgency, but code has the final say, and a code-detected emergency can never be downgraded by the model.
3. A reply checker runs on every outgoing line before it is spoken or shown. It rejects: any money amount, any time promise ("in 20 minutes", "by 9"), any business fact not in the config, any em dash, and anything over the word limit.
4. Phone numbers and ZIP codes are validated by code. Read the number back to the caller to confirm.
5. Measure retrieval and generation separately: log what the model was given and what it returned, so a bad tape can be traced to bad input or bad output.
6. Every bug fix gets a test that fails on the original bug.
