export interface SecretPattern {
  readonly class: string;
  readonly re: RegExp;
}

export const SECRET_PATTERNS: readonly SecretPattern[];
