import {test} from "node:test";
import assert from "node:assert/strict";
import {initialWatchOptions,readCurrentModel} from "../src/current-model.ts";
import {defaults} from "../src/watch-options.ts";
import {isTheme} from "../src/theme.ts";
const models=[{model:"real",title:"Real",efforts:["low","high"],defaultEffort:"low"}];
test("current thread model overrides last saved model but preserves scheduling",()=>{const o=initialWatchOptions(readCurrentModel({model:"real",reasoningEffort:"high"}),{...defaults,mode:"weekly",weeklyCap:70,model:"old",effort:"low"},models);assert.equal(o.model,"real");assert.equal(o.effort,"high");assert.equal(o.weeklyCap,70);});
test("missing thread metadata does not invent a selection",()=>{assert.equal(initialWatchOptions(readCurrentModel({}),undefined,models).model,"");assert.equal(initialWatchOptions(readCurrentModel({model:"real"}),undefined,models).effort,"");});
test("theme validation",()=>{for(const t of ["system","light","dark"])assert.equal(isTheme(t),true);for(const t of ["auto",null,123])assert.equal(isTheme(t),false);});
