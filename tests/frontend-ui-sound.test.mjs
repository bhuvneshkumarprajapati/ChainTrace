import { test } from "node:test";
import assert from "node:assert/strict";
import { createUiSound, isAudibleActivation } from "../src/lib/uiSound.js";

function activation(overrides = {}) {
  const target = { closest: () => null, matches: () => false };
  return { isTrusted: true, button: 0, defaultPrevented: false, target: { closest: () => target }, ...overrides };
}
test("only genuine enabled button/link activations play", () => {
  assert.equal(isAudibleActivation(activation()), true);
  assert.equal(isAudibleActivation(activation({ isTrusted:false })), false);
  assert.equal(isAudibleActivation(activation({ button:2 })), false);
  assert.equal(isAudibleActivation(activation({ target:{ closest:()=>null } })), false);
  assert.equal(isAudibleActivation(activation({ target:{ closest:()=>({ closest:()=>({}), matches:()=>false }) } })), false);
  assert.equal(isAudibleActivation(activation({ target:{ closest:()=>({ closest:()=>null, matches:()=>true }) } })), false);
});
function fixture(suspended = false) {
  const stats = { created:0, started:0, stopped:0, closed:0, pitch:[], envelope:[] };
  const param = (history) => ({ setValueAtTime(value,time){history.push([value,time]);}, exponentialRampToValueAtTime(value,time){history.push([value,time]);} });
  let resume;
  const ctx = { state:suspended?"suspended":"running", currentTime:0, destination:{},
    createOscillator(){ return { frequency:param(stats.pitch), connect(){}, disconnect(){}, start(){ stats.started++; }, stop(){ stats.stopped++; } }; },
    createGain(){ return { gain:param(stats.envelope), connect(){}, disconnect(){} }; },
    resume(){ return new Promise(resolve=>{ resume=()=>{ctx.state="running";resolve();}; }); },
    async close(){ stats.closed++; ctx.state="closed"; }
  };
  const engine = createUiSound(()=>{ stats.created++; return ctx; });
  return { engine, stats, resume:()=>resume() };
}
test("sound is lazy, mute stops active sounds, and rapid taps replace the prior tone", async () => {
  const {engine,stats}=fixture();
  assert.equal(stats.created,0);
  await engine.play();
  assert.equal(stats.started,1);
  await engine.play();
  assert.equal(stats.started,2);
  assert.equal(stats.stopped,3);
  engine.setEnabled(false);
  await engine.play();
  assert.equal(stats.started,2);
  engine.dispose();
  assert.equal(stats.closed,1);
});
test("muting while browser audio is resuming cannot emit a delayed tone", async () => {
  const {engine,stats,resume}=fixture(true);
  const pending=engine.play();
  engine.setEnabled(false);
  resume();
  await pending;
  assert.equal(stats.started,0);
  engine.dispose();
});
test("unsupported browser audio leaves navigation unaffected", async () => {
  const engine=createUiSound(()=>null);
  await engine.play();
  engine.dispose();
});

test("impact sound uses a bounded short descending pitch and gain envelope", async () => {
  const {engine,stats}=fixture();
  await engine.play();
  assert.deepEqual(stats.pitch, [[185,0],[48,.16]]);
  assert.ok(stats.envelope.every(([value]) => value > 0 && value <= .16));
  assert.equal(Math.max(...stats.envelope.map(([value]) => value)), .16);
  assert.equal(stats.envelope.at(-1)[1], .21);
  engine.dispose();
});
