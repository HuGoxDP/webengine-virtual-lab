import '@angular/compiler';
import { describe, it, expect, vi } from 'vitest';
import { Injector, runInInjectionContext } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Subject } from 'rxjs';
import { TelemetryService } from '../app/services/telemetry.service';

describe('bug', () => {
  it('session in flight at endSession gets closed', async () => {
    const store: any = {}; 
    (globalThis as any).localStorage = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => (store[k] = v) };
    const beacon = vi.fn();
    Object.defineProperty(globalThis, 'navigator', { value: { sendBeacon: beacon }, configurable: true });
    const subj = new Subject<any>();
    const http = { post: () => subj };
    const inj = Injector.create({ providers: [{ provide: HttpClient, useValue: http }] });
    const svc = runInInjectionContext(inj, () => new TelemetryService());
    const p = svc.startSession('s1');
    svc.endSession();
    subj.next({ sessionId: 'abc' }); subj.complete();
    await p;
    expect(beacon).toHaveBeenCalledTimes(1);
  });
});
