import {
    ScenarioBehaviour, GameObject, Camera, PointLight, AmbientLight, MeshFilter, MeshRenderer,
    Mesh, StandardMaterial, Color, Vector2, Vector3, Input, KeyCode,
    Canvas, RectTransform, UIText, Slider, Toggle,
} from "WebEngineTS";

export default class Lamp extends ScenarioBehaviour {
    private _slider!: Slider;
    private _label!: UIText;
    private _light!: PointLight;
    private _cube!: GameObject;

    private makeUi(parent: GameObject, name: string, y: number, h: number): GameObject {
        const go = new GameObject(name);
        go.transform.setParent(parent.transform, false);
        const r = go.addComponent(RectTransform);
        r.anchorMin = new Vector2(1, 0); r.anchorMax = new Vector2(1, 0); r.pivot = new Vector2(1, 0);
        r.anchoredPosition = new Vector2(-20, y);
        r.sizeDelta = new Vector2(220, h);
        return go;
    }

    override async awake(): Promise<void> {
        const cam = new GameObject("Main Camera");
        cam.tag = "MainCamera";
        cam.addComponent(Camera);
        cam.transform.position = new Vector3(0, 2.5, -5);
        cam.transform.lookAt(Vector3.zero);

        const amb = new GameObject("Ambient");
        amb.addComponent(AmbientLight).intensity = 0.2;

        const floor = new GameObject("Floor");
        floor.addComponent(MeshFilter).sharedMesh = Mesh.createPlane();
        const fm = new StandardMaterial();
        fm.color = new Color(0.6, 0.6, 0.6, 1);
        floor.addComponent(MeshRenderer).sharedMaterial = fm;
        floor.transform.localScale = new Vector3(2, 1, 2);

        this._cube = new GameObject("Cube");
        this._cube.addComponent(MeshFilter).sharedMesh = Mesh.createCube();
        const cm = new StandardMaterial();
        cm.color = new Color(0.9, 0.3, 0.2, 1);
        this._cube.addComponent(MeshRenderer).sharedMaterial = cm;
        this._cube.transform.position = new Vector3(0, 0.5, 0);

        const lamp = new GameObject("Lamp");
        lamp.transform.position = new Vector3(0, 2.5, 0);
        this._light = lamp.addComponent(PointLight);
        this._light.intensity = 2;
        this._light.range = 15;

        const hud = new GameObject("HUD");
        hud.addComponent(Canvas);

        const labelGo = this.makeUi(hud, "Intensity Label", 12, 28);
        this._label = labelGo.addComponent(UIText);
        this._label.fontSize = 20;
        this._label.color = Color.white;

        const sliderGo = this.makeUi(hud, "Intensity Slider", 48, 24);
        this._slider = sliderGo.addComponent(Slider);
        this._slider.minValue = 0;
        this._slider.maxValue = 5;
        this._slider.value = 2;
        this._slider.onValueChanged.addListener((v: number) => this.apply(v));

        const toggleGo = this.makeUi(hud, "Show Cube Toggle", 84, 28);
        const toggle = toggleGo.addComponent(Toggle);
        toggle.label = "Show cube";
        toggle.isOn = true;
        toggle.onValueChanged.addListener((on: boolean) => this._cube.setActive(on));

        this.apply(2);
    }

    private apply(v: number): void {
        this._light.intensity = v;
        this._label.text = `Intensity: ${v.toFixed(1)}`;
    }

    override update(): void {
        if (Input.getKeyDown(KeyCode.KeyR)) this._slider.value = 2;
    }
}
