/**
 * One-way gate for host-only diagnostics (log capture, the runtime bridge).
 * Closed by default; a host opens it before any scenario script runs, and the
 * scenario loader freezes it before importing one, so scenario code can never open it.
 * @internal
 */
export class HostLock {
    private static _open = false;
    private static _frozen = false;

    public static get isOpen(): boolean {
        return HostLock._open;
    }

    /** Opens the lock. Returns false once frozen. */
    public static open(): boolean {
        if (HostLock._frozen) return false;
        HostLock._open = true;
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
    }
}
