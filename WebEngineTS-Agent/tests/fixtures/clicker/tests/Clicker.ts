import { ScenarioTest, UIText } from "WebEngineTS";
import type { TestContext } from "WebEngineTS";

const clicks = (t: TestContext): number => Number(/\d+/.exec(t.find("HUD/Panel/Clicks Label").getComponent(UIText)!.text)![0]);

// Order matters: Space runs before any click, because a clicked button stays selected and also submits on Space.
ScenarioTest.define("Space counts one click", async t => {
    const before = clicks(t);
    await t.press("Space");
    t.expect(clicks(t)).toBe(before + 1);
});

ScenarioTest.define("clicking the button counts one click and grows the sphere", async t => {
    const before = clicks(t);
    const scale = t.find("Sphere").transform.localScale.x;
    await t.click("HUD/Panel/Grow Button");
    await t.frames(1);
    t.expect(clicks(t)).toBe(before + 1);
    t.expect(t.find("Sphere").transform.localScale.x).toBeCloseTo(scale * 1.1, 3);
});
