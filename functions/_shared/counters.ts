import type { Env } from "./env";

export type CounterName =
  | "games_started"
  | "games_finished"
  | "caught_sum"
  | "contacts_created"
  | "pledge_taps"
  | "pledge_undos"
  | "interest_taps";

/** Prepared statement that adds `by` to an anonymous counter (creating it if needed). */
export function bump(env: Env, name: CounterName, by = 1): D1PreparedStatement {
  return env.DB.prepare(
    "INSERT INTO counters (name, value) VALUES (?1, ?2) " +
      "ON CONFLICT (name) DO UPDATE SET value = value + excluded.value",
  ).bind(name, by);
}
