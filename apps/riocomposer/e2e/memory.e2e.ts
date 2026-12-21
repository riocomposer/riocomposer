import { copyWorkspace, examplesDir, RioApp } from "@riocomposer/testing";
import { expect, it } from "vitest";

it("reopens the selected project and divider after quitting Rio", async () => {
  const workspace = copyWorkspace(examplesDir(), {
    projects: ["agent-backends", "workspace-memory"],
  });
  const first = await RioApp.launch({ workspace });
  try {
    await first.click({
      role: "button",
      name: "workspace-memory ok",
      in: { widget: "rio.workspace" },
    });
    await first.whenIdle();
    await first.drag(
      { title: "Drag to resize the names column" },
      { by: { x: 40, y: 0 } },
    );
    await first.whenIdle();
  } finally {
    await first.close();
  }
  const reopened = await RioApp.launch({ home: first.home });
  try {
    await reopened.whenIdle();
    expect(await reopened.run("rio.editorState")).toMatchObject({
      project: "workspace-memory/main",
      namesWidth: 200,
    });
  } finally {
    await reopened.close();
  }
});
