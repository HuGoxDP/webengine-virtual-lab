import { test, expect } from "vitest";
import { CoroutineRunner } from "../../src/engine/core/Coroutine";
import { Time } from "../../src/engine/core/Time";
(Time as any)._deltaTime = 1/60; (Time as any)._unscaledDeltaTime = 1/60;

test("a: stopAll from inside coroutine does not throw", () => {
  const r = new CoroutineRunner();
  function* A(): Generator<any> { yield null; yield null; yield null; }
  function* B(): Generator<any> { yield null; r.stopAllCoroutines(); yield null; }
  r.startCoroutine(A()); r.startCoroutine(B());
  expect(() => r.tickUpdate()).not.toThrow();
});

test("b: stopCoroutine(A) from B does not advance B twice", () => {
  const r = new CoroutineRunner();
  let steps = 0;
  function* A(): Generator<any> { yield null; yield null; }
  let a: any;
  function* B(): Generator<any> { yield null; r.stopCoroutine(a); steps++; yield null; steps++; yield null; steps++; }
  a = r.startCoroutine(A()); r.startCoroutine(B());
  r.tickUpdate();
  expect(steps).toBe(1);
});
