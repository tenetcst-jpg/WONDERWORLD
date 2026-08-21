import { MATH_CONCEPTS, getMathConcept, type MathAgeBand, type MathConceptId } from '@wonder/domain-math-kernel';

const dependents = new Map<MathConceptId, MathConceptId[]>();
for (const concept of MATH_CONCEPTS) {
  for (const prerequisite of concept.prerequisiteIds) {
    const list = dependents.get(prerequisite) ?? [];
    list.push(concept.id);
    dependents.set(prerequisite, list);
  }
}
for (const list of dependents.values()) list.sort();

export function prerequisitesOf(conceptId: MathConceptId): readonly MathConceptId[] {
  return getMathConcept(conceptId).prerequisiteIds;
}

export function dependentsOf(conceptId: MathConceptId, ageBand?: MathAgeBand): MathConceptId[] {
  return (dependents.get(conceptId) ?? []).filter(id => !ageBand || getMathConcept(id).ageBands.includes(ageBand));
}

export function siblingConcepts(conceptId: MathConceptId, ageBand: MathAgeBand): MathConceptId[] {
  const target = getMathConcept(conceptId);
  return MATH_CONCEPTS.filter(item => item.id !== conceptId && item.domain === target.domain && item.ageBands.includes(ageBand)).map(item => item.id).sort();
}

export function validateKnowledgeGraph(): { valid: true; order: MathConceptId[] } {
  const visiting = new Set<MathConceptId>();
  const visited = new Set<MathConceptId>();
  const order: MathConceptId[] = [];
  const visit = (id: MathConceptId): void => {
    if (visiting.has(id)) throw new Error(`Math concept prerequisite cycle at ${id}`);
    if (visited.has(id)) return;
    visiting.add(id);
    for (const prerequisite of prerequisitesOf(id)) visit(prerequisite);
    visiting.delete(id); visited.add(id); order.push(id);
  };
  for (const concept of MATH_CONCEPTS) visit(concept.id);
  return { valid: true, order };
}
