import type { UseModalResult } from "@riocomposer/ui";
import { describe, expect, it, vi } from "vitest";
import { DialogService } from "./DialogService";

describe("DialogService", () => {
  it("closes and settles an input dialog when the host cancels it", async () => {
    const dialogs = new DialogService();
    const closeModal = vi.fn();
    const modal: UseModalResult = {
      openModal: vi.fn(() => "modal-id"),
      closeModal,
      closeAllModals: vi.fn(),
      modalCount: 1,
    };
    dialogs.bind(modal);

    const result = dialogs.input("Authorization", { dialogId: "oauth" });
    dialogs.cancelInput("oauth");

    await expect(result).resolves.toBeUndefined();
    expect(closeModal).toHaveBeenCalledOnce();
    expect(closeModal).toHaveBeenCalledWith("modal-id");

    dialogs.cancelInput("oauth");
    expect(closeModal).toHaveBeenCalledOnce();
  });
});
