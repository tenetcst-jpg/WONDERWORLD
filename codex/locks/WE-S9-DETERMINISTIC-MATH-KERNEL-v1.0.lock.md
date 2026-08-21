# Wonder Engine Codex Lock — WE-S9-DETERMINISTIC-MATH-KERNEL v1.0

**Status:** IMPLEMENTATION LOCKED  
**Owner:** Wonder Engine / Founder AR  
**Scope:** Sprint 9 — deterministic mathematics authority beneath Wonder Math Lab  
**Release classification:** implementation-complete candidate; live database and private-alpha certification remain required

## Mission

Create a local-first, reproducible mathematics authority that generates, evaluates and explains elementary mathematics without depending on an LLM or external provider.

## Locked laws

1. The deterministic Math Kernel is the authority for mathematical truth in Wonder Math Lab.
2. Models, professors and interfaces may explain verified mathematics but may not override the kernel's answer.
3. Rational arithmetic must remain exact. Binary floating-point is not an authoritative representation for fractions, money, measurements or answer verification.
4. Every generated problem records a permanent concept ID, generator version, deterministic seed, signature, answer specification and worked solution.
5. The same certified generator version and request seed must reproduce the same problem set.
6. Unsupported, ambiguous, age-incompatible or dimensionally invalid problems fail closed.
7. Division by zero, negative elementary subtraction outside the selected concept, duplicate options and repeated signatures are prohibited.
8. Mistake classification describes a possible strategy for one answer. It never labels a child or establishes mastery by itself.
9. A wrong answer must retain plausible alternative explanations such as guessing, misreading, motor entry or an unregistered strategy.
10. Public problem projections must never expose answer specifications or worked solutions before the governing reveal condition.
11. Child mathematics records are family-private, tenant-scoped and protected by forced PostgreSQL row-level security.
12. Child, problem-set and problem references must be bound to the same tenant at the database level.
13. Answer checks are append-only evidence. Corrections create new records; history is not silently rewritten.
14. Ordinary problem generation and answer verification require no external AI, network call or paid model.
15. Speed is not evidence of mathematical understanding and is not rewarded by the kernel.

## Included

- Exact rational-number implementation and expression evaluator
- Seeded deterministic random generator and stable content hashing
- 25 permanent curriculum-neutral concept IDs
- Counting, number sense, addition, subtraction and place value
- Equal-group multiplication and exact equal-share division
- Fraction identification, comparison and equivalence
- Metric length comparison and conversion
- Clock, generic money, shape attributes, perimeter, area, patterns and bar-chart reading
- Structured visual models and deterministic worked solutions
- Exact answer normalization across integers, decimals, fractions and mixed numbers
- Compatible-unit conversion during verification
- Bounded misconception classification with alternatives
- Public/private problem projections
- Tenant-scoped persistence, idempotency, events and security audit
- Parent creation, family reading and answer-check APIs
- Forced RLS and append-only integrity controls
- Unit, integration, security, replay and architecture tests

## Explicitly deferred

- Adaptive next-question selection
- Mathematical DNA, mastery and spaced review
- Professor Cog presentation logic and whiteboard animation
- Worksheet PDF export and scanned-material interpretation
- Curriculum-jurisdiction mappings beyond canonical concept IDs
- Real-world missions, games and family competition
- School Bridge assignments

## Amendment rule

Changes to arithmetic truth, concept meaning, unit scale, answer verification, public answer exposure, tenant boundaries or evidence semantics require a new Codex amendment, regression tests and recertification. Cosmetic wording and new generator templates may evolve only when deterministic replay remains versioned.
