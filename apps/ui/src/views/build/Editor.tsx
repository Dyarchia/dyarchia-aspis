import { Button, Chip, Form, FormRow, Icon, IconButton, Page, Stepper, TabPanel, Tabs, TextArea, useHotkeys, useToast } from "@dyarchia/aspis";
import { type Field, type Issue, type Kind, type Step, read, validate, write } from "@dyarchia/library";
import { type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import type { Library } from "../../use-library.ts";
import { CodeEditor } from "./CodeEditor.tsx";
import { FieldControl } from "./FieldControl.tsx";

type Mode = "guide" | "form" | "code";

const modes = [
    { id: "guide", label: "Guide" },
    { id: "form", label: "Form" },
    { id: "code", label: "Code" },
] as const;

const saveAfterMs = 600;

/*
 * How many panes fit side by side. A wide window gives each part of a step its own pane instead of leaving the
 * width to empty margins: lesson, example, fields and file.
 */
function useColumns(ref: RefObject<HTMLElement | null>) {
    const [columns, setColumns] = useState(2);
    useEffect(() => {
        const element = ref.current;
        if (!element) return;
        const observer = new ResizeObserver(([entry]) => {
            const width = entry!.contentRect.width;
            setColumns(width >= 2200 ? 4 : width >= 1400 ? 3 : 2);
        });
        observer.observe(element);
        return () => observer.disconnect();
    }, [ref]);
    return columns;
}

const inline = (text: string) =>
    text.split(/(`[^`]+`)/).map((part, index) =>
        part.startsWith("`") && part.endsWith("`") ? (
            <code key={index} className="bg-[var(--ground-selected)] px-1.5 py-px [font:var(--text-data)] text-[var(--ink)]">
                {part.slice(1, -1)}
            </code>
        ) : (
            part
        ),
    );

function Lesson({ step }: { step: Step }) {
    return (
        <div className="flex max-w-[72ch] flex-col gap-4">
            <h3 className="m-0 [font:var(--text-title)] tracking-[-0.02em]">{step.title}</h3>
            <p className="m-0 font-medium [font:var(--text-body)]">{inline(step.text)}</p>
            {step.body.map((paragraph, index) => (
                <p key={index} className="m-0 [font:var(--text-body)] text-[var(--ink-muted)]">
                    {inline(paragraph)}
                </p>
            ))}
        </div>
    );
}

function Example({ step }: { step: Step }) {
    return (
        <>
            {step.example && (
                <div className="flex flex-col gap-2">
                    <CodeEditor path={step.example.file} title={`Example ${step.example.file}`} value={step.example.code} />
                    {step.example.note && <p className="m-0 [font:var(--text-body)] text-[var(--ink-muted)]">{inline(step.example.note)}</p>}
                </div>
            )}
            {step.pitfalls && step.pitfalls.length > 0 && (
                <section aria-label="Common mistakes" className="flex flex-col gap-2.5">
                    <h4 className="m-0 flex items-center gap-2 font-semibold">
                        <Icon name="alert" className="text-[var(--sun)]" />
                        Common mistakes
                    </h4>
                    <ul className="m-0 flex list-none flex-col gap-2 p-0">
                        {step.pitfalls.map((pitfall) => (
                            <li key={pitfall} className="flex gap-2.5 [font:var(--text-body)] text-[var(--ink-muted)]">
                                <span aria-hidden="true" className="mt-2 size-[5px] flex-none rounded-full bg-[var(--sun)]" />
                                <span>{inline(pitfall)}</span>
                            </li>
                        ))}
                    </ul>
                </section>
            )}
        </>
    );
}

/*
 * The lines of a file the current step writes, so each answer shows up lit where it lands. Frontmatter keys are
 * matched at the start of their line, JSON keys as quoted names, and the body of a markdown file is everything
 * after its frontmatter.
 */
function written(text: string, keys: readonly string[]) {
    const lines = text.split("\n");
    const close = lines[0] === "---" ? lines.indexOf("---", 1) : -1;
    const starts = (line: string) => /^[\w-]+:/.test(line) || line === "---";
    const owner = (index: number) => {
        let at = index;
        while (at > 0 && !starts(lines[at]!) && (close < 0 || at < close)) at--;
        return lines[at]!;
    };
    return lines.flatMap((line, index) =>
        keys.some((key) => (key === "body" ? close >= 0 && index > close : line.includes(`"${key}"`) || ((close < 0 || index < close) && owner(index).startsWith(`${key}:`))))
            ? [index]
            : [],
    );
}

/*
 * Build is laid out like the card panel: flat panes split by hairlines, fields with their label on the left, and
 * every file in the same code frame.
 */
const pane = "flex min-h-0 flex-col gap-6 overflow-y-auto px-[var(--space-6)] pt-[var(--space-2)] pb-[var(--space-4)]";
const panes = "grid min-h-0 flex-1 [&>*+*]:shadow-[inset_1px_0_0_var(--hairline)]";

/*
 * One piece, three ways in, all writing the same text: the guide walks the kind's lesson one step at a time beside
 * the fields that step fills, the form holds every field, and the code is the file itself. Every change is saved to
 * the library a moment after it is made (Ctrl S saves at once), so there is no Save button; the sidebar marks what
 * is not published yet.
 */
export function Editor({
    kind,
    name,
    library,
    tutorial,
    start,
    actions,
    onUp,
    onDeleted,
}: {
    kind: Kind;
    name: string;
    library: Library;
    tutorial: boolean;
    start: Mode;
    actions: ReactNode;
    onUp: () => void;
    onDeleted: () => void;
}) {
    const toast = useToast();
    const [mode, setMode] = useState<Mode>(start);
    const [step, setStep] = useState(0);
    const [path, setPath] = useState(kind.main(name));
    const [texts, setTexts] = useState<Record<string, string>>({});
    const [saved, setSaved] = useState<Record<string, string>>({});
    const [confirm, setConfirm] = useState(false);
    const [more, setMore] = useState<boolean>();
    const grid = useRef<HTMLDivElement>(null);
    const columns = useColumns(grid);

    const files = useMemo(() => library.files.filter((file) => kind.owns(file) === name), [library.files, kind, name]);
    const main = kind.main(name);

    useEffect(() => {
        let stale = false;
        void Promise.all(files.map(async (file) => [file, await library.read(file)] as const)).then((entries) => {
            if (stale) return;
            const loaded = Object.fromEntries(entries);
            setSaved(loaded);
            setTexts((current) => ({ ...loaded, ...Object.fromEntries(Object.entries(current).filter(([file, text]) => loaded[file] !== undefined && text !== saved[file])) }));
        });
        return () => {
            stale = true;
        };
    }, [files.join("|")]);

    const dirty = Object.keys(texts).filter((file) => texts[file] !== saved[file]);
    const latest = useRef({ texts, dirty });
    latest.current = { texts, dirty };

    const save = async () => {
        const { texts: now, dirty: pending } = latest.current;
        if (pending.length === 0) return;
        for (const file of pending) await library.write(file, now[file]!);
        setSaved((before) => ({ ...before, ...Object.fromEntries(pending.map((file) => [file, now[file]!])) }));
    };

    useEffect(() => {
        if (dirty.length === 0) return;
        const timer = setTimeout(() => void save(), saveAfterMs);
        return () => clearTimeout(timer);
    }, [texts]);

    useEffect(() => () => void save(), []);

    const text = texts[main] ?? "";
    const reading = read(kind, text);
    const issues = validate(kind, { kind: kind.id, name, path: main, text, files });
    const steps = kind.steps;
    const at = Math.min(step, steps.length - 1);
    const lesson = steps[at]!;
    const last = at === steps.length - 1;
    const guiding = tutorial && mode === "guide";
    const active: Mode = !tutorial && mode === "guide" ? "form" : mode;

    const change = (key: string, value: unknown) => {
        try {
            setTexts((all) => ({ ...all, [main]: write(kind, all[main] ?? "", key, value as never) }));
        } catch (error) {
            toast({ text: error instanceof Error ? error.message : String(error), tone: "danger" });
        }
    };

    const next = () => (last ? setMode("form") : setStep(at + 1));
    useHotkeys({ "mod+s": () => void save(), "mod+enter": () => guiding && next() });

    const fieldIssue = (key: string) => issues.find((issue) => issue.field === key);
    const general = issues.filter((issue) => !issue.field || !kind.fields.some((field) => field.key === issue.field) && issue.field !== "body");
    const control = (field: Field, explain: boolean) => (
        <FieldControl key={field.key} field={field} value={reading.values[field.key]} explain={explain} issue={fieldIssue(field.key)} onCommit={(value) => !reading.error && change(field.key, value)} />
    );
    const bodyIssue = fieldIssue("body");
    /*
     * The blank lines that part the body from the frontmatter belong to the file, not to what the user writes: the
     * field leaves them out, so its first line sits on its label's line, and puts them back on every change.
     */
    const gap = /^(?:[ \t]*\r?\n)*/.exec(reading.body)![0];
    const body = (explain: boolean) =>
        kind.body && (
            <TextArea
                key="body"
                label={kind.body.label}
                hint={explain ? kind.body.help : undefined}
                error={bodyIssue?.level === "error" ? bodyIssue.message : undefined}
                warn={bodyIssue?.level === "warn" ? bodyIssue.message : undefined}
                rows={12}
                value={reading.body.slice(gap.length)}
                onChange={(event) => change("body", gap + event.target.value)}
            />
        );
    const notes = (list: readonly Issue[]) =>
        list.length > 0 && (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {list.map((issue, index) => (
                    <li key={index} className="flex items-center gap-2">
                        <Chip tone={issue.level === "error" ? "danger" : "warn"}>{issue.level}</Chip>
                        <span className="[font:var(--text-body)] text-[var(--ink-muted)]">{issue.message}</span>
                    </li>
                ))}
            </ul>
        );

    const stepFields =
        lesson.fields.length === 0 ? (
            <p className="m-0 text-[var(--ink-muted)]">Nothing to fill in on this step.</p>
        ) : (
            <Form>
                {kind.fields.filter((field) => lesson.fields.includes(field.key)).map((field) => control(field, true))}
                {lesson.fields.includes("body") && body(true)}
            </Form>
        );
    const walk = (
        <>
            <Button variant="secondary" disabled={at === 0} onClick={() => setStep(at - 1)}>
                Back
            </Button>
            <Button variant="primary" hotkey="Ctrl Enter" onClick={next}>
                {last ? "Finish" : "Continue"}
            </Button>
        </>
    );
    const source = (
        <a className="inline-flex items-center gap-1 text-[var(--ink-muted)] underline underline-offset-4" href={lesson.source} target="_blank" rel="noreferrer">
            {kind.label} in the Claude Code docs
            <Icon name="external" size={12} />
        </a>
    );
    const preview = (keys: readonly string[]) => (
        <div className={pane} data-pane>
            <CodeEditor fill copyable={false} path={main} value={text} lit={written(text, keys)} />
        </div>
    );

    const extras = kind.fields.filter((field) => !kind.essentials.includes(field.key));
    const blank = (value: unknown) => value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);
    const extrasOpen = more ?? extras.some((field) => !blank(reading.values[field.key]) || fieldIssue(field.key));

    const split = (count: number) => (count === 2 ? "minmax(0, 3fr) minmax(0, 2fr)" : `repeat(${count}, minmax(0, 1fr))`);

    const guide = (
        <>
            <div className="px-[var(--space-6)] pt-[var(--space-2)] pb-[var(--space-2)] shadow-[inset_0_-1px_0_var(--hairline)]">
                <Stepper label={`${kind.label} tutorial`} steps={steps.map((entry) => entry.title)} current={at} onSelect={setStep} />
            </div>
            <div className={panes} style={{ gridTemplateColumns: split(columns) }}>
                <div className={pane} data-pane>
                    <Lesson step={lesson} />
                    {columns < 4 && <Example step={lesson} />}
                    {columns === 2 && stepFields}
                </div>
                {columns === 4 && (
                    <div className={pane} data-pane>
                        <Example step={lesson} />
                    </div>
                )}
                {columns >= 3 && <div className={pane} data-pane>{stepFields}</div>}
                {preview(lesson.fields)}
            </div>
            <div className="flex items-center gap-2 px-[var(--space-6)] py-[var(--space-3)] shadow-[inset_0_1px_0_var(--hairline)]">
                {source}
                <span className="ml-auto" />
                {walk}
            </div>
        </>
    );

    const form = (
        <div className={panes} style={{ gridTemplateColumns: columns === 2 ? split(2) : "minmax(0, 2fr) minmax(0, 1fr)" }}>
            <div className={pane} data-pane>
                {reading.error && <Chip tone="danger">The file does not parse: {reading.error}. Fix it in Code.</Chip>}
                {notes(general)}
                <Form>
                    {kind.fields.filter((field) => kind.essentials.includes(field.key)).map((field) => control(field, false))}
                    {kind.essentials.includes("body") && body(false)}
                    {extras.length > 0 && (
                        <FormRow label="">
                            <div>
                                <Button variant="quiet" icon="chevron" aria-expanded={extrasOpen} onClick={() => setMore(!extrasOpen)}>
                                    More options
                                </Button>
                            </div>
                        </FormRow>
                    )}
                    {extrasOpen && extras.map((field) => control(field, false))}
                    {extrasOpen && !kind.essentials.includes("body") && body(false)}
                </Form>
                {reading.extra.length > 0 && <p className="m-0 [font:var(--text-body)] text-[var(--ink-muted)]">Kept as written, edit them in Code: {reading.extra.join(", ")}</p>}
            </div>
            {preview([])}
        </div>
    );

    const code = (
        <div className={`${pane} flex-1`} data-pane>
            {files.length > 1 && <Tabs label="Files" value={path} onChange={setPath} tabs={files.map((file) => ({ id: file, label: file.split("/").slice(2).join("/") || file }))} />}
            <CodeEditor fill path={path} value={texts[path] ?? ""} onChange={(next) => setTexts((all) => ({ ...all, [path]: next }))} onSave={() => void save()} />
            {notes(issues)}
        </div>
    );

    return (
        <Page
            title={name}
            crumbs={[
                { label: "Build", onClick: onUp },
                { label: kind.label, onClick: onUp },
            ]}
            actions={
                <>
                    <Tabs label="Mode" id="editor-mode" value={active} onChange={setMode} tabs={tutorial ? modes : modes.filter((entry) => entry.id !== "guide")} />
                    {confirm ? (
                        <>
                            <Button variant="quiet" autoFocus onClick={() => setConfirm(false)}>
                                Keep it
                            </Button>
                            <Button
                                variant="secondary"
                                onClick={async () => {
                                    await library.remove(kind.root(name));
                                    onDeleted();
                                }}
                            >
                                Delete for good
                            </Button>
                        </>
                    ) : (
                        <IconButton icon="trash" label={`Delete ${kind.singular}`} onClick={() => setConfirm(true)} />
                    )}
                    {actions}
                </>
            }
        >
            <TabPanel id="editor-mode" value={active} className="flex min-h-0 flex-1 flex-col">
                <div ref={grid} className="flex min-h-0 flex-1 flex-col">
                    {active === "guide" && guide}
                    {active === "form" && form}
                    {active === "code" && code}
                </div>
            </TabPanel>
        </Page>
    );
}
