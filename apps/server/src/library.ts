import { kinds, pieceAt, validate } from "@dyarchia/library";
import { LibraryError, LibraryFolder, LibraryRepo, listRepos } from "@dyarchia/library/repo";
import { KanbanError, type Store, aspisHome } from "@dyarchia/store";
import { Hono } from "hono";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";

const Connect = z.object({ repo: z.string().trim().regex(/^[\w.-]+\/[\w.-]+$/, "Write the repository as owner/name") });
const FileBody = z.object({ path: z.string().min(1), text: z.string() });
const Publish = z.object({ message: z.string().trim().min(1, "Describe the change") });

/* Every piece touched by the unpublished changes, checked as Build checks it: errors stop the publish. */
async function problems(repo: LibraryRepo): Promise<string[]> {
    const touched = new Map<string, { kind: keyof typeof kinds; name: string }>();
    for (const change of await repo.changes()) {
        const at = pieceAt(change.path);
        if (at) touched.set(`${at.kind}/${at.name}`, at);
    }
    const files = repo.files();
    const found: string[] = [];
    for (const { kind: id, name } of touched.values()) {
        const kind = kinds[id];
        const main = kind.main(name);
        const owned = files.filter((file) => kind.owns(file) === name);
        if (owned.length === 0) continue;
        if (!owned.includes(main)) {
            found.push(`${id}/${name}: ${main} is missing`);
            continue;
        }
        const issues = validate(kind, { kind: id, name, path: main, text: repo.read(main), files: owned });
        for (const issue of issues.filter((issue) => issue.level === "error")) found.push(`${id}/${name}: ${issue.message}`);
    }
    return found;
}

/*
 * Pieces are built in a plain folder on this computer, ~/.dyarchia-aspis/library/_local, until the user picks a
 * GitHub repository to publish them; no login can start with an underscore, so it never meets a clone. Picking a
 * repository moves the local pieces into it as unpublished changes. Each repository is cloned under
 * ~/.dyarchia-aspis/library/<owner>/<name> and stays there, so switching away never loses unpublished work: picking
 * it again finds it as it was left. ASPIS_LIBRARY moves that root and ASPIS_GH replaces the GitHub CLI, so
 * development and e2e never reach GitHub.
 */
export function libraryRoutes(store: Store, changed: () => void) {
    const gh = process.env.ASPIS_GH ? (JSON.parse(process.env.ASPIS_GH) as string[]) : undefined;
    const root = () => process.env.ASPIS_LIBRARY ?? join(aspisHome(), "library");
    const local = () => new LibraryFolder(join(root(), "_local"));
    const shown = (path: string) => (path.startsWith(homedir()) ? `~${path.slice(homedir().length)}` : path);
    const repoName = () => store.getSetting("library.repo");
    const clone = (name: string) => {
        const [owner, repo] = name.split("/");
        return new LibraryRepo({ path: join(root(), owner!, repo!), gh });
    };
    const open = () => {
        const name = repoName();
        if (!name) throw new KanbanError("Choose a GitHub repository to publish to first", 409);
        return clone(name);
    };
    const folder = () => {
        const name = repoName();
        return name ? clone(name) : local();
    };
    const guard = async <T>(action: () => Promise<T> | T): Promise<T> => {
        try {
            return await action();
        } catch (error) {
            if (error instanceof LibraryError) throw new KanbanError(error.message, 409);
            throw error;
        }
    };

    return new Hono()
        .get("/", async (c) => {
            const name = repoName();
            if (!name) return c.json({ repo: null, path: shown(local().path), status: null });
            const repo = clone(name);
            return c.json({ repo: name, path: shown(repo.path), status: repo.exists ? await guard(() => repo.status()) : null });
        })
        .get("/repos", async (c) => c.json(await guard(() => listRepos({ gh }))))
        .delete("/", (c) => {
            store.deleteSetting("library.repo");
            changed();
            return c.json({ repo: null, path: shown(local().path), status: null });
        })
        .post("/connect", async (c) => {
            const { repo: name } = Connect.parse(await c.req.json());
            const repo = clone(name);
            await guard(() => repo.connect(name));
            const moved = repo.adopt(local());
            store.setSetting("library.repo", name);
            changed();
            return c.json({ repo: name, path: shown(repo.path), status: await guard(() => repo.status()), moved });
        })
        .get("/files", (c) => c.json(folder().files()))
        .get("/file", async (c) => {
            const path = c.req.query("path") ?? "";
            return c.json({ path, text: await guard(() => folder().read(path)) });
        })
        .put("/file", async (c) => {
            const { path, text } = FileBody.parse(await c.req.json());
            await guard(() => folder().write(path, text));
            return c.body(null, 204);
        })
        .delete("/file", async (c) => {
            await guard(() => folder().remove(c.req.query("path") ?? ""));
            return c.body(null, 204);
        })
        .post("/publish", async (c) => {
            const { message } = Publish.parse(await c.req.json());
            const repo = open();
            const blocking = await problems(repo);
            if (blocking.length > 0) throw new KanbanError(`Fix these before publishing: ${blocking.join("; ")}`, 409);
            return c.json(await guard(() => repo.publish(message)));
        })
        .post("/sync", async (c) => c.json(await guard(() => open().sync())));
}
