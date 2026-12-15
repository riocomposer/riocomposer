import { describe, expect, it } from "vitest";
import { type Actor, createActor, type Policy } from "./actor";

type TestPermission = "ticket:update" | "ticket:update:any" | "group:manage";
type TestUser = { id: number; name: string };

describe("createActor", () => {
  it("exposes the user and resolved permissions", () => {
    const user: TestUser = { id: 1, name: "Ada" };
    const actor = createActor<TestUser, TestPermission>(user, [
      "ticket:update",
    ]);

    expect(actor.user).toBe(user);
    expect(actor.can("ticket:update")).toBe(true);
    expect(actor.can("group:manage")).toBe(false);
  });

  it("deduplicates permissions into a set", () => {
    const actor = createActor<TestUser, TestPermission>(
      { id: 1, name: "Ada" },
      ["ticket:update", "ticket:update", "group:manage"],
    );

    expect(actor.permissions.size).toBe(2);
  });

  it("works as the actor argument to a shared policy", () => {
    type Ticket = { id: number; assigneeId?: number };
    const canUpdate: Policy<Ticket, TestUser, TestPermission> = (
      actor,
      ticket,
    ) =>
      actor.can("ticket:update") &&
      (ticket.assigneeId === actor.user.id || actor.can("ticket:update:any"));

    const owner = createActor<TestUser, TestPermission>(
      { id: 7, name: "Owner" },
      ["ticket:update"],
    );
    const admin = createActor<TestUser, TestPermission>(
      { id: 9, name: "Admin" },
      ["ticket:update", "ticket:update:any"],
    );

    expect(canUpdate(owner, { id: 1, assigneeId: 7 })).toBe(true);
    expect(canUpdate(owner, { id: 1, assigneeId: 99 })).toBe(false);
    expect(canUpdate(admin, { id: 1, assigneeId: 99 })).toBe(true);
  });

  it("produces an actor assignable to the Actor type", () => {
    const actor: Actor<TestUser, TestPermission> = createActor(
      { id: 1, name: "Ada" },
      [],
    );
    expect(actor.can("ticket:update")).toBe(false);
  });
});
