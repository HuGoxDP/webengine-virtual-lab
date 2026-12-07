import { GameObject, RectTransform, Slider, Toggle, Vector2 } from "WebEngineTS";

/** A speed slider and a pause toggle under `hud` (the Canvas object). */
export function addControls(hud: GameObject, onSpeed: (value: number) => void): { slider: Slider; toggle: Toggle } {
    const sliderObject = new GameObject("Speed Slider");
    sliderObject.transform.setParent(hud.transform, false);
    const sliderRect = sliderObject.addComponent(RectTransform);
    sliderRect.anchorMin = new Vector2(0, 0); sliderRect.anchorMax = new Vector2(0, 0);   // top-left, Y-down
    sliderRect.pivot = new Vector2(0, 0); sliderRect.anchoredPosition = new Vector2(12, 60);
    sliderRect.sizeDelta = new Vector2(200, 24);
    const slider = sliderObject.addComponent(Slider);
    slider.minValue = 0;
    slider.maxValue = 10;
    slider.onValueChanged.addListener(onSpeed);
    slider.setValueWithoutNotify(5);                 // initial state: the listener does not run

    const toggleObject = new GameObject("Pause Toggle");
    toggleObject.transform.setParent(hud.transform, false);
    const toggleRect = toggleObject.addComponent(RectTransform);
    toggleRect.anchorMin = new Vector2(0, 0); toggleRect.anchorMax = new Vector2(0, 0);
    toggleRect.pivot = new Vector2(0, 0); toggleRect.anchoredPosition = new Vector2(12, 100);
    toggleRect.sizeDelta = new Vector2(24, 24);
    const toggle = toggleObject.addComponent(Toggle);
    toggle.onValueChanged.addListener(paused => sliderObject.setActive(!paused));   // hides the slider while ticked
    return { slider, toggle };
}
