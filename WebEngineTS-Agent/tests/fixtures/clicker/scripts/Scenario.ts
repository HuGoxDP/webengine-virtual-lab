import {
    ScenarioBehaviour, GameObject, Camera, DirectionalLight, AmbientLight, MeshFilter, MeshRenderer,
    Mesh, StandardMaterial, Color, Vector2, Vector3, Quaternion, Input, KeyCode,
    Canvas, RectTransform, UIText, UIImage, Button, TextAlignment, VerticalAlignment,
} from "WebEngineTS";

export default class Clicker extends ScenarioBehaviour {
    private _sphere!: GameObject;
    private _material!: StandardMaterial;
    private _label!: UIText;
    private _clicks = 0;
    private readonly _blue = new Color(0.1, 0.2, 1, 1);
    private readonly _red = new Color(1, 0.1, 0.1, 1);

    override async awake(): Promise<void> {
        const cam = new GameObject("Main Camera");
        cam.tag = "MainCamera";
        cam.addComponent(Camera);
        cam.transform.position = new Vector3(0, 1, -6);
        cam.transform.lookAt(Vector3.zero);

        const sun = new GameObject("Sun");
        sun.addComponent(DirectionalLight);
        sun.transform.rotation = Quaternion.euler(50, -30, 0);
        new GameObject("Ambient").addComponent(AmbientLight).intensity = 0.3;

        this._sphere = new GameObject("Sphere");
        this._sphere.addComponent(MeshFilter).sharedMesh = Mesh.createSphere();
        this._material = new StandardMaterial();
        this._material.color = this._blue.clone();
        this._sphere.addComponent(MeshRenderer).sharedMaterial = this._material;

        const hud = new GameObject("HUD");
        hud.addComponent(Canvas);

        const panel = new GameObject("Panel");
        panel.transform.setParent(hud.transform, false);
        const prect = panel.addComponent(RectTransform);
        prect.anchorMin = new Vector2(0.5, 1);
        prect.anchorMax = new Vector2(0.5, 1);
        prect.pivot = new Vector2(0.5, 1);
        prect.anchoredPosition = new Vector2(0, -20);
        prect.sizeDelta = new Vector2(240, 110);
        panel.addComponent(UIImage).color = new Color(0, 0, 0, 0.5);

        const labelObj = new GameObject("Clicks Label");
        labelObj.transform.setParent(panel.transform, false);
        const lrect = labelObj.addComponent(RectTransform);
        lrect.anchorMin = new Vector2(0, 0);
        lrect.anchorMax = new Vector2(0, 0);
        lrect.pivot = new Vector2(0, 0);
        lrect.anchoredPosition = new Vector2(10, 8);
        lrect.sizeDelta = new Vector2(220, 30);
        this._label = labelObj.addComponent(UIText);
        this._label.fontSize = 22;
        this._label.color = Color.white;
        this._label.alignment = TextAlignment.Center;
        this._label.verticalAlignment = VerticalAlignment.Middle;
        this._label.text = "Clicks: 0";

        const btnObj = new GameObject("Grow Button");
        btnObj.transform.setParent(panel.transform, false);
        const brect = btnObj.addComponent(RectTransform);
        brect.anchorMin = new Vector2(0, 0);
        brect.anchorMax = new Vector2(0, 0);
        brect.pivot = new Vector2(0, 0);
        brect.anchoredPosition = new Vector2(40, 50);
        brect.sizeDelta = new Vector2(160, 46);
        const img = btnObj.addComponent(UIImage);
        img.color = new Color(0.2, 0.5, 0.9, 1);
        const btn = btnObj.addComponent(Button);
        btn.targetGraphic = img;
        btn.onClick.addListener(() => this._grow());

        const txtObj = new GameObject("Grow Text");
        txtObj.transform.setParent(btnObj.transform, false);
        const trect = txtObj.addComponent(RectTransform);
        trect.anchorMin = new Vector2(0, 0);
        trect.anchorMax = new Vector2(1, 1);
        trect.pivot = new Vector2(0.5, 0.5);
        trect.sizeDelta = new Vector2(0, 0);
        const t = txtObj.addComponent(UIText);
        t.text = "Grow";
        t.fontSize = 22;
        t.color = Color.white;
        t.alignment = TextAlignment.Center;
        t.verticalAlignment = VerticalAlignment.Middle;
    }

    override update(): void {
        if (Input.getKeyDown(KeyCode.Space)) this._grow();
    }

    private _grow(): void {
        this._clicks++;
        this._label.text = `Clicks: ${this._clicks}`;
        const s = Math.pow(1.1, this._clicks);
        this._sphere.transform.localScale = new Vector3(s, s, s);
        Color.Lerp(this._blue, this._red, Math.min(this._clicks / 10, 1), this._material.color);
        this._material.color = this._material.color;
    }
}
