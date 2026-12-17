/** "1 transaction", "2 transactions" */
export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** "Sister owes you", "You owe Sister" or "You two are even". */
export const owesText = (balanceCents: number, name: string): string =>
  balanceCents > 0 ? `${name} owes you` : balanceCents < 0 ? `You owe ${name}` : 'You two are even';
