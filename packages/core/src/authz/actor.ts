/**
 * Authorization primitives shared by the frontend and the backend.
 *
 * The framework's authorization vocabulary is a set of typed permission
 * strings. An {@link Actor} bundles the current user with their resolved
 * permissions and a `can()` helper. Apps supply their own `TPermission` union
 * (e.g. `"ticket:update" | "group:manage"`); the framework never knows about
 * roles or groups — those live behind the app's authz controller.
 */

export type Actor<TUser = unknown, TPermission extends string = string> = {
  /** The authenticated user this actor represents. */
  user: TUser;
  /** The actor's fully-resolved set of permissions. */
  permissions: ReadonlySet<TPermission>;
  /** Returns true when the actor holds the given permission. */
  can: (permission: TPermission) => boolean;
};

/**
 * Build an {@link Actor} from a user and a list of resolved permissions.
 */
export function createActor<TUser, TPermission extends string = string>(
  user: TUser,
  permissions: Iterable<TPermission>,
): Actor<TUser, TPermission> {
  const set = new Set(permissions);
  return {
    user,
    permissions: set,
    can: (permission) => set.has(permission),
  };
}

/**
 * A policy is a pure predicate over an actor and a single resource. Policies
 * are defined once in shared `common` code and imported by both the frontend
 * (to disable actions) and the backend (to return 403), keeping object-level
 * authorization rules in a single source of truth.
 */
export type Policy<
  TResource,
  TUser = unknown,
  TPermission extends string = string,
> = (actor: Actor<TUser, TPermission>, resource: TResource) => boolean;
