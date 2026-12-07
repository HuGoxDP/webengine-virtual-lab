// path: src/engine/core/Input.ts

import { Vector2 } from "./math/Vector2.ts";
import { KeyCode } from "./KeyCode.ts";

/** One event of host-injected input; `key` is a {@link KeyCode} value, `dy` is in wheel notches (up positive). */
export type InjectedInput =
    | { type: "keydown" | "keyup"; key: string }
    | { type: "pointermove" | "pointerdown" | "pointerup"; x: number; y: number; button?: 0 | 1 | 2 }
    | { type: "wheel"; dy: number };

/**
 * Provides a static interface for reading player input (keyboard, mouse).
 *
 * Input state is updated by the engine's main loop. User scripts should
 * read from Input during `update()` or `lateUpdate()`.
 *
 * @remarks
 * Equivalent to Unity's `UnityEngine.Input`.
 *
 * **Keyboard:**
 * - {@link getKey}  true while held
 * - {@link getKeyDown}  true on the frame it was pressed
 * - {@link getKeyUp}  true on the frame it was released
 * - {@link anyKey}  true if any key is currently held
 * - {@link anyKeyDown}  true if any key was pressed this frame
 *
 * **Mouse:**
 * - {@link getMouseButton} / {@link getMouseButtonDown} / {@link getMouseButtonUp}
 * - {@link mousePosition}  pixel coordinates relative to canvas
 * - {@link mouseScrollDelta}  scroll wheel delta (vertical in y)
 *
 * **Axes:**
 * - {@link getAxis}  smoothed input (-1 to +1)
 * - {@link getAxisRaw}  instant input (-1, 0, or +1)
 *
 * @example
 * ```ts
 * if (Input.getKeyDown(KeyCode.Space)) {
 *     player.jump();
 * }
 *
 * const h = Input.getAxis("Horizontal");
 * const v = Input.getAxis("Vertical");
 * this.transform.translate(new Vector3(h, 0, v).scale(speed * Time.deltaTime));
 * ```
 */
export class Input {


    // ==================== KEYBOARD STATE ====================

    /** Keys currently held down. */
    private static _currentKeys: Set<string> = new Set();

    /** Keys pressed this frame. */
    private static _downKeys: Set<string> = new Set();

    /** Keys released this frame. */
    private static _upKeys: Set<string> = new Set();

    // ==================== MOUSE STATE ====================

    /** Mouse button held state [Left=0, Middle=1, Right=2]. */
    private static _mouseButtons: boolean[] = [false, false, false];

    /** Mouse button pressed this frame. */
    private static _mouseDowns: boolean[] = [false, false, false];

    /** Mouse button released this frame. */
    private static _mouseUps: boolean[] = [false, false, false];

    /** Internal mouse position (canvas-relative pixels). */
    private static _mousePosition: Vector2 = new Vector2(0, 0);

    /** Mouse movement delta since last frame (pixels). */
    private static _mouseDelta: Vector2 = new Vector2(0, 0);

    /** Internal scroll delta accumulated this frame. */
    private static _mouseScrollDelta: Vector2 = new Vector2(0, 0);

    /** Whether the cursor is currently locked (pointer lock). */
    private static _cursorLocked: boolean = false;

    // ==================== AXIS SMOOTHING ====================

    /** Current smoothed axis values. */
    private static _axisValues: Map<string, number> = new Map([
        ["Horizontal", 0],
        ["Vertical", 0],
    ]);

    /**
     * Speed at which smoothed axes move toward their target.
     * Higher = more responsive, lower = smoother.
     */
    private static readonly _AXIS_SENSITIVITY: number = 3.0;

    /**
     * Speed at which smoothed axes return to zero when no input.
     */
    private static readonly _AXIS_GRAVITY: number = 3.0;

    // ==================== INTERNAL REFERENCES ====================

    /** Reference to the canvas for cleanup. */
    private static _canvas: HTMLCanvasElement | null = null;

    /** Cached bounding rect, updated on resize. */
    private static _canvasRect: DOMRect | null = null;

    /** Bound event handlers for proper cleanup. */
    private static _handlers: {
        keydown: (e: KeyboardEvent) => void;
        keyup: (e: KeyboardEvent) => void;
        mousedown: (e: MouseEvent) => void;
        mouseup: (e: MouseEvent) => void;
        mousemove: (e: MouseEvent) => void;
        wheel: (e: WheelEvent) => void;
        contextmenu: (e: Event) => void;
        pointerlockchange: () => void;
        resize: () => void;
        blur: () => void;
        visibilitychange: () => void;
    } | null = null;

    /** Pixels a `DOM_DELTA_LINE` step stands for. */
    private static readonly _LINE_PX = 16;

    /** Pixels a `DOM_DELTA_PAGE` step stands for. */
    private static readonly _PAGE_PX = 800;

    /** Pixels one wheel notch scrolls, which is what Unity reports as 1. */
    private static readonly _NOTCH_PX = 100;

    /**
     * Converts one axis of a `WheelEvent` into Unity-scale notches.
     *
     * @param delta - the raw `deltaX`/`deltaY`.
     * @param mode - the event's `deltaMode`: pixels, lines or pages.
     * @returns the scroll in notches, about ±1 for one detent of a mouse wheel.
     */
    private static _notches(delta: number, mode: number): number {
        const px = mode === 1 ? delta * Input._LINE_PX
            : mode === 2 ? delta * Input._PAGE_PX
            : delta;
        return px / Input._NOTCH_PX;
    }

    // ==================== INITIALIZATION ====================

    /**
     * @internal
     * Initializes input event listeners. Called once by Application.
     *
     * @param canvas  the rendering canvas to attach mouse events to.
     */
    public static _init(canvas: HTMLCanvasElement): void {
        Input._canvas = canvas;
        Input._canvasRect = canvas.getBoundingClientRect();

        // Create bound handlers for proper removal later
        const handlers = {
            keydown: (e: KeyboardEvent) => {
                if (e.repeat) return; // Ignore auto-repeat
                Input._pressKey(e.code);
            },
            keyup: (e: KeyboardEvent) => Input._releaseKey(e.code),
            mousedown: (e: MouseEvent) => Input._pressButton(e.button),
            mouseup: (e: MouseEvent) => Input._releaseButton(e.button),
            mousemove: (e: MouseEvent) => {
                const rect = Input._canvasRect!;
                Input._mousePosition.set(
                    e.clientX - rect.left,
                    e.clientY - rect.top
                );
                // Clamp movementX/Y to reject browser pointer-lock spikes
                const mx = Math.max(-150, Math.min(150, e.movementX));
                const my = Math.max(-150, Math.min(150, e.movementY));
                Input._mouseDelta.set(
                    Input._mouseDelta.x + mx,
                    Input._mouseDelta.y + my
                );
            },
            wheel: (e: WheelEvent) => {
                // Accumulate this frame's scroll, normalised to Unity's scale.
                //
                // Two conversions, and the second one used to be missing:
                //  - sign: Unity's positive y is scroll *up*, the DOM's positive
                //    deltaY is scroll *down*;
                //  - magnitude: Unity reports about one unit per wheel notch,
                //    while a browser reports the distance it would have scrolled
                //    — roughly 100 px per notch in the default pixel mode. Passing
                //    that through raw made every consumer about 100x too
                //    sensitive, which is why a single notch zoomed scenarios to
                //    their limit.
                //
                // `deltaMode` decides the unit, and ignoring it made the same
                // gesture behave differently across browsers: Chrome and Edge
                // report pixels, Firefox usually reports lines.
                Input._mouseScrollDelta.set(
                    Input._mouseScrollDelta.x + Input._notches(e.deltaX, e.deltaMode),
                    Input._mouseScrollDelta.y - Input._notches(e.deltaY, e.deltaMode)
                );
            },
            contextmenu: (e: Event) => e.preventDefault(),
            pointerlockchange: () => {
                Input._cursorLocked = document.pointerLockElement === canvas;
            },
            resize: () => {
                Input._canvasRect = canvas.getBoundingClientRect();
            },
            blur: () => {
                Input._clearHeldState();
            },
            visibilitychange: () => {
                if (document.hidden) Input._clearHeldState();
            },
        };

        Input._handlers = handlers;

        // Attach keyboard to window (global capture)
        window.addEventListener("keydown", handlers.keydown);
        window.addEventListener("keyup", handlers.keyup);
        window.addEventListener("resize", handlers.resize);
        window.addEventListener("blur", handlers.blur);
        document.addEventListener("visibilitychange", handlers.visibilitychange);

        // Attach mouse to canvas
        canvas.addEventListener("mousedown", handlers.mousedown);
        canvas.addEventListener("mouseup", handlers.mouseup);
        canvas.addEventListener("mousemove", handlers.mousemove);
        canvas.addEventListener("wheel", handlers.wheel, { passive: true });
        canvas.addEventListener("contextmenu", handlers.contextmenu);
        document.addEventListener("pointerlockchange", handlers.pointerlockchange);
    }

    /**
     * @internal
     * Removes all event listeners. Called when Application shuts down.
     */
    public static _dispose(): void {
        Input._injected.length = 0;
        Input._axisValues.set("Horizontal", 0);
        Input._axisValues.set("Vertical", 0);
        if (!Input._handlers || !Input._canvas) return;

        const h = Input._handlers;
        const canvas = Input._canvas;

        window.removeEventListener("keydown", h.keydown);
        window.removeEventListener("keyup", h.keyup);
        window.removeEventListener("resize", h.resize);
        window.removeEventListener("blur", h.blur);
        document.removeEventListener("visibilitychange", h.visibilitychange);

        canvas.removeEventListener("mousedown", h.mousedown);
        canvas.removeEventListener("mouseup", h.mouseup);
        canvas.removeEventListener("mousemove", h.mousemove);
        canvas.removeEventListener("wheel", h.wheel);
        canvas.removeEventListener("contextmenu", h.contextmenu);
        document.removeEventListener("pointerlockchange", h.pointerlockchange);

        Input._handlers = null;
        Input._canvas = null;
        Input._canvasRect = null;
    }

    /**
     * @internal
     * Clears per-frame input buffers (down/up events, scroll).
     * Must be called at the **end** of each frame by Application.
     */
    /**
     * @internal
     * Drops everything currently held, on focus loss or a hidden tab.
     *
     * @remarks
     * A browser delivers `keydown` and then no `keyup` when the window loses
     * focus, and no `mouseup` when a button is released outside the canvas. So
     * a key held across an Alt-Tab, or a drag that ends off-canvas, stayed down
     * for the rest of the session — the character kept walking after the user
     * came back.
     *
     * Held state is cleared; no synthetic "up" is raised. Polling
     * ({@link getKey}, {@link getMouseButton}) therefore reports the truth
     * immediately, while code listening for a *release* does not receive one
     * the user never performed. That is the same trade Unity makes when focus
     * is lost.
     *
     * **NEVER use in user-facing code.**
     */
    public static _clearHeldState(): void {
        Input._currentKeys.clear();
        for (let i = 0; i < 3; i++) Input._mouseButtons[i] = false;
    }

    public static _resetFrame(): void {
        Input._downKeys.clear();
        Input._upKeys.clear();

        for (let i = 0; i < 3; i++) {
            Input._mouseDowns[i] = false;
            Input._mouseUps[i] = false;
        }

        Input._mouseScrollDelta.set(0, 0);
        Input._mouseDelta.set(0, 0);
    }

    /**
     * @internal
     * Updates smoothed axis values. Called once per frame by Application
     * right after `Time._update`, with the unscaled delta time.
     *
     * @param dt  unscaled delta time for this frame (seconds).
     */
    public static _updateAxes(dt: number): void {
        Input._smoothAxis("Horizontal", dt);
        Input._smoothAxis("Vertical", dt);
    }

    // ==================== HOST INJECTION ====================

    /** Events a host queued with {@link _inject}, applied at the start of the next frame. */
    private static readonly _injected: InjectedInput[] = [];

    private static _pressKey(code: string): void {
        Input._currentKeys.add(code);
        Input._downKeys.add(code);
    }

    private static _releaseKey(code: string): void {
        if (!Input._currentKeys.delete(code)) return;
        Input._upKeys.add(code);
    }

    private static _pressButton(b: number): void {
        if (b < 0 || b > 2) return;
        Input._mouseButtons[b] = true;
        Input._mouseDowns[b] = true;
    }

    private static _releaseButton(b: number): void {
        if (b < 0 || b > 2 || !Input._mouseButtons[b]) return;
        Input._mouseButtons[b] = false;
        Input._mouseUps[b] = true;
    }

    private static _moveTo(x: number, y: number): void {
        Input._mouseDelta.set(Input._mouseDelta.x + x - Input._mousePosition.x, Input._mouseDelta.y + y - Input._mousePosition.y);
        Input._mousePosition.set(x, y);
    }

    /**
     * @internal
     * Queues synthetic input from the host. The whole batch is checked first and nothing is queued when any event is
     * malformed. Returns the problem, or null when the batch was queued.
     */
    public static _inject(events: readonly InjectedInput[]): string | null {
        if (!Array.isArray(events)) return "events must be an array.";
        const keys: ReadonlySet<string> = new Set(Object.values(KeyCode));
        for (const [i, e] of events.entries()) {
            const at = `events[${i}]`;
            if (typeof e !== "object" || e === null) return `${at} must be an object.`;
            switch (e.type) {
                case "keydown":
                case "keyup":
                    if (typeof e.key !== "string" || !keys.has(e.key)) return `${at}: unknown key "${String(e.key)}" (use a KeyCode value such as "Space" or "KeyW").`;
                    break;
                case "pointermove":
                case "pointerdown":
                case "pointerup":
                    if (!Number.isFinite(e.x) || !Number.isFinite(e.y)) return `${at}: x and y must be finite numbers.`;
                    if (e.button !== undefined && ![0, 1, 2].includes(e.button)) return `${at}: button must be 0, 1 or 2.`;
                    break;
                case "wheel":
                    if (!Number.isFinite(e.dy)) return `${at}: dy must be a finite number.`;
                    break;
                default:
                    return `${at}: unknown type "${String((e as { type?: unknown }).type)}".`;
            }
        }
        for (const e of events) Input._injected.push({ ...e });
        return null;
    }

    /** @internal Applies the queued host input in order. Called by Application at the start of each frame. */
    public static _applyInjected(): void {
        for (const e of Input._injected.splice(0)) {
            switch (e.type) {
                case "keydown": if (!Input._currentKeys.has(e.key)) Input._pressKey(e.key); break;
                case "keyup": Input._releaseKey(e.key); break;
                case "pointermove": Input._moveTo(e.x, e.y); break;
                case "pointerdown": Input._moveTo(e.x, e.y); Input._pressButton(e.button ?? 0); break;
                case "pointerup": Input._moveTo(e.x, e.y); Input._releaseButton(e.button ?? 0); break;
                case "wheel": Input._mouseScrollDelta.set(Input._mouseScrollDelta.x, Input._mouseScrollDelta.y + e.dy); break;
            }
        }
    }

    // ==================== KEYBOARD API ====================

    /**
     * Returns `true` while the specified key is held down.
     *
     * @remarks
     * Equivalent to Unity's `Input.GetKey()`.
     */
    public static getKey(keyCode: KeyCode | string): boolean {
        return Input._currentKeys.has(keyCode);
    }

    /**
     * Returns `true` during the frame the key was pressed.
     *
     * @remarks
     * Equivalent to Unity's `Input.GetKeyDown()`.
     */
    public static getKeyDown(keyCode: KeyCode | string): boolean {
        return Input._downKeys.has(keyCode);
    }

    /**
     * Returns `true` during the frame the key was released.
     *
     * @remarks
     * Equivalent to Unity's `Input.GetKeyUp()`.
     */
    public static getKeyUp(keyCode: KeyCode | string): boolean {
        return Input._upKeys.has(keyCode);
    }

    /**
     * Returns `true` if any key is currently held down.
     *
     * @remarks
     * Equivalent to Unity's `Input.anyKey`.
     */
    public static get anyKey(): boolean {
        return Input._currentKeys.size > 0;
    }

    /**
     * Returns `true` if any key was pressed this frame.
     *
     * @remarks
     * Equivalent to Unity's `Input.anyKeyDown`.
     */
    public static get anyKeyDown(): boolean {
        return Input._downKeys.size > 0;
    }

    // ==================== MOUSE API ====================

    /**
     * Returns `true` while the specified mouse button is held.
     *
     * @param button  `0` = Left, `1` = Middle, `2` = Right
     *
     * @remarks
     * Equivalent to Unity's `Input.GetMouseButton()`.
     */
    public static getMouseButton(button: number): boolean {
        return Input._mouseButtons[button] ?? false;
    }

    /**
     * Returns `true` during the frame the mouse button was pressed.
     *
     * @param button  `0` = Left, `1` = Middle, `2` = Right
     *
     * @remarks
     * Equivalent to Unity's `Input.GetMouseButtonDown()`.
     */
    public static getMouseButtonDown(button: number): boolean {
        return Input._mouseDowns[button] ?? false;
    }

    /**
     * Returns `true` during the frame the mouse button was released.
     *
     * @param button  `0` = Left, `1` = Middle, `2` = Right
     *
     * @remarks
     * Equivalent to Unity's `Input.GetMouseButtonUp()`.
     */
    public static getMouseButtonUp(button: number): boolean {
        return Input._mouseUps[button] ?? false;
    }

    /**
     * The current mouse position in pixel coordinates relative to the canvas.
     *
     * Returns a **copy**  modifications do not affect internal state.
     *
     * @remarks
     * Equivalent to Unity's `Input.mousePosition`.
     * Note: Unity uses bottom-left origin; we use top-left (CSS convention).
     */
    public static get mousePosition(): Vector2 {
        return Input._mousePosition.clone();
    }

    /**
     * The mouse scroll delta accumulated during this frame.
     *
     * - `y > 0`  scrolled up
     * - `y < 0`  scrolled down
     * - `x`  horizontal scroll (if available)
     *
     * Returns a **copy**  modifications do not affect internal state.
     *
     * @remarks
     * Equivalent to Unity's `Input.mouseScrollDelta`.
     */
    public static get mouseScrollDelta(): Vector2 {
        return Input._mouseScrollDelta.clone();
    }

    /**
     * The mouse movement delta since the last frame, in pixels.
     *
     * Works in both normal and pointer-lock mode. In pointer-lock mode
     * this provides unlimited mouse movement (no screen edge clamping).
     *
     * Returns a **copy** — modifications do not affect internal state.
     *
     * @remarks
     * Similar to Unity's `Input.GetAxis("Mouse X")` / `"Mouse Y"`,
     * but returns raw pixel delta rather than a normalized value.
     * Divide by screen dimensions or a sensitivity factor as needed.
     */
    public static get mouseDelta(): Vector2 {
        return Input._mouseDelta.clone();
    }

    /**
     * Whether the cursor is currently locked (pointer lock active).
     *
     * When locked, the cursor is hidden and mouse movement is unlimited
     * (not clamped to screen edges). Use {@link lockCursor} to activate.
     *
     * @remarks
     * Equivalent to Unity's `Cursor.lockState == CursorLockMode.Locked`.
     */
    public static get cursorLocked(): boolean {
        return Input._cursorLocked;
    }

    /**
     * Locks the cursor to the canvas (hides cursor, enables unlimited movement).
     *
     * Must be called from a user gesture (click, keypress) due to
     * browser security restrictions.
     *
     * @remarks
     * Equivalent to Unity's `Cursor.lockState = CursorLockMode.Locked`.
     */
    public static lockCursor(): void {
        if (Input._canvas && !Input._cursorLocked) {
            Input._canvas.requestPointerLock();
        }
    }

    /**
     * Unlocks the cursor (shows cursor, normal mouse behavior).
     *
     * @remarks
     * Equivalent to Unity's `Cursor.lockState = CursorLockMode.None`.
     */
    public static unlockCursor(): void {
        if (Input._cursorLocked) {
            document.exitPointerLock();
        }
    }

    // ==================== AXIS API ====================

    /**
     * Returns a smoothed value between `-1` and `1` for the named axis.
     *
     * The value accelerates toward the target and decelerates back to zero,
     * providing smooth, natural-feeling movement.
     *
     * Supported axes: `"Horizontal"`, `"Vertical"`.
     *
     * @remarks
     * Equivalent to Unity's `Input.GetAxis()`.
     * For raw (instant) values, use {@link getAxisRaw}.
     */
    public static getAxis(axisName: "Horizontal" | "Vertical"): number {
        return Input._axisValues.get(axisName) ?? 0;
    }

    /**
     * Returns the raw (un-smoothed) input for the named axis.
     *
     * Returns `-1`, `0`, or `1` instantly based on current key state.
     *
     * @remarks
     * Equivalent to Unity's `Input.GetAxisRaw()`.
     */
    public static getAxisRaw(axisName: "Horizontal" | "Vertical"): number {
        let value = 0;

        if (axisName === "Horizontal") {
            if (Input.getKey(KeyCode.KeyD) || Input.getKey(KeyCode.ArrowRight)) value += 1;
            if (Input.getKey(KeyCode.KeyA) || Input.getKey(KeyCode.ArrowLeft)) value -= 1;
        } else if (axisName === "Vertical") {
            if (Input.getKey(KeyCode.KeyW) || Input.getKey(KeyCode.ArrowUp)) value += 1;
            if (Input.getKey(KeyCode.KeyS) || Input.getKey(KeyCode.ArrowDown)) value -= 1;
        }

        return value;
    }


    // ==================== PRIVATE HELPERS ====================

    /**
     * Smooths a single axis value toward its target using sensitivity/gravity.
     * @internal
     */
    private static _smoothAxis(axisName: string, dt: number): void {
        const raw = Input.getAxisRaw(axisName as "Horizontal" | "Vertical");
        const current = Input._axisValues.get(axisName) ?? 0;
        let next: number;

        if (raw !== 0) {
            // Move toward target at sensitivity rate
            next = current + raw * Input._AXIS_SENSITIVITY * dt;
            // Clamp to [-1, 1] and don't overshoot target
            next = Math.max(-1, Math.min(1, next));
            // Don't overshoot past the raw target
            if (raw > 0 && next > raw) next = raw;
            if (raw < 0 && next < raw) next = raw;
        } else {
            // No input decay back toward zero at gravity rate
            if (current > 0) {
                next = Math.max(0, current - Input._AXIS_GRAVITY * dt);
            } else if (current < 0) {
                next = Math.min(0, current + Input._AXIS_GRAVITY * dt);
            } else {
                next = 0;
            }
        }

        Input._axisValues.set(axisName, next);
    }
}