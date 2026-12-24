import { ValidationError } from "../errors/index.ts";

const E164_REGEX = /^\+[1-9]\d{7,14}$/;

/**
 * Normalizes a phone number into E.164 format (defaulting local `0...` numbers to `+84`).
 */
export function normalizePhoneNumber(input: string, defaultCountryCode = "+84"): string {
  const stripped = input.trim().replace(/[\s\-().]/g, "");
  if (!stripped) {
    throw new ValidationError("Phone number must not be empty.");
  }

  const normalizedPrefix = defaultCountryCode.startsWith("+")
    ? defaultCountryCode
    : `+${defaultCountryCode}`;

  let candidate: string;
  if (stripped.startsWith("+")) {
    candidate = stripped;
  } else if (stripped.startsWith("0")) {
    candidate = `${normalizedPrefix}${stripped.slice(1)}`;
  } else if (stripped.startsWith("84") && stripped.length >= 10) {
    candidate = `+${stripped}`;
  } else {
    candidate = `+${stripped}`;
  }

  if (!E164_REGEX.test(candidate)) {
    throw new ValidationError(
      `Invalid phone number "${input}". Expected E.164 format like +84912345678 or local 0912345678.`,
    );
  }

  return candidate;
}
