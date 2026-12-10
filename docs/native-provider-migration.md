# v0.1.39 native custom-provider migration (candidate)
- Baseline: c16f444dff40b1c509af228f46d972735dc24e34 (v0.1.38). No changes to main or market.
- Source uses DSH native piAiProviders register/replace/dispose; no active OpenDesignAdapter.
- DSH 0.2.3-alpha.4 has the registry; 0.2.2-rc.5 lacks it. The stable profile-write path has not been verified. Do not claim stable-host support.
- Device grant uses a separate grant-bound native CredentialRef; controlKey remains in the existing grant store. Logout/rotation removes the old native reference.
- A single native route supports one explicit wire protocol. Mixed settings stop registration with a diagnostic rather than silently rewriting a user's protocol. Validate real gateway models and native thinking values before deciding on multi-protocol migration.
- Host native settings editor for dynamically registered providers, actual request headers, credential disposal/rotation, model and reasoning parity, image input and tools must be validated in the real host.
- Legacy config fields/files remain during migration to preserve existing configuration and tests; the independent stream, ledger, version polling and image generation tool are not mounted by the new entry. Delete unreachable legacy source after real-host verification.
- No market update or release until compiled artifacts, host tests, real-account parity and in-place upgrade are confirmed.

## Host matrix
The host probe installs the actual llm-pi-ai package and starts a loopback mock gateway, exercises discovery, native streaming, and disposal. It does not claim live OpenDesign compatibility.
