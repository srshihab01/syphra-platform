/**
 * Strict username format validator:
 * - 3 to 24 characters
 * - Lowercase letters (a-z), numbers (0-9), and underscore (_)
 * - First and last characters MUST be a letter or number (never underscore)
 * - Underscore (_) is only allowed in the middle
 */
export const USERNAME_REGEX = /^[a-z0-9][a-z0-9_]{1,22}[a-z0-9]$/;

export interface UsernameValidationResult {
  valid: boolean;
  clean: string;
  error: string | null;
}

export function normalizeUsername(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

export function validateUsernameFormat(raw: string): UsernameValidationResult {
  const clean = normalizeUsername(raw);
  if (!clean) {
    return {
      valid: false,
      clean,
      error: 'Enter a username (3–24 characters).',
    };
  }
  if (/[^a-z0-9_]/.test(clean)) {
    return {
      valid: false,
      clean,
      error: 'Use only lowercase letters, numbers, and underscores (_).',
    };
  }
  if (clean.length < 3 || clean.length > 24) {
    return {
      valid: false,
      clean,
      error: 'Username must be 3–24 characters long.',
    };
  }
  if (clean.startsWith('_') || clean.endsWith('_')) {
    return {
      valid: false,
      clean,
      error: 'Username must start and end with a letter or number (not _).',
    };
  }
  if (!USERNAME_REGEX.test(clean)) {
    return {
      valid: false,
      clean,
      error: 'Use 3–24 letters or numbers, with _ only in the middle.',
    };
  }
  return { valid: true, clean, error: null };
}
