import { test, expect } from "vitest";
import { GameObject } from "../../src/engine/core/GameObject";
import { ScriptableBehaviour } from "../../src/engine/core/ScriptableBehaviour";
import { SceneManager } from "../../src/engine/core/SceneManager";

const log: string[] = [];
class Follower extends ScriptableBehaviour {
    public player!: Player;
    public override update(): void { log.push("follower.update ready=" + this.player.ready); }
}
class Player extends ScriptableBehaviour {
    public ready = false;
    public override start(): void { this.ready = true; log.push("player.start"); }
}
test("all Start before any Update in first frame", () => {
    const f = new GameObject("F").addComponent(Follower);
    const p = new GameObject("P").addComponent(Player);
    f.player = p;
    SceneManager.activeScene._update();
    console.log(log.join(" | "));
    expect(log[0]).toBe("player.start");
    expect(log).toContain("follower.update ready=true");
    f.gameObject.destroyImmediate(); p.gameObject.destroyImmediate();
});
