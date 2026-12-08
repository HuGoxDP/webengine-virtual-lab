import type { GameObject } from "../GameObject.ts";
import type { InjectedInput } from "../Input.ts";

export type TestStatus = "pass" | "fail" | "error" | "timeout";

export type TestFailureInfo = { message: string; expected?: unknown; actual?: unknown; stack?: string };

/** What a test run needs from the host; the bridge supplies it so this module imports no host code. @internal */
export interface TestDriver {
    /** Runs `n` frames; throws when a frame throws. */
    step(n: number): void;
    inject(events: InjectedInput[]): void;
    click(path: string): { clicked: boolean; reason?: string };
    find(path: string): GameObject | null;
}

class TestFailure extends Error {
    constructor(message: string, public readonly values?: { expected: unknown; actual: unknown }) {
        super(message);
    }
}

class TestTimeout extends Error {}

const _show = (v: unknown): string => {
    try { return JSON.stringify(v) ?? String(v); } catch { return String(v); }
};

/** Assertions on one value; a miss throws a failure carrying expected and actual. */
export class Expectation {
    constructor(private readonly _actual: unknown) {}

    public toBe(expected: unknown): void {
        if (!Object.is(this._actual, expected)) {
            throw new TestFailure(`expected ${_show(this._actual)} to be ${_show(expected)}`, { expected, actual: this._actual });
        }
    }

    /** Passes when `|actual - expected| < 10^-digits / 2` (default 2 digits, as in Jest). */
    public toBeCloseTo(expected: number, digits = 2): void {
        const a = this._actual;
        if (typeof a !== "number" || !(Math.abs(a - expected) < Math.pow(10, -digits) / 2)) {
            throw new TestFailure(`expected ${_show(a)} to be close to ${expected} (${digits} digits)`, { expected, actual: a });
        }
    }

    public toBeTruthy(): void {
        if (!this._actual) throw new TestFailure(`expected ${_show(this._actual)} to be truthy`, { expected: "truthy", actual: this._actual });
    }
}

/** What a test body receives: frames, key presses, UI clicks and expectations, all on a loop the host holds paused. */
export class TestContext {
    private _used = 0;
    private _dead = false;
    private _ops = 0;

    /** @internal */
    constructor(private readonly _driver: TestDriver, private readonly _maxFrames: number) {}

    /** Frames run so far. @internal */
    public get _frames(): number { return this._used; }

    /** @internal */
    public _close(): void { this._dead = true; }

    /** Takes `n` frames from the budget, or ends the test as a timeout. */
    private _spend(n: number): void {
        if (this._dead) throw new TestTimeout("the test already ended.");
        if (this._used + n > this._maxFrames) {
            this._used = this._maxFrames;
            throw new TestTimeout(`the test needs more than ${this._maxFrames} frames.`);
        }
        this._used += n;
    }

    private _step(n: number): void {
        this._spend(n);
        this._driver.step(n);
    }

    /** Every few calls, lets a macrotask run so the wall-clock timeout can fire on a loop that never awaits real time. */
    private async _pace(): Promise<void> {
        if (++this._ops % _PACE === 0) await new Promise<void>(r => setTimeout(r, 0));
        if (this._dead) throw new TestTimeout("the test already ended.");
    }

    /** Runs `n` whole frames. */
    public async frames(n: number): Promise<void> {
        if (!Number.isInteger(n) || n < 0) throw new Error("frames(n): n must be an integer >= 0.");
        await this._pace();
        this._step(n);
    }

    /**
     * Runs one frame at a time until `predicate()` is true; resolves with the frames waited (0 when it is already true).
     * Fails the test after `maxFrames` (default 600) frames; the run's own frame budget still ends it as a timeout first.
     */
    public async waitFor(predicate: () => boolean, opts: { maxFrames?: number; label?: string } = {}): Promise<number> {
        if (typeof predicate !== "function") throw new TestFailure("waitFor(predicate): predicate must be a function.", { expected: "function", actual: typeof predicate });
        const { maxFrames = 600, label = "condition" } = opts;
        if (!Number.isInteger(maxFrames) || maxFrames < 0) throw new Error("waitFor: maxFrames must be an integer >= 0.");
        for (let waited = 0; ; waited++) {
            await this._pace();
            if (predicate()) return waited;
            if (waited >= maxFrames) throw new TestFailure(`waitFor "${label}" not true after ${waited} frames`, { expected: true, actual: false });
            this._step(1);
        }
    }

    /** Holds `key` (a KeyCode value such as "Space") for `hold` frames, then releases it for one. */
    public async press(key: string, hold = 1): Promise<void> {
        if (!Number.isInteger(hold) || hold < 1) throw new Error("press(key, hold): hold must be an integer >= 1.");
        await this._pace();
        this._spend(hold + 1);
        this._driver.inject([{ type: "keydown", key }]);
        this._driver.step(hold);
        this._driver.inject([{ type: "keyup", key }]);
        this._driver.step(1);
    }

    /** Clicks the UI element at `path` (a hierarchy path or `n<id>` ref); a refused click fails the test. */
    public async click(path: string): Promise<void> {
        await this._pace();
        this._spend(2);
        const r = this._driver.click(path);
        if (!r.clicked) throw new TestFailure(`click on "${path}" was refused: ${r.reason ?? "unknown"}`, { expected: "clicked", actual: r.reason });
    }

    /** The object at `path`; a missing one fails the test. */
    public find(path: string): GameObject {
        const go = this._driver.find(path);
        if (!go) throw new TestFailure(`no object at "${path}"`, { expected: "an object", actual: null });
        return go;
    }

    public expect(actual: unknown): Expectation {
        return new Expectation(actual);
    }
}

export type TestBody = (t: TestContext) => void | Promise<void>;
export type TestOutcome = { status: TestStatus; frames: number; failure?: TestFailureInfo };

type Registered = { name: string; body: TestBody; file?: string };

const _MAX_MS = 30_000;
const _PACE = 32;

/**
 * Registers scenario tests. A scenario's `tests/*.ts` call `ScenarioTest.define` at load; a host runs
 * them through the runtime bridge (`tests()` / `runTest`). Nothing runs unless the host asks.
 */
export class ScenarioTest {
    private static readonly _tests = new Map<string, Registered>();
    private static readonly _urls = new Map<string, string>();
    private static _loading: string | undefined;

    /** Registers a test; a second test with the same name replaces the first. */
    public static define(name: string, body: TestBody): void {
        if (typeof name !== "string" || !name || typeof body !== "function") throw new Error("ScenarioTest.define(name, async t => ...) needs a name and a function.");
        ScenarioTest._tests.set(name, { name, body, file: ScenarioTest._loading });
    }

    /** @internal */
    public static _list(): { name: string; file?: string }[] {
        return [...ScenarioTest._tests.values()].map(t => (t.file ? { name: t.name, file: t.file } : { name: t.name }));
    }

    /** @internal */
    public static _has(name: string): boolean {
        return ScenarioTest._tests.has(name);
    }

    /** Marks which module is being imported, so tests it defines carry its path and its stack frames can be renamed. @internal */
    public static _beginModule(path: string, url: string): void {
        ScenarioTest._loading = path;
        ScenarioTest._urls.set(url, path);
    }

    /** @internal */
    public static _endModule(): void {
        ScenarioTest._loading = undefined;
    }

    /** @internal */
    public static _clear(): void {
        ScenarioTest._tests.clear();
        ScenarioTest._urls.clear();
        ScenarioTest._loading = undefined;
    }

    private static _stack(e: Error): string | undefined {
        let s = e.stack;
        if (s) for (const [url, path] of ScenarioTest._urls) s = s.split(url).join(path);
        return s;
    }

    /** Runs one registered test to its end; never throws. @internal */
    public static async _run(name: string, driver: TestDriver, maxFrames: number, maxMs = _MAX_MS): Promise<TestOutcome> {
        const test = ScenarioTest._tests.get(name)!;
        const t = new TestContext(driver, maxFrames);
        let timer: ReturnType<typeof setTimeout> | undefined;
        const clock = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new TestTimeout(`the test did not finish within ${maxMs} ms.`)), maxMs); });
        try {
            await Promise.race([Promise.resolve().then(() => test.body(t)), clock]);
            return { status: "pass", frames: t._frames };
        } catch (e) {
            const err = e instanceof Error ? e : new Error(String(e));
            const stack = ScenarioTest._stack(err);
            if (err instanceof TestTimeout) return { status: "timeout", frames: t._frames, failure: { message: err.message, stack } };
            if (err instanceof TestFailure) {
                const failure: TestFailureInfo = { message: err.message, stack };
                if (err.values) { failure.expected = err.values.expected; failure.actual = err.values.actual; }
                return { status: "fail", frames: t._frames, failure };
            }
            return { status: "error", frames: t._frames, failure: { message: `${err.name}: ${err.message}`, stack } };
        } finally {
            clearTimeout(timer);
            t._close();
        }
    }
}
