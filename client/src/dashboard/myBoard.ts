import { BOARD_TYPES } from "@protolab/shared";
import { create } from "zustand";

const KEY = "protolab:parts-board";
const saved = () => { const b = localStorage.getItem(KEY); return b && (BOARD_TYPES as readonly string[]).includes(b) ? b : "arduino-uno"; };
/** The board the student says they have. The planner and the parts library both write for it. */
export const useMyBoard = create<{ board: string; choose(board: string): void }>((set) => ({ board: saved(), choose: (board) => { set({ board }); localStorage.setItem(KEY, board); } }));
