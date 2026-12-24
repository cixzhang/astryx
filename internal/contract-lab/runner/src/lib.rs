// Copyright (c) Meta Platforms, Inc. and affiliates.

//! Runs contracts: systems, behaviors, and the components they compose. The
//! Rust half of a pair with `runner.mjs`: the same functions in the same
//! order. Neither names a component or a behavior.

use device_sim::cond::{eval, source, truthy, Scope};
use device_sim::json::Json;
use std::collections::{BTreeMap, VecDeque};

type Pairs = Vec<(String, Json)>;

fn put(pairs: &mut Pairs, key: &str, value: Json) {
    pairs.retain(|(k, _)| k != key);
    pairs.push((key.to_string(), value));
}

fn find(pairs: &[(String, Json)], key: &str) -> Option<Json> {
    pairs.iter().find(|(k, _)| k == key).map(|(_, v)| v.clone())
}

fn texts(list: Option<&Json>) -> Vec<String> {
    list.map(|l| l.arr().iter().map(|x| x.text()).collect()).unwrap_or_default()
}

struct Module {
    name: String,
    active: bool,
    state: String,
}

struct Instance {
    id: String,
    component: String,
    props: Pairs,
    presentation: Option<String>,
    modules: Vec<Module>,
    calls: Vec<Json>,
    effects: Vec<String>,
}

struct Timer {
    inst: usize,
    module: String,
    id: String,
    at: f64,
    order: u64,
    fires: String,
}

struct Event {
    inst: usize,
    module: String,
    name: String,
    payload: Pairs,
}

#[derive(Debug, PartialEq)]
pub struct View {
    pub open: bool,
    pub presentation: Option<String>,
    pub calls: Vec<String>,
}

pub struct World<'a> {
    lab: &'a Json,
    facts: Json,
    now: f64,
    order: u64,
    timers: Vec<Timer>,
    queue: VecDeque<Event>,
    mounted: Vec<Instance>,
    members: BTreeMap<String, Vec<(usize, String)>>,
}

/// Device facts, for a candidate's needs.
struct Facts<'a>(&'a Json);
impl Scope for Facts<'_> {
    fn value(&self, src: &str) -> Option<Json> {
        self.0.get(src.strip_prefix("device.")?).cloned()
    }
}

/// What a component's bindings read: its props, its named bindings, and what
/// its modules provide.
struct Bindings<'a, 'w>(&'a World<'w>, usize);
impl Scope for Bindings<'_, '_> {
    fn value(&self, src: &str) -> Option<Json> {
        let Bindings(world, inst) = self;
        let mut path = src.split('.');
        let (kind, id) = (path.next()?, path.next()?);
        match kind {
            "prop" => find(&world.mounted[*inst].props, id),
            "let" => bound(world.contract(*inst).get("bindings")?.get(id)?, self),
            "module" => {
                let m = world.mounted[*inst].modules.iter().find(|m| m.name == id)?;
                let states = texts(world.behavior(id).get("provides")?.get(path.next()?));
                Some(Json::Bool(m.active && states.contains(&m.state)))
            }
            _ => None,
        }
    }
}

/// What a machine's conditions read: its ports, the event, and the systems.
struct Machine<'a, 'w>(&'a World<'w>, &'a Event);
impl Scope for Machine<'_, '_> {
    fn value(&self, src: &str) -> Option<Json> {
        let Machine(world, event) = self;
        let mut path = src.split('.');
        let (kind, id) = (path.next()?, path.next()?);
        match kind {
            "port" => world.port(event.inst, &event.module, id),
            "event" => find(&event.payload, id),
            "system" => Some(Json::Bool(world.members[id].iter().any(|(i, _)| *i != event.inst))),
            _ => None,
        }
    }
}

/// A binding is a source, a condition, or a list of `{when, use}` arms.
fn bound(value: &Json, scope: &dyn Scope) -> Option<Json> {
    match value {
        Json::Str(s) => source(scope, s),
        Json::Arr(arms) => {
            let arm = arms.iter().find(|a| a.get("when").is_none_or(|w| eval(scope, w)))?;
            bound(arm.get("use")?, scope)
        }
        cond => Some(Json::Bool(eval(scope, cond))),
    }
}

/// The candidates a device can drive: all of them, or the best one.
pub fn resolve(lab: &Json, component: &Json, facts: &Json) -> Vec<(String, Vec<String>)> {
    let pairing = lab.get("pairing").expect("pairing");
    let candidate = |c: &str| pairing.get("candidates").and_then(|x| x.get(c)).expect("candidate");
    let mut picks = vec![];
    for (slot, offered) in component.get("offers").map(|o| o.obj()).unwrap_or(&[]) {
        let mut fits: Vec<String> = texts(Some(offered));
        fits.retain(|c| candidate(c).get("needs").is_some_and(|n| eval(&Facts(facts), n)));
        fits.sort_by_key(|c| std::cmp::Reverse(candidate(c).num("fit").unwrap_or(0.0) as i64));
        if pairing.get("slots").and_then(|s| s.str(slot)) != Some("union") {
            fits.truncate(1);
        }
        picks.push((slot.clone(), fits));
    }
    picks
}

impl<'a> World<'a> {
    pub fn new(lab: &'a Json, device: &str) -> World<'a> {
        let systems = lab.get("systems").expect("systems").obj();
        World {
            lab,
            facts: lab.get("devices").and_then(|d| d.get(device)).expect("device").clone(),
            now: 0.0,
            order: 0,
            timers: vec![],
            queue: VecDeque::new(),
            mounted: vec![],
            members: systems.iter().map(|(name, _)| (name.clone(), vec![])).collect(),
        }
    }

    fn behavior(&self, name: &str) -> &'a Json {
        self.lab.get("behaviors").and_then(|b| b.get(name)).expect("behavior")
    }

    fn state(&self, name: &str, state: &str) -> &'a Json {
        self.behavior(name).get("machine").and_then(|m| m.get("states")).and_then(|s| s.get(state)).expect("state")
    }

    fn contract(&self, inst: usize) -> &'a Json {
        self.lab.get("components").and_then(|c| c.get(&self.mounted[inst].component)).expect("component")
    }

    fn uses(&self, inst: usize) -> &'a [(String, Json)] {
        self.contract(inst).get("uses").expect("uses").obj()
    }

    fn port(&self, inst: usize, module: &str, id: &str) -> Option<Json> {
        let (_, used) = self.uses(inst).iter().find(|(n, _)| n == module)?;
        bound(used.get("bind")?.get(id)?, &Bindings(self, inst))
    }

    fn index(&self, id: &str) -> usize {
        self.mounted.iter().position(|i| i.id == id).expect("mounted")
    }

    fn push(&mut self, inst: usize, module: &str, name: &str, payload: Pairs) {
        self.queue.push_back(Event { inst, module: module.into(), name: name.into(), payload });
    }

    fn act(&mut self, inst: usize, module: &str, action: &str) {
        let (verb, arg) = action.split_once(':').unwrap_or((action, ""));
        match verb {
            "emit" => self.wire(inst, &format!("{module}.{arg}"), &vec![]),
            "start" | "stop" => {
                self.timers.retain(|t| !(t.inst == inst && t.module == module && t.id == arg));
                if verb == "start" {
                    let timer = self.behavior(module).get("timers").and_then(|t| t.get(arg)).expect("timer");
                    let after = timer.str("after").and_then(|a| a.strip_prefix("port.")).expect("after");
                    let ms = self.port(inst, module, after).and_then(|v| v.as_num()).expect("milliseconds");
                    let fires = timer.str("fires").expect("fires").to_string();
                    self.order += 1;
                    self.timers.push(Timer { inst, module: module.into(), id: arg.into(), at: self.now + ms, order: self.order, fires });
                }
            }
            "call" => {
                let value = arg.split_once('(').expect("argument").1.trim_end_matches(')');
                let value = source(&Facts(&self.facts), &format!("const:{value}")).expect("constant");
                self.mounted[inst].calls.push(value);
            }
            "join" | "leave" => {
                let system = self.lab.get("systems").and_then(|s| s.get(arg)).expect("system");
                let room = system.num("room").map(|n| n as usize).unwrap_or(usize::MAX);
                let list = self.members.get_mut(arg).expect("system");
                list.retain(|(i, _)| *i != inst);
                if verb == "join" {
                    let over = (list.len() + 1).saturating_sub(room);
                    let out: Vec<(usize, String)> = list.drain(..over).collect();
                    list.push((inst, module.to_string()));
                    for (i, name) in out {
                        self.push(i, &name, system.str("evicts").expect("evicts"), vec![]);
                    }
                }
            }
            _ => self.mounted[inst].effects.push(action.to_string()),
        }
    }

    fn wire(&mut self, inst: usize, from: &str, payload: &Pairs) {
        let targets = texts(self.contract(inst).get("wires").and_then(|w| w.get(from)));
        for to in targets {
            let (module, event) = to.split_once('.').expect("target");
            self.push(inst, module, event, payload.clone());
        }
    }

    fn step(&mut self, event: Event) {
        let Some(m) = self.mounted[event.inst].modules.iter().position(|m| m.name == event.module && m.active) else { return };
        let state = self.mounted[event.inst].modules[m].state.clone();
        let from = self.state(&event.module, &state);
        let arms = from.get("on").and_then(|o| o.get(&event.name)).map(|a| a.arr()).unwrap_or(&[]);
        let scope = Machine(self, &event);
        let Some(arm) = arms.iter().find(|a| a.get("when").is_none_or(|w| eval(&scope, w))) else { return };
        let to = arm.str("to").filter(|t| *t != state);
        let mut actions = vec![];
        if to.is_some() {
            actions.extend(texts(from.get("exit")));
        }
        actions.extend(texts(arm.get("do")));
        if let Some(to) = to {
            actions.extend(texts(self.state(&event.module, to).get("entry")));
            self.mounted[event.inst].modules[m].state = to.to_string();
        }
        for a in actions {
            self.act(event.inst, &event.module, &a);
        }
    }

    fn settle(&mut self) {
        let mut turns = 0;
        while let Some(event) = self.queue.pop_front() {
            turns += 1;
            assert!(turns <= 1000, "the wiring never settles");
            self.step(event);
        }
    }

    /// Starts what the device now drives before it ends what it no longer does.
    fn reconcile(&mut self, inst: usize) {
        let picks = resolve(self.lab, self.contract(inst), &self.facts);
        let picked: Vec<String> = picks.into_iter().flat_map(|(_, p)| p).collect();
        let presents = self.contract(inst).get("presents").expect("presents").obj();
        self.mounted[inst].presentation = presents.iter().map(|(c, _)| c.clone()).find(|c| picked.contains(c));
        let mut ended = vec![];
        for (i, (name, used)) in self.uses(inst).iter().enumerate() {
            let wanted = texts(used.get("for")).iter().any(|c| picked.contains(c));
            let initial = self.behavior(name).path("machine.initial").expect("initial").text();
            let module = &mut self.mounted[inst].modules[i];
            if wanted && !module.active {
                *module = Module { name: name.clone(), active: true, state: initial };
            } else if !wanted && module.active {
                ended.push(i);
            }
        }
        for i in &ended {
            let name = self.mounted[inst].modules[*i].name.clone();
            self.push(inst, &name, "detach", vec![]);
        }
        self.settle();
        for i in ended {
            self.mounted[inst].modules[i].active = false;
            let name = self.mounted[inst].modules[i].name.clone();
            self.timers.retain(|t| !(t.inst == inst && t.module == name));
        }
    }

    pub fn mount(&mut self, id: &str, component: &str, props: &[(String, Json)]) {
        let contract = self.lab.get("components").and_then(|c| c.get(component)).expect("component");
        let mut all = contract.get("defaults").expect("defaults").obj().to_vec();
        for (k, v) in props {
            put(&mut all, k, v.clone());
        }
        let names: Vec<String> = contract.get("uses").expect("uses").obj().iter().map(|(n, _)| n.clone()).collect();
        let modules = names.iter().map(|n| Module { name: n.clone(), active: false, state: String::new() }).collect();
        self.mounted.push(Instance { id: id.into(), component: component.into(), props: all, presentation: None, modules, calls: vec![], effects: vec![] });
        let inst = self.mounted.len() - 1;
        self.reconcile(inst);
        for name in names {
            self.push(inst, &name, "mount", vec![]);
        }
        self.settle();
    }

    /// `a.trigger.enter` for a part, `page.dismiss-key` for the page.
    pub fn send(&mut self, target: &str, payload: &Pairs) {
        let (id, event) = target.split_once('.').expect("target");
        let sender = (id != "page").then(|| self.index(id));
        let key = if sender.is_some() { format!("*.{}", event.split_once('.').expect("event").1) } else { event.to_string() };
        for (system, def) in self.lab.get("systems").expect("systems").obj() {
            let Some(route) = def.get("routes").and_then(|r| r.get(&key)) else { continue };
            let read = Event { inst: usize::MAX, module: String::new(), name: event.into(), payload: payload.clone() };
            if route.get("unless").is_some_and(|c| eval(&Machine(self, &read), c)) {
                continue;
            }
            let mut heard = self.members[system].clone();
            match route.str("to") {
                Some("top") => heard = heard.pop().into_iter().collect(),
                Some("others") => heard.retain(|(i, _)| Some(*i) != sender),
                _ => {}
            }
            for (inst, name) in heard {
                self.push(inst, &name, route.str("as").unwrap_or(event), payload.clone());
            }
        }
        if let Some(inst) = sender {
            self.wire(inst, event, payload);
        }
        self.settle();
    }

    pub fn wait(&mut self, ms: f64) {
        let end = self.now + ms;
        loop {
            let due = self.timers.iter().enumerate().filter(|(_, t)| t.at <= end);
            let next = due.min_by(|(_, a), (_, b)| a.at.total_cmp(&b.at).then(a.order.cmp(&b.order))).map(|(i, _)| i);
            let Some(i) = next else { break };
            let t = self.timers.remove(i);
            self.now = t.at;
            self.push(t.inst, &t.module, &t.fires, vec![]);
            self.settle();
        }
        self.now = end;
    }

    pub fn set(&mut self, id: &str, props: &[(String, Json)]) {
        let inst = self.index(id);
        for (k, v) in props {
            put(&mut self.mounted[inst].props, k, v.clone());
        }
        for (name, used) in self.uses(inst) {
            for (port, _) in used.get("bind").expect("bind").obj() {
                self.push(inst, name, &format!("port:{port}"), vec![]);
            }
        }
        self.settle();
    }

    pub fn device(&mut self, name: &str) {
        self.facts = self.lab.get("devices").and_then(|d| d.get(name)).expect("device").clone();
        for inst in 0..self.mounted.len() {
            self.reconcile(inst);
        }
    }

    pub fn view(&self, id: &str) -> View {
        let inst = self.index(id);
        let m = &self.mounted[inst];
        let shown = m.presentation.as_ref().and_then(|p| self.contract(inst).get("presents")?.get(p));
        View {
            open: truthy(&shown.and_then(|s| bound(s, &Bindings(self, inst)))),
            presentation: m.presentation.clone(),
            calls: m.calls.iter().map(|c| c.text()).collect(),
        }
    }
}

/// Plays one trace. Returns every difference.
pub fn play(lab: &Json, component: &str, trace: &Json) -> Vec<String> {
    let mut world = World::new(lab, trace.str("device").expect("device"));
    let mut out = vec![];
    match trace.get("props") {
        Some(props) => props.obj().iter().for_each(|(id, p)| world.mount(id, component, p.obj())),
        None => world.mount("a", component, &[]),
    }
    for (i, s) in trace.get("steps").expect("steps").arr().iter().enumerate() {
        if let Json::Str(target) = s {
            world.send(target, &vec![]);
        } else if let Some(target) = s.str("do") {
            world.send(target, &s.obj().iter().filter(|(k, _)| k != "do").cloned().collect());
        } else if let Some(ms) = s.num("wait") {
            world.wait(ms);
        } else if let Some(set) = s.get("set") {
            set.obj().iter().for_each(|(id, p)| world.set(id, p.obj()));
        } else if let Some(device) = s.str("device") {
            world.device(device);
        } else {
            for (field, by) in s.obj() {
                for (id, want) in by.obj() {
                    let v = world.view(id);
                    let same = match field.as_str() {
                        "expect" => want.text() == if v.open { "open" } else { "closed" },
                        "presentation" => v.presentation == Some(want.text()),
                        "calls" => v.calls == texts(Some(want)),
                        _ => false,
                    };
                    if !same {
                        out.push(format!("step {}, {id} {field}: wanted {want}, got {v:?}", i + 1));
                    }
                }
            }
        }
    }
    out
}
