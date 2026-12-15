# @kalends/core

Pure domain logic: the item model, time, recurrence, alerts, directory tree, hierarchical ACL,
search query language, computed state, availability, operations/undo, sync merge, dedupe and
insights. Specified in prompt 02.

**Status:** prompt 01 scaffold. `result`, `ids` and `time` export the interfaces other packages
compile against (`Result`, `DomainError`, `IdGenerator`, `Clock`, `Instant`, ...). Prompt 02
implements everything else.

Rules (prompt 01 §3/§5, prompt 02 §1):

- Zero I/O: no Node built-ins, DOM, Electron, DB, network or timers.
- "Now" comes from an injected `Clock`; ids from an injected `IdGenerator`.
- All calendar arithmetic goes through `time/` (Temporal). `Date` is lint-banned here.
- Public functions return `Result<T, DomainError>` and never throw on user data.
- Coverage bar: ≥ 95% branches and lines.
