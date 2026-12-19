import test from "node:test";
import assert from "node:assert/strict";
import { journeyProgress, journeyStage, journeyCamera } from "../src/lib/journeyProgress.js";
test("scroll progress starts and ends exactly at the sticky frame boundaries",()=>{
  assert.equal(journeyProgress(82,4000,800,82),0);
  assert.equal(journeyProgress(-1518,4000,800,82),.5);
  assert.equal(journeyProgress(-3118,4000,800,82),1);
  assert.equal(journeyProgress(-9000,4000,800,82),1);
  assert.equal(journeyProgress(0,500,800,82),0);
});
test("five distinct stages and continuous reversible camera travel",()=>{
  for(let i=0;i<5;i++){
    assert.equal(journeyStage(i/4,5),i);
    assert.equal(journeyCamera(i/4).x,i*11);
  }
  let previous=-1;
  for(let i=0;i<=1000;i++){
    const x=journeyCamera(i/1000).x;
    assert.ok(x>=previous && x<=44);
    assert.ok(previous<0 || x-previous<.1);
    previous=x;
  }
  assert.equal(journeyCamera(.375).x,16.5);
  assert.equal(journeyCamera(NaN).x,0);
});
