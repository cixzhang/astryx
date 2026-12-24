// Copyright (c) Meta Platforms, Inc. and affiliates.

//! Plays the lab's traces, and holds the lab's simple resolver to the device
//! simulator's.

use contract_lab::{play, resolve};
use device_sim::blocks::Blocks;
use device_sim::json::Json;
use device_sim::resolve::{pair, Rules};

fn read(path: &str) -> String {
    let path = format!("{}/{path}", env!("CARGO_MANIFEST_DIR"));
    std::fs::read_to_string(&path).unwrap_or_else(|_| panic!("{path} is missing: run node internal/contract-lab/build.mjs and node internal/device-sim/build.mjs --no-rust"))
}

#[test]
fn every_trace_passes() {
    let lab = Json::parse(&read("../__generated__/lab.json")).unwrap();
    let mut played = 0;
    let mut out = vec![];
    for (component, traces) in lab.get("traces").unwrap().obj() {
        for t in traces.arr() {
            played += 1;
            out.extend(play(&lab, component, t).into_iter().map(|d| format!("{component}, {}: {d}", t.str("name").unwrap())));
        }
    }
    println!("{played} traces");
    assert!(played > 0 && out.is_empty(), "{}", out.join("\n"));
}

#[test]
fn devices_and_picks_match_the_simulator() {
    let lab = Json::parse(&read("../__generated__/lab.json")).unwrap();
    let blocks = Blocks::parse(&read("../../device-sim/__generated__/blocks.json")).unwrap();
    let rules = Rules::from_blocks(&blocks);
    for device in device_sim::device::presets() {
        let facts = lab.get("devices").unwrap().get(&device.id).expect("a preset the lab lacks");
        assert_eq!(facts.to_string(), device.facts().to_string(), "{} facts", device.id);
        for (name, component) in lab.get("components").unwrap().obj() {
            let theirs = pair(&device, blocks.component(name).unwrap(), &rules);
            for (slot, mut ours) in resolve(&lab, component, facts) {
                let mut other = theirs.iter().find(|c| c.slot == slot).map(|c| c.picks.clone()).unwrap_or_default();
                ours.sort();
                other.sort();
                assert_eq!(ours, other, "{} {name} {slot}", device.id);
            }
        }
    }
}
