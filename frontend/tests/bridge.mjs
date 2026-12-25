import ts from "typescript";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { resolve } from "node:path";

// Compare the Python signatures and isolated API responses with the actual TS interface.
const { methods, replies, events, options } = JSON.parse(
  readFileSync(0, "utf8"),
);
const code = ['import type {Bridge,ChatOptions} from "./src/chatApi";'];
function verify(type, data) {
  // A generic constraint checks required fields while allowing extra Python metadata.
  code.push(
    "(<T extends " + type + ">(x:T)=>x)(" + JSON.stringify(data) + ");",
  );
}
for (const [method, value] of replies)
  verify('Awaited<ReturnType<Bridge["' + method + '"]>>', value);
for (const [event, data] of events)
  verify('WindowEventMap["' + event + '"]["detail"]', data);
for (const option of options) verify("ChatOptions", option);
const config = ts.readConfigFile("tsconfig.json", ts.sys.readFile);
const parsed = ts.parseJsonConfigFileContent(
  config.config,
  ts.sys,
  process.cwd(),
);
const path = resolve("bridge-fixtures.ts");
const host = ts.createCompilerHost(parsed.options);
const read = host.readFile;
host.readFile = (file) =>
  resolve(file) === path ? code.join("\n") : read(file);
const program = ts.createProgram([path], parsed.options, host);
const errors = ts.getPreEmitDiagnostics(program);
assert.equal(errors.length, 0, ts.formatDiagnostics(errors, host));

// Include inherited methods from CodeBridge in the same strict signature check.
const source = program.getSourceFile(resolve("src/chatApi.ts"));
const bridge = source.statements.find(
  (n) => ts.isInterfaceDeclaration(n) && n.name.text === "Bridge",
);
const checker = program.getTypeChecker();
const signatures = checker.getTypeAtLocation(bridge).getProperties().map((member) => {
  const declaration = member.valueDeclaration;
  return [member.name, declaration.parameters.length];
});
assert.deepEqual(Object.fromEntries(signatures), methods);
