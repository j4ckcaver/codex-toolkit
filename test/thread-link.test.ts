import { test } from "node:test";
import assert from "node:assert/strict";
import { codexThreadUrl } from "../src/thread-link.ts";
test("creates a fixed-scheme link for a UUID",()=>{
  assert.equal(codexThreadUrl("01234567-89ab-cdef-0123-456789abcdef"),"codex://threads/01234567-89ab-cdef-0123-456789abcdef");
});
test("rejects arbitrary paths, URLs, queries and non-string IDs",()=>{
  for(const value of [null,123,"https://example.com","new","01234567-89ab-cdef-0123-456789abcdef?x=1","../new"]) assert.throws(()=>codexThreadUrl(value),/Invalid Codex thread ID/);
});
