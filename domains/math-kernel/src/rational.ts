import { err, ok, wonderError, type Result } from '@wonder/result-types';
import type { MathExpression, RationalValue } from './types.js';

export class Rational {
  readonly numerator: bigint;
  readonly denominator: bigint;

  constructor(numerator: bigint, denominator: bigint = 1n) {
    if (denominator === 0n) throw new RangeError('Rational denominator cannot be zero.');
    const sign = denominator < 0n ? -1n : 1n;
    const divisor = greatestCommonDivisor(absBigInt(numerator), absBigInt(denominator));
    this.numerator = (numerator / divisor) * sign;
    this.denominator = absBigInt(denominator) / divisor;
  }

  static zero(): Rational { return new Rational(0n); }
  static one(): Rational { return new Rational(1n); }

  static from(value: RationalValue): Rational {
    return new Rational(BigInt(value.numerator), BigInt(value.denominator));
  }

  static parse(input: string): Result<Rational> {
    const normalized = input.trim().replace(/,/g, '');
    if (!normalized) return err(wonderError('MATH_ANSWER_INVALID', 'The answer is empty.'));

    const mixed = /^([+-]?\d+)\s+(\d+)\s*\/\s*(\d+)$/.exec(normalized);
    if (mixed) {
      const whole = BigInt(mixed[1]!);
      const numerator = BigInt(mixed[2]!);
      const denominator = BigInt(mixed[3]!);
      if (denominator === 0n || numerator >= denominator) {
        return err(wonderError('MATH_ANSWER_INVALID', 'The mixed number is not valid.'));
      }
      const sign = mixed[1]!.startsWith('-') ? -1n : 1n;
      return ok(new Rational(whole * denominator + sign * numerator, denominator));
    }

    const fraction = /^([+-]?\d+)\s*\/\s*([+-]?\d+)$/.exec(normalized);
    if (fraction) {
      const denominator = BigInt(fraction[2]!);
      if (denominator === 0n) return err(wonderError('MATH_DIVISION_BY_ZERO', 'A fraction cannot have a zero denominator.'));
      return ok(new Rational(BigInt(fraction[1]!), denominator));
    }

    const decimal = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(normalized);
    if (!decimal) return err(wonderError('MATH_ANSWER_INVALID', 'Enter a whole number, decimal, fraction, or mixed number.'));
    const sign = decimal[1] === '-' ? -1n : 1n;
    const wholeDigits = decimal[2]!;
    const fractionalDigits = decimal[3] ?? '';
    const denominator = 10n ** BigInt(fractionalDigits.length);
    const numerator = BigInt(`${wholeDigits}${fractionalDigits}`) * sign;
    return ok(new Rational(numerator, denominator));
  }

  add(other: Rational): Rational {
    return new Rational(this.numerator * other.denominator + other.numerator * this.denominator, this.denominator * other.denominator);
  }

  subtract(other: Rational): Rational {
    return new Rational(this.numerator * other.denominator - other.numerator * this.denominator, this.denominator * other.denominator);
  }

  multiply(other: Rational): Rational {
    return new Rational(this.numerator * other.numerator, this.denominator * other.denominator);
  }

  divide(other: Rational): Rational {
    if (other.numerator === 0n) throw new RangeError('Division by zero.');
    return new Rational(this.numerator * other.denominator, this.denominator * other.numerator);
  }

  negate(): Rational { return new Rational(-this.numerator, this.denominator); }
  abs(): Rational { return new Rational(absBigInt(this.numerator), this.denominator); }

  compare(other: Rational): -1 | 0 | 1 {
    const difference = this.numerator * other.denominator - other.numerator * this.denominator;
    return difference < 0n ? -1 : difference > 0n ? 1 : 0;
  }

  equals(other: Rational): boolean {
    return this.numerator === other.numerator && this.denominator === other.denominator;
  }

  isInteger(): boolean { return this.denominator === 1n; }
  toNumber(): number { return Number(this.numerator) / Number(this.denominator); }
  toValue(): RationalValue { return { numerator: this.numerator.toString(), denominator: this.denominator.toString() }; }
  toString(): string { return this.denominator === 1n ? this.numerator.toString() : `${this.numerator}/${this.denominator}`; }

  toMixedNumber(): { whole: bigint; numerator: bigint; denominator: bigint } {
    const whole = this.numerator / this.denominator;
    const numerator = absBigInt(this.numerator % this.denominator);
    return { whole, numerator, denominator: this.denominator };
  }
}

export function evaluateExpression(expression: MathExpression): Result<RationalValue> {
  try {
    const evaluate = (node: MathExpression): Rational => {
      if (node.type === 'literal') return Rational.from(node.value);
      const left = evaluate(node.left);
      const right = evaluate(node.right);
      switch (node.operator) {
        case 'add': return left.add(right);
        case 'subtract': return left.subtract(right);
        case 'multiply': return left.multiply(right);
        case 'divide': return left.divide(right);
      }
    };
    return ok(evaluate(expression).toValue());
  } catch (error) {
    if (error instanceof RangeError && error.message.includes('zero')) {
      return err(wonderError('MATH_DIVISION_BY_ZERO', 'This expression divides by zero.'));
    }
    return err(wonderError('MATH_PROBLEM_INVALID', 'The expression could not be evaluated.'));
  }
}

export function literal(value: number | bigint | Rational): MathExpression {
  const rational = value instanceof Rational ? value : new Rational(BigInt(value));
  return { type: 'literal', value: rational.toValue() };
}

export function operation(
  operator: 'add' | 'subtract' | 'multiply' | 'divide',
  left: MathExpression,
  right: MathExpression
): MathExpression {
  return { type: 'operation', operator, left, right };
}

export function rational(value: number | bigint, denominator: number | bigint = 1): RationalValue {
  return new Rational(BigInt(value), BigInt(denominator)).toValue();
}

function greatestCommonDivisor(a: bigint, b: bigint): bigint {
  let x = a;
  let y = b;
  while (y !== 0n) {
    const remainder = x % y;
    x = y;
    y = remainder;
  }
  return x === 0n ? 1n : x;
}

function absBigInt(value: bigint): bigint { return value < 0n ? -value : value; }
