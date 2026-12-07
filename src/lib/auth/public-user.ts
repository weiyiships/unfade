import type { User } from "@/lib/db/users";

/** What the client may see of an account: never the email or password hash. */
export type PublicUser = { id: string; name: string };

export const toPublicUser = (user: User): PublicUser => ({
  id: user.id,
  name: user.name,
});
