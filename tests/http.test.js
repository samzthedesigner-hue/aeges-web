import test from "node:test";
import assert from "node:assert/strict";
import {safeFetchUrl,safeUrl} from "../worker/lib/http.js";

test("safe browser data URLs accept ordinary HTTPS websites",()=>{
  assert.equal(safeUrl("https://example.com/path").hostname,"example.com");
});
test("server-side fetch validation rejects loopback and private IPv4 targets",()=>{
  for(const value of ["http://127.0.0.1","http://10.0.0.5","http://192.168.1.10","http://172.20.0.1","http://169.254.169.254"])assert.equal(safeFetchUrl(value),null,value);
});
test("server-side fetch validation rejects IP literals and IPv6 targets",()=>{
  for(const value of ["https://8.8.8.8","http://[::1]","http://[fd00::1]"])assert.equal(safeFetchUrl(value),null,value);
});
test("server-side fetch validation permits ordinary public hostnames",()=>{
  assert.equal(safeFetchUrl("https://www.example.org/resource").hostname,"www.example.org");
});
