import { quote } from './commandHelpers';

const PLAIN_WORD = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * A value that is a plain word when the app writes it (a preset layout's
 * name, a count, a panel's id) but can come from outside it (`tmuxy ui run`,
 * an item's `args`): the word as itself, anything else as one quoted word,
 * so a `;` in it never starts a second command.
 */
export function wordOr(text: string, quoted: (text: string) => string = quote): string {
  return PLAIN_WORD.test(text) ? text : quoted(text);
}
