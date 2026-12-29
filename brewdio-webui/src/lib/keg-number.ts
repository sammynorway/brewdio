/** Suggest the next number in the numeric keg series, retaining leading zeroes. */
export function nextKegNumber(names: readonly string[]): string {
  let max = 0n;
  let width = 4;
  for (const name of names) {
    const value = name.trim();
    if (!/^\d+$/.test(value)) continue;
    const number = BigInt(value);
    if (number > max) max = number;
    width = Math.max(width, value.length);
  }
  return (max + 1n).toString().padStart(width, "0");
}
