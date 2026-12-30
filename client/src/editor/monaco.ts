// Bundled locally: the usual React wrapper would fetch the editor from a CDN and break offline use.
import * as monaco from "monaco-editor/editor/editor.api.js";
import "monaco-editor/features/register.all.js";
import "monaco-editor/languages/definitions/cpp/register.js";
import "monaco-editor/languages/definitions/python/register.js";
import EditorWorker from "monaco-editor/editor/editor.worker.js?worker";

self.MonacoEnvironment = { getWorker: () => new EditorWorker() };
monaco.editor.defineTheme("protolab", {
  base: "vs-dark", inherit: true,
  rules: [{ token: "comment", foreground: "7f8f9f" }, { token: "keyword", foreground: "f5b83d" }, { token: "number", foreground: "7cc4ff" }, { token: "string", foreground: "7be0ad" }],
  colors: { "editor.background": "#1b2128", "editorLineNumber.foreground": "#8593a1", "editorGutter.background": "#1b2128" },
});
export { monaco };
