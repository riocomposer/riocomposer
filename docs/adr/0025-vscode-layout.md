# 0025. The window is laid out like VS Code: four parts of tabs

- Status: Accepted
- Date: 2026-12-16

## Context
Riocomposer started as a workbench of "views": each left-bar entry was a whole screen, a dock of blocks the user could split, drag and maximize, saved per view. For a video editor this was the wrong shape. The Rio view had to hold everything at once, the agent panel sat outside every view as a special case, Settings replaced the whole screen, and nothing told a user where a widget would go. The user asked for VS Code's model, which they and most people using Rio already know.

## Decision
- The window has four **parts**: `left` (the side bar), `center`, `bottom` (the panel) and `right` (the side bar the agent's chats live in). Each holds 0..N **tabs**; every tab shows one widget. Parts resize, hide (not the center) and maximize. One layout for the whole app, saved in `layout.json` (format 3).
- The left bar's icons **are** the left part's tabs: clicking one shows it in the side bar, clicking the one showing hides the side bar. The gear at its bottom opens Settings as a center tab.
- A widget declares its `defaultPart` (and `order`); it is placed there the first time it is registered, once, so a widget the user closed stays closed. `layout.reset` places everything again.
- Tabs move between parts by dragging (pointer events and hit-testing, as before, because Monaco and iframes swallow native drag events) or with `layout.moveTab`.
- Each agent conversation is a tab of the chat widget. The conversations stay the truth (`AgentChatsState`); their tabs follow them, open next to the other chats, and the last one cannot close.
- A widget's `actions` show in its part's header while its tab is active (VS Code's view actions). The top bar keeps only adding a widget and showing or hiding the side parts. The status bar takes items at its left and right ends.
- What were views are widgets. `settings.views` is keyed by widget id: the left bar's `order`, widgets `hidden` from being placed on their own, and `overrides` (title, icon, description, `agentPrompt`). A prompt pinned to a widget is in play while that widget is on screen.
- Shortcuts: ⌘B the side bar, ⌘J the right part (it was the agent panel's), ⌥⌘J the bottom panel.

## Alternatives considered
- Keep views and only restyle them: leaves the agent panel and Settings as exceptions, and every view keeps reinventing a layout.
- Editor groups (splitting the center into several tab groups, as VS Code does): would show Viewport beside Inspector again, but adds back the split tree. Left for later; Inspector and the chats share the right part as tabs.

## Consequences
Users meet a layout they know, and the agent can describe and change it with a handful of commands (`workbench.getState`, `layout.addWidget`, `layout.moveTab`, `layout.togglePart`). Existing `layout.json` files (format 2) are not read: the app starts from the defaults once. The Home view, an empty arrangement, is gone. Wide widgets such as Prompts are cramped in a side part until they are moved or redesigned.
