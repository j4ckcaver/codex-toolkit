import {test} from "node:test";
import assert from "node:assert/strict";
import {remainingPercent} from "../src/usage-display.ts";
test("usage display shows remaining quota",()=>{assert.equal(remainingPercent(31),69);assert.equal(remainingPercent(100),0);assert.equal(remainingPercent(0),100);assert.equal(remainingPercent(40.5),59.5);});
test("display clamps out-of-range percentages",()=>{assert.equal(remainingPercent(101),0);assert.equal(remainingPercent(-1),100);assert.throws(()=>remainingPercent(NaN));});
