# WE-S4-STORY-TEXT-v1.1 — Dictionary and Vocabulary Amendment Lock

**Status:** LOCKED — implementation architecture complete; full production dictionary-content and UI certification pending.

This amendment supersedes the Sprint 4 v1.0 lock wherever vocabulary assistance is concerned. All other v1.0 requirements remain binding.

## Added locked scope

- an offline-first, versioned preloaded dictionary-pack contract;
- deterministic local lookup with no LLM or network call for known words;
- difficult-word detection by age band, dictionary difficulty and explicit pronunciation targets;
- a strict per-page unique-word highlight budget to avoid visual overload;
- stable character offsets so the reader can highlight the exact published word safely;
- child-safe meaning, pronunciation, part of speech and example metadata;
- dictionary-backed annotations compiled after Story Quality approval and before atomic publication;
- dictionary pack ID/version persisted on every story page for offline compatibility;
- all occurrences of selected difficult words annotated while limiting the number of unique highlighted words;
- unsupported languages fail honestly without borrowing an English definition;
- model-suggested pronunciation words are hints only; the preloaded dictionary remains the definition authority;
- no difficult-word definition may be fabricated when the dictionary has no verified entry.

## Reader requirements inherited by Sprint 5

1. Difficult words use an accessible visual treatment—not colour alone.
2. Tapping a highlighted word opens pronunciation, meaning, part of speech and a child-safe example.
3. Any dictionary-backed word may be looked up even when it was not pre-highlighted.
4. Parents and children may reduce or disable automatic highlighting.
5. The story remains fully readable when dictionary assets fail or are unavailable.
6. Dictionary lookup must work offline after the relevant language pack is installed.
7. A single tap or lookup must not permanently label a word as known or unknown.

## Permanent rule

> Vocabulary assistance may illuminate the story, but it may not interrupt every sentence, overwhelm the page, invent a definition, or require a paid model call.
