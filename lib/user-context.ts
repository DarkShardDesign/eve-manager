import { AsyncLocalStorage } from "node:async_hooks";

type UserStore = { userId: number };

const als = new AsyncLocalStorage<UserStore>();

export const LOCAL_USER_ID = 1;

export function runWithUser<T>(userId: number, fn: () => T): T {
  return als.run({ userId }, fn);
}

export function tryCurrentUserId(): number | null {
  return als.getStore()?.userId ?? null;
}

export function currentUserId(): number {
  const id = tryCurrentUserId();
  if (id) return id;
  return LOCAL_USER_ID;
}