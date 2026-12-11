/** Roll an expression like "d6", "2d6+1" or "d20-2". Returns null when it can't be parsed. */
export function rollDiceExpression(expr: string, random: () => number = Math.random): string | null {
  const m = expr
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .match(/^(\d*)d(\d+)([+-]\d+)?$/);
  if (!m) return null;
  const count = Math.min(Number(m[1] || 1), 50);
  const sides = Number(m[2]);
  if (count < 1 || sides < 2) return null;
  const mod = Number(m[3] || 0);
  const rolls = Array.from({ length: count }, () => 1 + Math.floor(random() * sides));
  const total = rolls.reduce((a, b) => a + b, 0) + mod;
  const modText = mod ? ` ${mod > 0 ? '+' : '-'} ${Math.abs(mod)}` : '';
  return `${expr.trim()}: [${rolls.join(', ')}]${modText} = ${total}`;
}
