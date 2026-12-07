import {
    ScenarioBehaviour, GameObject, Camera, DirectionalLight, MeshFilter, MeshRenderer,
    Mesh, StandardMaterial, Color, Vector2, Vector3, Quaternion, Time, Debug,
    Canvas, RectTransform, UIText,
} from "WebEngineTS";

export default class SpinningCube extends ScenarioBehaviour {
    private _cube!: GameObject;
    private _fps!: UIText;

    override async awake(): Promise<void> {
        const cameraObject = new GameObject("Main Camera");
        cameraObject.tag = "MainCamera";
        cameraObject.addComponent(Camera);
        cameraObject.transform.position = new Vector3(0, 1.5, -4);
        cameraObject.transform.lookAt(Vector3.zero);

        const sun = new GameObject("Sun");
        sun.addComponent(DirectionalLight);
        sun.transform.rotation = Quaternion.euler(50, -30, 0);

        this._cube = new GameObject("Cube");
        this._cube.addComponent(MeshFilter).sharedMesh = Mesh.createCube();
        const material = new StandardMaterial();
        material.color = new Color(0.9, 0.3, 0.2, 1);
        this._cube.addComponent(MeshRenderer).sharedMaterial = material;

        const hud = new GameObject("HUD");
        hud.addComponent(Canvas);
        const labelObject = new GameObject("FPS Label");
        labelObject.transform.setParent(hud.transform, false);
        const rect = labelObject.addComponent(RectTransform);
        rect.anchorMin = new Vector2(0, 0);   // UI is Y-down: (0, 0) is the top-left corner
        rect.anchorMax = new Vector2(0, 0);
        rect.pivot = new Vector2(0, 0);
        rect.anchoredPosition = new Vector2(12, 12);
        rect.sizeDelta = new Vector2(160, 32);
        this._fps = labelObject.addComponent(UIText);
        this._fps.fontSize = 22;
        this._fps.color = Color.white;

        Debug.log("SpinningCube ready");
    }

    override update(): void {
        this._cube.transform.rotate(new Vector3(0, 90 * Time.deltaTime, 0));
        this._fps.text = `FPS ${Math.round(1 / Math.max(Time.unscaledDeltaTime, 1e-6))}`;
    }
}
