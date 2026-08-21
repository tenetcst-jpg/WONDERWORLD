import { Rational } from './rational.js';

export interface PlaceValueDecomposition {
  sign: -1 | 0 | 1;
  digits: number[];
  places: Array<{ digit: number; place: number; value: number }>;
}

export function decomposeWholeNumber(value: number): PlaceValueDecomposition {
  if (!Number.isSafeInteger(value)) throw new RangeError('Place-value decomposition requires a safe whole number.');
  const sign: -1 | 0 | 1 = value < 0 ? -1 : value > 0 ? 1 : 0;
  const digits = String(Math.abs(value)).split('').map(Number);
  const places = digits.map((digit, index) => {
    const place = 10 ** (digits.length - index - 1);
    return { digit, place, value: digit * place };
  });
  return { sign, digits, places };
}

export function digitValueAtPlace(value: number, place: 1 | 10 | 100 | 1000): number {
  if (!Number.isSafeInteger(value)) throw new RangeError('Digit lookup requires a safe whole number.');
  return Math.floor(Math.abs(value) / place) % 10 * place;
}

export function roundWholeNumber(value: number, nearest: 10 | 100 | 1000): number {
  if (!Number.isSafeInteger(value)) throw new RangeError('Rounding requires a safe whole number.');
  return Math.round(value / nearest) * nearest;
}

export function compareNumbers(left: number | Rational, right: number | Rational): -1 | 0 | 1 {
  const a = left instanceof Rational ? left : new Rational(BigInt(left));
  const b = right instanceof Rational ? right : new Rational(BigInt(right));
  return a.compare(b);
}
