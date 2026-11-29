/** Unknown /api/* paths return a JSON 404 instead of falling through to the SPA's index.html. */
import type { Env } from "../_shared/env";
import { fail } from "../_shared/http";

export const onRequest: PagesFunction<Env> = async () => fail(404, "not_found");
