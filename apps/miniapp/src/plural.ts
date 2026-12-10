/**
 * Українське відмінювання після числа.
 *
 * «останні 1 зустрічей» і «3 днів» читаються як недоробка, і довіра до решти
 * цифр на екрані падає разом з ними. Правило коротке, тож тримаємо його своє:
 * `Intl.PluralRules` дає категорію, але не форму слова, а таблицю форм однаково
 * писати руками.
 */
export const plural = (count: number, one: string, few: string, many: string): string => {
  const mod10 = Math.abs(count) % 10;
  const mod100 = Math.abs(count) % 100;

  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;

  return many;
};
