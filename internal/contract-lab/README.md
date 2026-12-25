# Contract lab

An experiment. It asks whether a component can be a contract that any language
runs, rather than code each platform rewrites. Nothing ships from here.

The first slice is the layer system and Tooltip.

## The three parts

| Part      | What it is                                                                       | File                       |
| --------- | -------------------------------------------------------------------------------- | -------------------------- |
| System    | What is true between components: who is open, in what order, who hears Escape    | `contracts/systems.yaml`   |
| Behavior  | One state machine over ports. It names no component, part or platform            | `contracts/behaviors.yaml` |
| Component | The behaviors it uses, what feeds their ports, and what wires them to each other | `contracts/Tooltip.yaml`   |

A component offers candidates for each slot. The device's facts decide which
fit, and only the behaviors those candidates need are live. When the device
changes, the choice is made again: the new behaviors start, then the old ones
end.

The lab reads Tooltip's props, defaults, parts and offers from the contract
block in its spec, and the pairing rules from theirs. It restates none of them.

## Run it

```sh
node internal/device-sim/build.mjs --no-rust
node internal/contract-lab/build.mjs
cargo test --manifest-path internal/contract-lab/runner/Cargo.toml
pnpm vitest run --project ui packages/core/src/Tooltip/Tooltip.contractLab.test.tsx
```

`build.mjs` checks that every name resolves, plays the traces in JavaScript and
writes the file Rust reads. The Rust test plays the same traces, and holds
`devices.json` and the choices to the device simulator. The last command plays
them on the shipped Core Tooltip, then compares the two on random use.

## Structure as a result

`structure/` tests a stronger idea: nobody writes a component's structure. A
case lists parts in reading order, and what needs an element around them. The
resolver returns every smallest tree, or says why there is none.

```sh
node internal/contract-lab/structure/run.mjs
pnpm vitest run --project ui packages/core/src/__tests__/structure.contractLab.test.tsx
```

The second command compares the results with the elements Core renders. The
needs were written by hand while reading Core, so a match shows that the model
can express a structure, not that it would have found it unaided.

| Where it breaks                                      | Case                               |
| ---------------------------------------------------- | ---------------------------------- |
| Two needs overlap, and neither contains the other    | Label that wraps its control       |
| A need wants parts that are not next to each other   | Table with styled rows and columns |
| An element that is needed breaks someone else's need | Checkbox mark                      |
| An ancestor takes a fact away                        | Tooltip in a scroll area           |
| Several smallest trees, and nothing to choose by     | Banner                             |
| A part that appears changes what surrounds another   | Field with parts that come and go  |
| A device change rebuilds what a person was using     | Selector panel                     |
| Components cannot merge elements across their border | Switch                             |

## What it does not do

- Placement. A contract cannot yet say "flip when there is no room".
- `tip-long-press`, `tip-always` and `tip-described-only`, which Tooltip offers
  and no behavior serves. `build.mjs` lists them.
- `show()` pinning, detached triggers, nested layers and more than one document.
- Draw anything. Effects such as `show` are recorded, not played.
- Real browsers. The Core run uses jsdom, with popovers and focus visibility
  stubbed.
