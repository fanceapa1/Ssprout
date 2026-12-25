import { ApiError } from '../errors.ts';

/** Runs a piece of work now or when its turn comes. */
export type Gate = <T>(work: () => Promise<T>) => Promise<T>;

/** At most `active` at once and `waiting` in line; past that `503 busy`, so hashing cannot take all the memory. */
export function createGate(active: number, waiting: number): Gate {
  let running = 0;
  const line: Array<() => void> = [];
  return async (work) => {
    if (running < active) running += 1;
    else if (line.length >= waiting) throw new ApiError(503, 'busy', 'Too many people are signing in. Try again in a moment.', 5);
    else await new Promise<void>((resolve) => line.push(resolve));
    try {
      return await work();
    } finally {
      const next = line.shift();
      if (next) next();
      else running -= 1;
    }
  };
}
