/**
 * Alert text carries a random signed review token or short code. A short forbidden string such as
 * "TX" or "Mom" can appear inside that random text by chance (found on a real Render deploy).
 * Negative checks on alert, push, email or SMS text must run on `withoutLinks(text)`, which removes
 * every URL, so only the words a person reads are checked. The link itself is checked on its own.
 */
const URL_PATTERN = /(?:https?:\/\/|tel:)[^\s"'<>]+/gi;

export function withoutLinks(text: string): string {
  return text.replace(URL_PATTERN, ' ');
}
