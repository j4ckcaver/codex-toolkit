import { build } from "esbuild";
import { mkdir, copyFile } from "node:fs/promises";
await mkdir("dist/desktop",{recursive:true});
await Promise.all([
  build({entryPoints:["desktop/main.ts"],bundle:true,platform:"node",format:"cjs",target:"node22",external:["electron"],outfile:"dist/desktop/main.cjs"}),
  build({entryPoints:["desktop/renderer.tsx"],bundle:true,platform:"browser",format:"iife",target:"chrome120",outfile:"dist/desktop/renderer.js",jsx:"automatic",define:{"process.env.NODE_ENV":JSON.stringify("production")}})
]);
await Promise.all([
  copyFile("desktop/index.html","dist/desktop/index.html"),
  copyFile("desktop/preload.cjs","dist/desktop/preload.cjs"),
  copyFile("desktop/logo.svg","dist/desktop/logo.svg")
]);
