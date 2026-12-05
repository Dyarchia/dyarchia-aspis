import { type ReactNode, useState } from "react";
import { Status, type Tone } from "./primitives.tsx";

export type TokenKind = "" | "keyword" | "function" | "literal" | "argument" | "comment";

export interface CodeLine {
    segments?: readonly (readonly [TokenKind, string])[];
    text?: string;
    diff?: "add" | "del";
}

const lineText = (line: CodeLine) => line.text ?? line.segments?.map(([, text]) => text).join("") ?? "";

/*
 * A titled block of code. Lines are drawn here; an editor can take the body instead (children) and say what Copy
 * copies, so every file in the app sits in the same frame. Fill makes the block take the height it is given; a
 * block shown beside another that already offers Copy can leave its own out.
 */
export function CodeBlock({
    title,
    lang,
    lines = [],
    wrap,
    text,
    fill,
    copyable = true,
    children,
}: {
    title: string;
    lang?: string;
    lines?: readonly CodeLine[];
    wrap?: boolean;
    text?: string;
    fill?: boolean;
    copyable?: boolean;
    children?: ReactNode;
}) {
    const [copied, setCopied] = useState(false);
    const copy = async () => {
        await navigator.clipboard.writeText(text ?? lines.map(lineText).join("\n"));
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
    };
    return (
        <figure className="aspis-code" aria-label={title} data-wrap={wrap || undefined} data-fill={fill || undefined}>
            <figcaption className="aspis-code__head">
                <span className="aspis-code__title">{title}</span>
                {lang && <span className="aspis-code__lang">{lang}</span>}
                {copyable && (
                    <button type="button" className="aspis-code__copy" onClick={copy}>
                        {copied ? "Copied" : "Copy"}
                    </button>
                )}
            </figcaption>
            {children ?? (
                <pre className="aspis-code__body">
                    <code>
                        {lines.map((line, index) => (
                            <span key={index} className="aspis-code__line" data-diff={line.diff}>
                                {line.segments
                                    ? line.segments.map(([kind, text], at) => (
                                          <span key={at} className="aspis-code__token" data-kind={kind || undefined}>
                                              {text}
                                          </span>
                                      ))
                                    : line.text}
                                {"\n"}
                            </span>
                        ))}
                    </code>
                </pre>
            )}
        </figure>
    );
}

export type LogKind = "prompt" | "answer" | "tool" | "dim" | "add" | "del" | "gap";

export interface LogLine {
    kind: LogKind;
    text?: string;
}

const gutters: Record<LogKind, string> = { prompt: ">", answer: "", tool: "●", dim: "", add: "+", del: "-", gap: "" };

export function LiveLog({
    title,
    lines,
    status,
    tone = "ok",
    streaming,
}: {
    title: string;
    lines: readonly LogLine[];
    status?: string;
    tone?: Tone;
    streaming?: boolean;
}) {
    return (
        <section className="aspis-log">
            <header className="aspis-log__bar">
                <span className="aspis-log__title">{title}</span>
                {status && <Status tone={tone}>{status}</Status>}
            </header>
            <div className="aspis-log__screen" role="log" aria-live={streaming ? "off" : "polite"} aria-label={title} tabIndex={0}>
                <div className="aspis-log__lines">
                    {lines.map((line, index) => (
                        <div key={index} className="aspis-log__line" data-kind={line.kind}>
                            <span className="aspis-log__gutter">{gutters[line.kind]}</span>
                            <span className="aspis-log__text">{line.text}</span>
                        </div>
                    ))}
                    {streaming && (
                        <div className="aspis-log__line" data-kind="answer">
                            <span className="aspis-log__gutter" />
                            <span className="aspis-log__caret" />
                        </div>
                    )}
                </div>
            </div>
        </section>
    );
}
