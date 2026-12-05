import { type InputHTMLAttributes, type KeyboardEvent, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes, useId } from "react";
import { Chip, Icon, cx } from "./primitives.tsx";

interface FieldFrame {
    label: string;
    hint?: string;
    error?: string;
    warn?: string;
    hideLabel?: boolean;
}

/*
 * Label, control and one line under it: the error or warning when there is one, otherwise the hint. A problem is
 * said the way every check in the app is said, a toned chip naming its level and the message beside it. The line is
 * tied to the control with aria-describedby, and an error also marks it invalid, so a screen reader hears what the
 * eye sees.
 */
function useField(id: string | undefined, { hint, error, warn }: FieldFrame) {
    const auto = useId();
    const control = id ?? auto;
    const problem = error ? { tone: "danger" as const, level: "error", text: error } : warn ? { tone: "warn" as const, level: "warn", text: warn } : undefined;
    const note = problem?.text ?? hint;
    const noteId = note ? `${control}-note` : undefined;
    return {
        control,
        described: { "aria-describedby": noteId, "aria-invalid": error ? true : undefined },
        note: note && (
            <p id={noteId} className={problem ? "aspis-field__issue" : "aspis-field__hint"}>
                {problem && <Chip tone={problem.tone}>{problem.level}</Chip>}
                {note}
            </p>
        ),
    };
}

function Label({ htmlFor, frame, required }: { htmlFor: string; frame: FieldFrame; required?: boolean }) {
    return (
        <label className={frame.hideLabel ? "aspis-sr" : "aspis-field__label"} htmlFor={htmlFor}>
            {frame.label}
            {required && <span aria-hidden="true"> *</span>}
        </label>
    );
}

/*
 * A date or time field shows the theme's calendar glyph instead of the engine's own picker button, which ignores the
 * theme, and opens the picker from anywhere on the field.
 */
export function TextField({ label, hint, error, warn, hideLabel, className, id, ...rest }: FieldFrame & InputHTMLAttributes<HTMLInputElement>) {
    const field = useField(id, { label, hint, error, warn });
    const picked = rest.type === "date" || rest.type === "time" || rest.type === "datetime-local";
    return (
        <div className={cx("aspis-field", className)}>
            <Label htmlFor={field.control} frame={{ label, hideLabel }} required={rest.required} />
            <div
                className="aspis-field__control"
                data-kind={picked ? "picker" : undefined}
                onClick={picked ? (event) => !rest.disabled && event.currentTarget.querySelector("input")?.showPicker() : undefined}
            >
                <input id={field.control} className="aspis-field__input" {...field.described} {...rest} />
                {picked && <Icon name="calendar" className="aspis-field__glyph" />}
            </div>
            {field.note}
        </div>
    );
}

export function TextArea({ label, hint, error, warn, hideLabel, className, id, ...rest }: FieldFrame & TextareaHTMLAttributes<HTMLTextAreaElement>) {
    const field = useField(id, { label, hint, error, warn });
    return (
        <div className={cx("aspis-field", className)}>
            <Label htmlFor={field.control} frame={{ label, hideLabel }} required={rest.required} />
            <div className="aspis-field__control" data-kind="area">
                <textarea id={field.control} className="aspis-field__input" {...field.described} {...rest} />
            </div>
            {field.note}
        </div>
    );
}

export interface SelectOption {
    value: string;
    label: string;
    group?: string;
    disabled?: boolean;
    tone?: "danger";
}

/* A quiet select is only its value and chevron, sized to the value: a switch in a toolbar rather than a form field. */
export function Select({
    label,
    hint,
    error,
    warn,
    hideLabel,
    options,
    quiet,
    className,
    id,
    ...rest
}: FieldFrame & { options: readonly SelectOption[]; quiet?: boolean } & SelectHTMLAttributes<HTMLSelectElement>) {
    const field = useField(id, { label, hint, error, warn });
    const groups = [...new Set(options.flatMap((option) => (option.group ? [option.group] : [])))];
    const render = (option: SelectOption) => (
        <option key={option.value} value={option.value} disabled={option.disabled} data-tone={option.tone}>
            {option.label}
        </option>
    );
    return (
        <div className={cx("aspis-field", className)}>
            <Label htmlFor={field.control} frame={{ label, hideLabel }} required={rest.required} />
            <div className="aspis-field__control" data-kind="select" data-variant={quiet ? "quiet" : undefined}>
                <select id={field.control} className="aspis-field__input" {...field.described} {...rest}>
                    {options.filter((option) => !option.group).map(render)}
                    {groups.map((group) => (
                        <optgroup key={group} label={group}>
                            {options.filter((option) => option.group === group).map(render)}
                        </optgroup>
                    ))}
                </select>
                <Icon name="chevron" className="aspis-field__chevron" />
            </div>
            {field.note}
        </div>
    );
}

/*
 * A two-way choice where off has a name of its own (Dark and Light) shows that name before the track; the switch is
 * still named by its on side, which is what checked means to a screen reader. Stacked, it is laid out as a field
 * among fields: the label on the label line and the track, with On or Off, on the control line over the same
 * underline, so a grid of fields keeps one baseline.
 */
export function Switch({
    checked,
    onChange,
    label,
    off,
    hint,
    stacked,
}: { checked: boolean; onChange: (checked: boolean) => void; label: string; off?: string; hint?: string; stacked?: boolean }) {
    const id = useId();
    if (stacked)
        return (
            <div className="aspis-field">
                <label className="aspis-field__label" htmlFor={`${id}-track`}>
                    {label}
                </label>
                <div className="aspis-field__control" data-kind="switch">
                    <button
                        id={`${id}-track`}
                        type="button"
                        role="switch"
                        aria-checked={checked}
                        aria-describedby={hint ? `${id}-hint` : undefined}
                        className="aspis-switch__track"
                        onClick={() => onChange(!checked)}
                    >
                        <span className="aspis-switch__thumb" />
                    </button>
                    <span className="aspis-switch__state" aria-hidden="true">
                        {checked ? "On" : "Off"}
                    </span>
                </div>
                {hint && (
                    <p id={`${id}-hint`} className="aspis-field__hint">
                        {hint}
                    </p>
                )}
            </div>
        );
    return (
        <div className="aspis-field">
            <label className="aspis-switch">
                {off && (
                    <span className="aspis-switch__label" aria-hidden="true">
                        {off}
                    </span>
                )}
                <button
                    type="button"
                    role="switch"
                    aria-checked={checked}
                    aria-labelledby={`${id}-label`}
                    aria-describedby={hint ? `${id}-hint` : undefined}
                    className="aspis-switch__track"
                    onClick={() => onChange(!checked)}
                >
                    <span className="aspis-switch__thumb" />
                </button>
                <span id={`${id}-label`} className="aspis-switch__label">
                    {label}
                </span>
            </label>
            {hint && (
                <p id={`${id}-hint`} className="aspis-field__hint">
                    {hint}
                </p>
            )}
        </div>
    );
}

export interface TabItem<T extends string> {
    id: T;
    label: string;
}

const keySteps: Record<string, (index: number, length: number) => number> = {
    ArrowRight: (index, length) => (index + 1) % length,
    ArrowDown: (index, length) => (index + 1) % length,
    ArrowLeft: (index, length) => (index - 1 + length) % length,
    ArrowUp: (index, length) => (index - 1 + length) % length,
    Home: () => 0,
    End: (_, length) => length - 1,
};

/*
 * A row of tabs that switches the panel rendered by TabPanel with the same id. One tab is in the tab order and the
 * arrow keys, Home and End move between them.
 */
export function Tabs<T extends string>({
    tabs,
    value,
    onChange,
    label,
    id,
}: {
    tabs: readonly TabItem<T>[];
    value: T;
    onChange: (id: T) => void;
    label: string;
    id?: string;
}) {
    const move = (event: KeyboardEvent<HTMLDivElement>) => {
        const step = keySteps[event.key];
        if (!step) return;
        event.preventDefault();
        const next = tabs[step(Math.max(tabs.findIndex((tab) => tab.id === value), 0), tabs.length)]!;
        onChange(next.id);
        event.currentTarget.querySelector<HTMLButtonElement>(`[data-tab="${next.id}"]`)?.focus();
    };
    return (
        <div role="tablist" aria-label={label} className="aspis-tabs" onKeyDown={move}>
            {tabs.map((tab) => (
                <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    id={id && `${id}-${tab.id}`}
                    data-tab={tab.id}
                    aria-selected={tab.id === value}
                    aria-controls={id && `${id}-panel`}
                    tabIndex={tab.id === value ? 0 : -1}
                    className="aspis-tabs__tab"
                    onClick={() => onChange(tab.id)}
                >
                    {tab.label}
                </button>
            ))}
        </div>
    );
}

export function TabPanel({ id, value, className, children }: { id: string; value: string; className?: string; children: ReactNode }) {
    return (
        <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${value}`} className={className}>
            {children}
        </div>
    );
}
