import {
    ScenarioBehaviour, GameObject, Camera, DirectionalLight, MeshFilter, MeshRenderer,
    Mesh, StandardMaterial, Color, Vector3, Quaternion, Time, Debug,
} from "WebEngineTS";

export default class SpinningCube extends ScenarioBehaviour {
    private _cube!: GameObject;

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

        Debug.log("SpinningCube ready");
    }

    override update(): void {
        this._cube.transform.rotate(new Vector3(0, 90 * Time.deltaTime, 0));
    }
}
