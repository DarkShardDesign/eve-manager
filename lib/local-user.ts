import type { NextRequest } from "next/server";
import { LOCAL_USER_ID, runWithUser } from "./user-context";

type RouteHandler<C = unknown> = (req: NextRequest, ctx: C) => Response | Promise<Response>;

export function withLocalUser<C>(handler: RouteHandler<C>): RouteHandler<C> {
  return (req, ctx) => runWithUser(LOCAL_USER_ID, () => handler(req, ctx));
}