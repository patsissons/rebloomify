/**
 * Recipe codes: a short name for a recipe that is easy to read out and
 * type in. Eight characters from Crockford's base32 alphabet (no I, L, O
 * or U), so about 1.1 trillion codes; case does not matter.
 */
export const RECIPE_CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
export const RECIPE_CODE_LENGTH = 8

/**
 * The code a person meant, or null when the text is not a code. Forgives
 * what typing by hand gets wrong: lower case, spaces and hyphens, the
 * letter O for zero, and I or L for one.
 */
export function normalizeRecipeCode(text: string): string | null {
  const code = text
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
  if (code.length !== RECIPE_CODE_LENGTH) return null
  for (const char of code) {
    if (!RECIPE_CODE_ALPHABET.includes(char)) return null
  }
  return code
}

/** A code as shown to people: two groups of four, as in `K7M2-9QXA`. */
export const formatRecipeCode = (code: string) =>
  code.length === RECIPE_CODE_LENGTH
    ? `${code.slice(0, 4)}-${code.slice(4)}`
    : code

/** The short address of a recipe, given its code. */
export const recipeCodePath = (code: string) => `/r/${code}`
