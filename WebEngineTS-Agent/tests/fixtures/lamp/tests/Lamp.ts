import { PointLight, ScenarioTest, Slider, Toggle, UIText } from "WebEngineTS";
import type { TestContext } from "WebEngineTS";

const slider = (t: TestContext) => t.find("HUD/Intensity Slider").getComponent(Slider)!;

ScenarioTest.define("the slider sets the lamp intensity and the label", async t => {
    slider(t).value = 4;
    await t.frames(1);
    t.expect(t.find("Lamp").getComponent(PointLight)!.intensity).toBeCloseTo(4, 2);
    t.expect(t.find("HUD/Intensity Label").getComponent(UIText)!.text).toBe("Intensity: 4.0");
});

ScenarioTest.define("switching the toggle off hides the cube", async t => {
    t.expect(t.find("Cube").activeSelf).toBeTruthy();
    t.find("HUD/Show Cube Toggle").getComponent(Toggle)!.isOn = false;
    await t.frames(1);
    t.expect(t.find("Cube").activeSelf).toBe(false);
});

ScenarioTest.define("pressing R resets the slider to 2", async t => {
    slider(t).value = 5;
    await t.press("KeyR");
    t.expect(slider(t).value).toBeCloseTo(2, 2);
    t.expect(t.find("Lamp").getComponent(PointLight)!.intensity).toBeCloseTo(2, 2);
});
