# Sprint 13 — Parent-Guided Learning Plans

Sprint 13 gives a parent one place to choose goals, interests, weekly pace, learning supports and topics to avoid. Wonder World turns those choices into a transparent four-week draft for review.

## What families can do

- Choose up to five learning goals and interests.
- Select a gentle, steady or focused weekly rhythm.
- Add supports such as read-aloud, shorter sessions or visual mathematics.
- Review every proposed story, mathematics and conversation activity by week.
- Revise a draft with a written reason before approval.
- Approve the plan explicitly, then start its activities from Story Studio or Math Lab.

## Safety and learning boundaries

The compiler is deterministic. It selects only registered, age-suitable Math Kernel concepts and governed Story OS learning intents. It does not call an AI model, infer a diagnosis, rank a child or create a permanent trait. A plan also cannot grant permissions.

The current approved plan stays active until the parent approves its replacement. Approved plan content is frozen, and every draft revision remains in an append-only history.

## Private data controls

Plans and revisions are bound to the child's family tenant and protected with forced row-level security. Approval stores only explicit parent preferences and emits auditable domain evidence. Plan reads, writes and approval require an adult family session and their respective policy actions.

## Local validation

Sprint 13 adds compiler unit tests, an experience integration suite, tenant and integrity security tests, and a locked architecture contract. Live PostgreSQL and real-browser certification remain release-environment work.

## Deliberately deferred

GAW, CIOS and School Bridge remain reserved for the final build sprint. No VPS or hosted environment is changed by Sprint 13.
