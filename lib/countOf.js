/** A number with its noun, such as "1 run" or "3 runs". */
export const countOf = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`;
