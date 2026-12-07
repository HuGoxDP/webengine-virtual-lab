/**
 * One-way gate for host-only diagnostics (log capture, the runtime bridge).
 * Closed by default; a host opens it before any scenario script runs, and the
 * scenario loader freezes it before importing one, so scenario code can never open it.
 * @internal
 */
export class HostLock {
    private static _open = false;
    private static _frozen = false;
    private static _write = false;

    public static get isOpen(): boolean {
        return HostLock._open;
    }

    /** Opens the lock. Returns false once frozen. */
    public static open(): boolean {
        if (HostLock._frozen) return false;
        HostLock._open = true;
        return true;
    }

    /** Whether the host also allowed the bridge to change the scene. */
    public static get writeOpen(): boolean {
        return HostLock._open && HostLock._write;
    }

    /** Opens the lock and the write permission. Returns false once frozen. */
    public static openWrite(): boolean {
        if (!HostLock.open()) return false;
        HostLock._write = true;
        return true;
    }

    /** Permanently fixes the lock in its current state. */
    public static freeze(): void {
        HostLock._frozen = true;
    }

    /** Tests only. */
    public static _resetForTests(): void {
        HostLock._open = false;
        HostLock._frozen = false;
        HostLock._write = false;
    }
}
