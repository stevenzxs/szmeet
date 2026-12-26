const HAN_RE = /\p{Script=Han}/u;
const WORD_RE = /[\p{L}\p{N}]/u;
const CHINESE_PUNCT_RE = /[。，、！？；：「」『』（）【】《》〈〉—…·“”‘’]/;
const RIGHT_NO_SPACE_PUNCT_RE = /[。，、！？；：,.!?;:)\]」』）】》〉”’…]/;
const LEFT_OPEN_BRACKET_RE = /[「『（【《〈([{“‘]/;

/** Trims and folds consecutive whitespace inside a transcript fragment to one space. */
export const normalizeTranscriptText = (value: string): string =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';

/** True when a fragment contains at least one letter/number (including Han characters). */
export const hasTranscriptWord = (value: string): boolean =>
  typeof value === 'string' && WORD_RE.test(value);

/**
 * Returns the separator to place between two normalized fragments:
 * empty for Chinese/punctuation/mixed CJK-Latin boundaries and opening brackets,
 * a single space for adjacent Latin/digit tokens.
 */
export const getTranscriptSeparator = (left: string, right: string): string => {
  const l = normalizeTranscriptText(left);
  const r = normalizeTranscriptText(right);
  if (!l || !r) return '';

  const leftChars = Array.from(l);
  const leftTail = leftChars[leftChars.length - 1];
  const rightHead = Array.from(r)[0];

  const noSpace =
    HAN_RE.test(leftTail) ||
    HAN_RE.test(rightHead) ||
    CHINESE_PUNCT_RE.test(leftTail) ||
    CHINESE_PUNCT_RE.test(rightHead) ||
    RIGHT_NO_SPACE_PUNCT_RE.test(rightHead) ||
    LEFT_OPEN_BRACKET_RE.test(leftTail);

  return noSpace ? '' : ' ';
};

/** Joins two transcript fragments with language-aware spacing. */
export const joinTranscriptText = (left: string, right: string): string => {
  const l = normalizeTranscriptText(left);
  const r = normalizeTranscriptText(right);
  if (!l) return r;
  if (!r) return l;
  return `${l}${getTranscriptSeparator(l, r)}${r}`;
};
