import { SHORT_CODE_LENGTH } from '../links/short-code.generator';

export function validateEnvironment(env: Record<string, unknown>) {
  const validated = { ...env };
  const errors: string[] = [];

  for (const [name, min, max] of [
    ['SHORT_CODE_LENGTH', 4, SHORT_CODE_LENGTH],
    ['MAX_REGISTERED_USERS', 1, Number.MAX_SAFE_INTEGER],
    ['MAX_LINKS_PER_USER', 1, Number.MAX_SAFE_INTEGER],
  ] as const) {
    const raw = env[name];
    if (raw === undefined) {
      continue;
    }

    const value = Number(raw);
    if (
      (typeof raw !== 'number' &&
        (typeof raw !== 'string' || !/^\d+$/.test(raw.trim()))) ||
      !Number.isSafeInteger(value) ||
      value < min ||
      value > max
    ) {
      errors.push(`${name} must be an integer from ${min} to ${max}.`);
    } else {
      validated[name] = value;
    }
  }

  if (errors.length > 0) {
    throw new Error(errors.join(' '));
  }

  return validated;
}
