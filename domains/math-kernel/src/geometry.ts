import { Rational } from './rational.js';
import type { MathQuantity, MathShapeDefinition, MathShapeId } from './types.js';

export const SHAPE_DEFINITIONS: Readonly<Record<MathShapeId, MathShapeDefinition>> = Object.freeze({
  circle: { id: 'circle', sides: 0, vertices: 0, curvedEdges: 1, allSidesEqual: false, rightAngles: 0 },
  triangle: { id: 'triangle', sides: 3, vertices: 3, curvedEdges: 0, allSidesEqual: false, rightAngles: 'variable' },
  square: { id: 'square', sides: 4, vertices: 4, curvedEdges: 0, allSidesEqual: true, rightAngles: 4 },
  rectangle: { id: 'rectangle', sides: 4, vertices: 4, curvedEdges: 0, allSidesEqual: false, rightAngles: 4 },
  pentagon: { id: 'pentagon', sides: 5, vertices: 5, curvedEdges: 0, allSidesEqual: false, rightAngles: 'variable' },
  hexagon: { id: 'hexagon', sides: 6, vertices: 6, curvedEdges: 0, allSidesEqual: false, rightAngles: 'variable' }
});

export function rectanglePerimeter(length: MathQuantity, width: MathQuantity): MathQuantity {
  if (length.unitId !== width.unitId) throw new RangeError('Rectangle dimensions must share a unit.');
  const total = Rational.from(length.value).add(Rational.from(width.value)).multiply(new Rational(2n));
  return { value: total.toValue(), unitId: length.unitId };
}

export function rectangleArea(length: MathQuantity, width: MathQuantity): MathQuantity {
  if (length.unitId !== width.unitId) throw new RangeError('Rectangle dimensions must share a unit.');
  const area = Rational.from(length.value).multiply(Rational.from(width.value));
  if (length.unitId === 'centimetre') return { value: area.toValue(), unitId: 'square-centimetre' };
  if (length.unitId === 'metre') return { value: area.toValue(), unitId: 'square-metre' };
  throw new RangeError('Area generation supports centimetres and metres in Sprint 9.');
}

export function shapesMatching(attributes: Partial<Omit<MathShapeDefinition, 'id'>>): MathShapeId[] {
  return (Object.values(SHAPE_DEFINITIONS) as MathShapeDefinition[])
    .filter(shape => Object.entries(attributes).every(([key, value]) => shape[key as keyof MathShapeDefinition] === value))
    .map(shape => shape.id);
}
