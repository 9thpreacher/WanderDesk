import { Container } from 'pixi.js';

/**
 * Abstract base class for all visual stages in Pixel Journey Desktop:
 * - `SceneryRoadStage` (continuous outdoor parallax journey)
 * - `LandmarkInteriorStage` (real-time decoupled interior performances)
 * - `AirportCutsceneStage` (DLC cross-border flight transition)
 */
export abstract class StageBase {
  public readonly container = new Container();
  protected logicalWidth: number;
  protected logicalHeight: number;
  protected groundY: number;

  constructor(logicalWidth: number, logicalHeight: number, groundY: number) {
    this.logicalWidth = logicalWidth;
    this.logicalHeight = logicalHeight;
    this.groundY = groundY;
    this.container.visible = false;
  }

  public onEnter(): void {
    this.container.visible = true;
  }

  public onExit(): void {
    this.container.visible = false;
  }

  public abstract update(dtSec: number): void;

  public destroy(): void {
    this.container.destroy({ children: true });
  }
}
