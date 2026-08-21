import { err, ok, wonderError, type Result } from '@wonder/result-types';
import { Rational, rational } from './rational.js';
import type { MathQuantity, MathUnitDefinition, MathUnitId } from './types.js';

export const UNIT_DEFINITIONS: Readonly<Record<MathUnitId, MathUnitDefinition>> = Object.freeze({
  millimetre: { id: 'millimetre', dimension: 'length', symbol: 'mm', singular: 'millimetre', plural: 'millimetres', toBaseMultiplier: rational(1) },
  centimetre: { id: 'centimetre', dimension: 'length', symbol: 'cm', singular: 'centimetre', plural: 'centimetres', toBaseMultiplier: rational(10) },
  metre: { id: 'metre', dimension: 'length', symbol: 'm', singular: 'metre', plural: 'metres', toBaseMultiplier: rational(1000) },
  kilometre: { id: 'kilometre', dimension: 'length', symbol: 'km', singular: 'kilometre', plural: 'kilometres', toBaseMultiplier: rational(1_000_000) },
  gram: { id: 'gram', dimension: 'mass', symbol: 'g', singular: 'gram', plural: 'grams', toBaseMultiplier: rational(1) },
  kilogram: { id: 'kilogram', dimension: 'mass', symbol: 'kg', singular: 'kilogram', plural: 'kilograms', toBaseMultiplier: rational(1000) },
  millilitre: { id: 'millilitre', dimension: 'volume', symbol: 'mL', singular: 'millilitre', plural: 'millilitres', toBaseMultiplier: rational(1) },
  litre: { id: 'litre', dimension: 'volume', symbol: 'L', singular: 'litre', plural: 'litres', toBaseMultiplier: rational(1000) },
  minute: { id: 'minute', dimension: 'time', symbol: 'min', singular: 'minute', plural: 'minutes', toBaseMultiplier: rational(1) },
  hour: { id: 'hour', dimension: 'time', symbol: 'h', singular: 'hour', plural: 'hours', toBaseMultiplier: rational(60) },
  day: { id: 'day', dimension: 'time', symbol: 'd', singular: 'day', plural: 'days', toBaseMultiplier: rational(1440) },
  'money-cent': { id: 'money-cent', dimension: 'money', symbol: '¢', singular: 'cent', plural: 'cents', toBaseMultiplier: rational(1) },
  'money-unit': { id: 'money-unit', dimension: 'money', symbol: '$', singular: 'money unit', plural: 'money units', toBaseMultiplier: rational(100) },
  'square-centimetre': { id: 'square-centimetre', dimension: 'area', symbol: 'cm²', singular: 'square centimetre', plural: 'square centimetres', toBaseMultiplier: rational(1) },
  'square-metre': { id: 'square-metre', dimension: 'area', symbol: 'm²', singular: 'square metre', plural: 'square metres', toBaseMultiplier: rational(10_000) }
});

export const MATH_UNIT_IDS = Object.freeze(Object.keys(UNIT_DEFINITIONS) as MathUnitId[]);

export function hasMathUnit(value: string): value is MathUnitId {
  return Object.prototype.hasOwnProperty.call(UNIT_DEFINITIONS, value);
}

export function convertQuantity(quantity: MathQuantity, targetUnitId: MathUnitId): Result<MathQuantity> {
  const source = UNIT_DEFINITIONS[quantity.unitId];
  const target = UNIT_DEFINITIONS[targetUnitId];
  if (source.dimension !== target.dimension) {
    return err(wonderError('MATH_UNIT_INCOMPATIBLE', `Cannot convert ${source.dimension} to ${target.dimension}.`));
  }
  const sourceValue = Rational.from(quantity.value);
  const baseValue = sourceValue.multiply(Rational.from(source.toBaseMultiplier));
  const targetValue = baseValue.divide(Rational.from(target.toBaseMultiplier));
  return ok({ value: targetValue.toValue(), unitId: targetUnitId });
}

export function compareQuantities(left: MathQuantity, right: MathQuantity): Result<-1 | 0 | 1> {
  const rightConverted = convertQuantity(right, left.unitId);
  if (!rightConverted.ok) return rightConverted;
  return ok(Rational.from(left.value).compare(Rational.from(rightConverted.value.value)));
}

export function formatQuantity(quantity: MathQuantity): string {
  const definition = UNIT_DEFINITIONS[quantity.unitId];
  const value = Rational.from(quantity.value);
  return `${formatRational(value)} ${definition.symbol}`;
}

export function formatRational(value: Rational): string {
  if (value.isInteger()) return value.toString();
  const mixed = value.toMixedNumber();
  if (mixed.whole !== 0n && mixed.numerator !== 0n) {
    return `${mixed.whole} ${mixed.numerator}/${mixed.denominator}`;
  }
  return value.toString();
}
