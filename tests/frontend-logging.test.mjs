import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { Linter } from "eslint";

// Only fixed, non-user-controlled error messages may reach the console.
// Raw Axios errors may contain credentials, request bodies and responses.
const rule = {
  meta: { schema: [], messages: { unsafe: "Do not log application data or raw errors." } },
  create(context) {
    return {
      Identifier(node) {
        if (node.name !== "console") return;
        const member = node.parent;
        const call = member.parent;
        if (member.type === "MemberExpression" && member.object === node &&
            !member.computed && member.property.name === "error" &&
            call.type === "CallExpression" && call.callee === member &&
            call.arguments.length === 1 && call.arguments[0].type === "Literal" &&
            typeof call.arguments[0].value === "string") return;
        context.report({ node, messageId: "unsafe" });
      }
    };
  }
};
const config = [{
  files: ["**/*.js", "**/*.jsx"],
  languageOptions: {
    ecmaVersion: "latest",
    sourceType: "module",
    parserOptions: { ecmaFeatures: { jsx: true } }
  },
  plugins: { privacy: { rules: { "safe-console": rule } } },
  rules: { "privacy/safe-console": "error" }
}];
const inspect = (source, filename = "src/pages/example.jsx") =>
  new Linter().verify(source, config, { filename });
test("rejects token, email, raw Axios error and scanned QR logging", () => {
  for (const source of [
    "console.log(response.data.token);",
    "console.log(email);",
    "console.error('Login failed', error);",
    "console.error(error);",
    "console.log(decodedText);",
    "window.console.error(error);",
    "console['error'](error);"
  ]) {
    const findings = inspect(source);
    assert.ok(findings.some(f => f.ruleId === "privacy/safe-console"), source);
  }
  assert.deepEqual(inspect("console.error('Request failed');"), []);
});
function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? files(path) : /\.(js|jsx)$/.test(path) ? [path] : [];
  });
}
test("frontend pages and API services never log dynamic data", () => {
  const paths = [...files("src/pages"), ...files("src/services")];
  assert.ok(paths.includes(join("src", "pages", "Login.jsx")));
  for (const path of paths) {
    const findings = inspect(readFileSync(path, "utf8"), path);
    assert.deepEqual(findings, [], path);
  }
});
