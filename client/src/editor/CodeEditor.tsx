import { useEffect, useRef } from "react";
import { monaco } from "./monaco";

interface Props { value: string; /** Fixed for the life of the editor, so its undo never mixes two languages. */ language: "cpp" | "python"; onChange(v: string): void; error: { message: string; line: number } | null }
export function CodeEditor({ value, language, onChange, error }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<ReturnType<typeof monaco.editor.create> | null>(null);
  const change = useRef(onChange);
  change.current = onChange;
  const first = useRef(value);

  useEffect(() => {
    const e = monaco.editor.create(host.current!, {
      value: first.current, language, theme: "protolab", automaticLayout: true, minimap: { enabled: false }, fontFamily: '"IBM Plex Mono", monospace',
      fontSize: 13, tabSize: language === "python" ? 4 : 2, insertSpaces: true, detectIndentation: false, scrollBeyondLastLine: false, padding: { top: 10 }, ariaLabel: language === "python" ? "Python code" : "Sketch code", fixedOverflowWidgets: true,
    });
    editor.current = e;
    const sub = e.onDidChangeModelContent(() => change.current(e.getValue()));
    void document.fonts.ready.then(() => monaco.editor.remeasureFonts());
    return () => { sub.dispose(); e.getModel()?.dispose(); e.dispose(); editor.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { const e = editor.current; if (!e || e.getValue() === value) return;
    // Replace as an edit, not setValue, so Ctrl+Z in the editor brings the old code back.
    const m = e.getModel()!;
    e.pushUndoStop(); e.executeEdits("protolab", [{ range: m.getFullModelRange(), text: value }]); e.pushUndoStop();
  }, [value]);
  useEffect(() => {
    const e = editor.current, m = e?.getModel();
    if (!e || !m) return;
    const line = error ? Math.min(error.line, m.getLineCount()) : 1;
    monaco.editor.setModelMarkers(m, "protolab", error
      ? [{ severity: monaco.MarkerSeverity.Error, message: error.message, startLineNumber: line, endLineNumber: line, startColumn: m.getLineFirstNonWhitespaceColumn(line) || 1, endColumn: m.getLineMaxColumn(line) }] : []);
    if (error) e.revealLineInCenterIfOutsideViewport(line);
  }, [error]);
  return <div ref={host} className="h-full" data-testid="code-editor" />;
}
