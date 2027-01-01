// Globals installed by the isolated scene page before any project is mounted.
type TextureSlot = string | { name?: string } | null;
type ParticleLayers = Map<number, unknown[]>;

declare const SceneClock: {
  attach(layers: unknown[], recomputeVisibility: () => void): void;
  particles(systems: ParticleLayers): void;
};
declare const SceneMotion: {
  attach(layers: unknown[], general: unknown): void;
  frame(systems: ParticleLayers, dt: number, snapshot: unknown, dirty: Set<unknown>): void;
};
declare const SceneImages: {
  get(token: string): Blob | undefined;
  slots(layer: unknown, base?: TextureSlot[]): TextureSlot[];
  apply(textures: Map<string, unknown>, properties: Set<string>): void;
};
