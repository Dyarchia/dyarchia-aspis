import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { yaml, yamlFrontmatter } from "@codemirror/lang-yaml";
import { HighlightStyle, bracketMatching, indentOnInput, syntaxHighlighting } from "@codemirror/language";
import { Compartment, EditorState, type Extension, RangeSetBuilder, Text } from "@codemirror/state";
import { Decoration, EditorView, drawSelection, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { CodeBlock, VisuallyHidden } from "@dyarchia/aspis";
import { useEffect, useId, useRef } from "react";

const language = (path: string): Extension => {
    if (path.endsWith(".json")) return json();
    if (/\.(m|c)?(t|j)sx?$/.test(path)) return javascript({ typescript: /\.(m|c)?tsx?$/.test(path), jsx: path.endsWith("x") });
    if (/\.ya?ml$/.test(path)) return yaml();
    return yamlFrontmatter({ content: markdown() });
};

/* Colors come from the active theme's tokens, so the editor follows dark and light like the rest of the app. */
const look = EditorView.theme({
    "&": { color: "var(--ink)", backgroundColor: "transparent", font: "var(--text-data)" },
    "&.cm-focused": { outline: "2px solid var(--focus)", outlineOffset: "calc(-1 * 2px)" },
    ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "1.7" },
    ".cm-content": { padding: "var(--space-4) var(--space-4) var(--space-4) 0", caretColor: "var(--ink)" },
    ".cm-gutters": { backgroundColor: "transparent", color: "var(--ink-faint)", border: "none", paddingLeft: "var(--space-2)", paddingRight: "var(--space-2)" },
    ".cm-activeLine": { backgroundColor: "var(--ground-selected)" },
    ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--ink)" },
    ".cm-cursor": { borderLeftColor: "var(--ink)" },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": { backgroundColor: "var(--ground-selected) !important" },
    ".cm-matchingBracket": { backgroundColor: "var(--ground-selected)", outline: "1px solid var(--hairline)" },
    ".cm-lit": { background: "linear-gradient(90deg, var(--ground-selected), transparent)", boxShadow: "inset 2px 0 0 var(--ink)" },
});

const highlight = HighlightStyle.define([
    { tag: [tags.keyword, tags.operatorKeyword, tags.modifier, tags.definitionKeyword], color: "var(--nebula-ink)" },
    { tag: [tags.function(tags.variableName), tags.function(tags.propertyName), tags.heading], color: "var(--sky-ink)", fontWeight: "500" },
    { tag: [tags.string, tags.number, tags.bool, tags.null, tags.atom], color: "var(--moss-ink)" },
    { tag: [tags.propertyName, tags.attributeName, tags.variableName, tags.labelName], color: "var(--tide-ink)" },
    { tag: [tags.comment, tags.meta, tags.processingInstruction, tags.contentSeparator], color: "var(--ink-muted)" },
    { tag: [tags.emphasis], fontStyle: "italic" },
    { tag: [tags.strong], fontWeight: "600" },
    { tag: [tags.link, tags.url], color: "var(--sky-ink)", textDecoration: "underline" },
    { tag: [tags.monospace], color: "var(--moss-ink)" },
]);

const litLine = Decoration.line({ class: "cm-lit" });

const lighting = (doc: Text, lit: readonly number[]) => {
    const builder = new RangeSetBuilder<Decoration>();
    for (const index of [...lit].sort((a, b) => a - b)) if (index < doc.lines) builder.add(doc.line(index + 1).from, doc.line(index + 1).from, litLine);
    return EditorView.decorations.of(builder.finish());
};

/*
 * Every file in Build, in one frame: the path on the head (its extension already names the language), the text
 * coloured by it. Given onChange it is the Code mode's editor; without it, it is the read-only view beside Guide and
 * Form, with the lines the current step writes lit (lit holds their zero-based indexes). The text passed in is the
 * truth; a new text coming in replaces the document without losing the cursor when it can.
 */
export function CodeEditor({
    path,
    title = path,
    value,
    onChange,
    onSave,
    lit = [],
    fill,
    copyable,
}: {
    path: string;
    title?: string;
    value: string;
    onChange?: (text: string) => void;
    onSave?: () => void;
    lit?: readonly number[];
    fill?: boolean;
    copyable?: boolean;
}) {
    const host = useRef<HTMLDivElement>(null);
    const hint = useId();
    const view = useRef<EditorView>(undefined);
    const lights = useRef(new Compartment());
    const latest = useRef({ onChange, onSave, value, lit });
    latest.current = { onChange, onSave, value, lit };
    const editable = onChange !== undefined;

    /*
     * The editor is made once the mono font has loaded, as the terminal is: lines measured on a fallback font leave
     * the line numbers on the old heights once the real font draws them.
     */
    useEffect(() => {
        let editor: EditorView | undefined;
        let cancelled = false;
        const mono = getComputedStyle(host.current!).getPropertyValue("--font-mono");
        void document.fonts.load(`13px ${mono}`).finally(() => {
            if (cancelled) return;
            const { value, lit } = latest.current;
            editor = make(value, lit);
            view.current = editor;
        });
        return () => {
            cancelled = true;
            editor?.destroy();
            view.current = undefined;
        };
    }, [path, editable]);

    const make = (value: string, lit: readonly number[]) =>
        new EditorView({
            parent: host.current!,
            state: EditorState.create({
                doc: value,
                extensions: [
                    lineNumbers(),
                    editable
                        ? [
                              highlightActiveLineGutter(),
                              highlightActiveLine(),
                              history(),
                              drawSelection(),
                              indentOnInput(),
                              bracketMatching(),
                              keymap.of([{ key: "Mod-s", preventDefault: true, run: () => (latest.current.onSave?.(), true) }, indentWithTab, ...defaultKeymap, ...historyKeymap]),
                              EditorView.updateListener.of((update) => update.docChanged && latest.current.onChange?.(update.state.doc.toString())),
                          ]
                        : [EditorState.readOnly.of(true), EditorView.editable.of(false)],
                    EditorState.tabSize.of(4),
                    language(path),
                    syntaxHighlighting(highlight),
                    look,
                    fill ? EditorView.theme({ "&": { height: "100%" } }) : [],
                    EditorView.lineWrapping,
                    lights.current.of(lighting(Text.of(value.split("\n")), lit)),
                    EditorView.contentAttributes.of({ "aria-label": title, ...(editable ? { "aria-describedby": hint } : {}), spellcheck: "false" }),
                ],
            }),
        });

    useEffect(() => {
        const editor = view.current;
        if (!editor) return;
        if (editor.state.doc.toString() !== value) {
            const head = Math.min(editor.state.selection.main.head, value.length);
            editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: value }, selection: { anchor: head } });
        }
        editor.dispatch({ effects: lights.current.reconfigure(lighting(editor.state.doc, lit)) });
    }, [value, lit.join(",")]);

    return (
        <CodeBlock title={title} text={value} fill={fill} copyable={copyable}>
            <div ref={host} className={fill ? "min-h-0 flex-1 overflow-hidden" : undefined} />
            {editable && <VisuallyHidden id={hint}>Tab indents. Press Escape, then Tab, to leave the editor.</VisuallyHidden>}
        </CodeBlock>
    );
}
