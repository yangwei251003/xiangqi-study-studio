export type Kind =
  | "opening"
  | "master"
  | "tactic"
  | "mate"
  | "ending"
  | "strategy";
export interface Line {
  name: string;
  moves: string[];
  notes?: string[];
  intro?: string;
  source?: { label: string; url?: string; role?: string };
  analysis?: { boundedComparison?: boolean; main?: unknown };
}
export interface Study {
  id: string;
  kind: Kind;
  title: string;
  summary: string;
  tags: string[];
  source?: { label: string; url?: string };
  fen?: string;
  startPly?: number;
  lines: Line[];
  evidence?: { condition?: string; root?: { depth: number; moves: string[] } };
  players?: string[];
  result?: string;
  event?: string;
  year?: number;
}
export interface BoardState {
  fen: string;
  last?: string;
  selected?: string;
  targets?: string[];
  marker?: "check" | "mate" | "key";
  transition?: "move" | "branch" | "chapter" | "jump" | "restore";
  annotated?: string[];
  recommended?: string;
  checks?: string[];
  beat?: import("./board/motion").MoveBeat;
}
export interface BoardSettings {
  skin: "wood" | "metal";
  coordinates: boolean;
  paths: boolean;
  guides: boolean;
  sound: boolean;
  coachVoice: boolean;
  demoVoice: boolean;
  reduced: boolean;
  rotate: boolean;
}
export interface BoardView {
  setPosition(state: BoardState): void;
  configure(options: BoardSettings): void;
  resetCamera(): void;
  dispose(): void;
}
