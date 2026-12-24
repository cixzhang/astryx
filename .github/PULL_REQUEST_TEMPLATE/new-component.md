<!-- Use this template only when adding a new component to Core, Lab, or another package is the primary intent. A reviewer who has not seen the component should understand it from Demo and Usage alone. Write "None" or "Not applicable: <reason>" rather than deleting a row. -->

## What it is

<!-- One or two sentences: what the component does and who needs it. Then why composing existing components does not solve it. -->

- Package: <!-- core, lab, ... -->
- Closest existing components, and why they do not fit:
- Specification: <!-- the current record and decision that admit the component and its public API, or "none found" after searching -->

## Demo

<!-- Embed real-browser screenshots: the default, each variant, and the edge cases that matter (long content, empty, narrow container). Show light and dark. -->

| State   | Light | Dark |
| ------- | ----- | ---- |
| Default |       |      |

- Story: `apps/storybook/stories/<Name>.stories.tsx` <!-- add the preview link when there is one -->
- Showcase block: `packages/cli/assets/templates/blocks/components/<Name>/<Name>Showcase.tsx`

## Usage

<!-- Code a caller can paste and run, with imports from the published entry point. Show the smallest useful call first, then one realistic composition. Each example should match something in Demo. -->

```tsx
import {Name} from '@astryxdesign/core/Name';

<Name />;
```

### Public API

<!-- Every new export, and each prop that is not a standard passthrough. Say what each prop makes the caller decide. -->

| Export or prop | Type | Default | Why the caller needs it |
| -------------- | ---- | ------- | ----------------------- |
|                |      |         |                         |

## Shared modules

<!-- What the component is built on. List the Astryx components, hooks, utilities, and internal modules it imports. A new module that another component can import needs an owner's API decision (docs/contributing/pull-requests.md, item a). -->

| Module | Reused, changed, or new | What it does here |
| ------ | ----------------------- | ----------------- |
|        |                         |                   |

- Other components affected by a changed module:
- Logic written here that resembles a shared module, and why it is not shared:

## Considerations

<!-- State what the component does and how you checked it, not only "done". -->

| Area                   | Behavior | Checked by |
| ---------------------- | -------- | ---------- |
| Semantics and naming   |          |            |
| Keyboard and focus     |          |            |
| Screen reader output   |          |            |
| Astryx-owned strings   |          |            |
| Locale and scripts     |          |            |
| Right-to-left          |          |            |
| Theming and tokens     |          |            |
| Touch and small screen |          |            |
| Motion                 |          |            |
| Server rendering       |          |            |
| Bundle size            |          |            |

<!--
What each row asks:
- Semantics and naming: the rendered elements and roles, and where the accessible name comes from.
- Keyboard and focus: each key, the focus order, and where focus goes when something closes.
- Screen reader output: what is read, in what order, and with which screen reader and browser you heard it. Say so if nobody has listened yet.
- Astryx-owned strings: each new `en.json` key, and the prop for each string callers reword (docs/architecture/internationalization.md).
- Locale and scripts: formatting, sorting, `lang`, line breaking, and non-Latin text.
- Right-to-left: what mirrors, what does not, and how arrow keys behave (docs/design/bidirectionality.md).
- Theming and tokens: the theme targets and tokens used (docs/architecture/component-theming-surface.md).
- Touch and small screen: hit area, hover alternatives, and wrapping.
- Motion: what animates, and what reduced motion does.
- Server rendering: whether it needs `'use client'`, and any first-paint or hydration difference.
- Bundle size: the added size, and any new dependency.
-->

## Open questions and known gaps

<!-- Decisions a reviewer needs to make, alternatives you rejected and why, and anything unsupported or untested. -->

## Scope

Components: <!-- the components and modules this PR changes, comma-separated -->

<!-- Claim only what this change does, and check each claim you make against the case that would make it false. Do not list every path that keeps its earlier behavior: each path you list is one more claim that reviewers must verify. Where this template asks for a representative unchanged path, show one, and link a follow-up issue for the others. -->

- [ ] One component, or one family that only works together, is added.
- [ ] Unrelated fixes, cleanup, and changes to other components were removed or split.
- [ ] The component doc, story, showcase block, focused tests, and Changeset ship with it, or their absence is explained above.
- [ ] Public text and artifacts contain no internal Meta context.

## Testing

<!-- Commands and real-browser/state matrix. -->
