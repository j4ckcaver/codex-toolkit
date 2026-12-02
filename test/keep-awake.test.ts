import {test} from "node:test";
import assert from "node:assert/strict";
import {KeepAwake} from "../src/keep-awake.ts";
test("one blocker, allows display sleep, releases on disable",()=>{
  let starts=0,stops=0;const ids=new Set<number>();
  const awake=new KeepAwake({start(type){assert.equal(type,"prevent-app-suspension");ids.add(++starts);return starts;},stop(id){stops++;return ids.delete(id);},isStarted(id){return ids.has(id);}});
  assert.equal(awake.active,false);assert.equal(awake.set(true),true);assert.equal(awake.set(true),true);assert.equal(starts,1);
  assert.equal(awake.set(false),false);assert.equal(awake.set(false),false);assert.equal(stops,1);
  awake.set(true);assert.equal(starts,2);awake.set(false);assert.equal(stops,2);
});
test("reports failed blocker activation",()=>{const awake=new KeepAwake({start(){return 1;},stop(){return false;},isStarted(){return false;}});assert.throws(()=>awake.set(true),/could not be started/);assert.equal(awake.active,false);});
