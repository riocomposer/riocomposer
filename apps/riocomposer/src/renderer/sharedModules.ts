import * as core from "@riocomposer/core";
import * as sdk from "@riocomposer/sdk";
import * as ui from "@riocomposer/ui";
import * as lucide from "lucide-react";
import * as React from "react";
import * as JsxRuntime from "react/jsx-runtime";
import * as ReactDOM from "react-dom";
import * as ReactDOMClient from "react-dom/client";

/**
 * Modules extensions import from the host instead of bundling. Must match
 * UI_SHARED_MODULES in the main process's extension builder.
 */
export const installSharedModules = (): void => {
  (globalThis as Record<string, unknown>).__riocomposer_modules = {
    react: React,
    "react-dom": ReactDOM,
    "react-dom/client": ReactDOMClient,
    "react/jsx-runtime": JsxRuntime,
    "react/jsx-dev-runtime": JsxRuntime,
    "@riocomposer/ui": ui,
    "@riocomposer/core": core,
    "@riocomposer/sdk": sdk,
    "lucide-react": lucide,
  };
};
