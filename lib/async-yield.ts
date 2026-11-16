/** Lets other HTTP handlers run between heavy synchronous stretches. */
export function scheduleYield(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}