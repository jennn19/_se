export interface AuctionConfig {
  itemName: string;
  startingPrice: number;
  minIncrement: number;
  durationSeconds: number;
}

export type AuctionPhase = "idle" | "live" | "ended";

export interface Bid {
  id: string;
  nickname: string;
  amount: number;
  at: number;
}

export interface DrawResult {
  winner: string;
  participants: string[];
  amount: number;
  at: number;
}

export interface AuctionState {
  phase: AuctionPhase;
  config: AuctionConfig | null;
  currentPrice: number;
  leader: string | null;
  bids: Bid[];
  endsAt: number | null;
  startedAt: number | null;
  endedAt: number | null;
  draw: DrawResult | null;
  extensions: number;
  version: number;
  roundId?: string | null;
}

export type BidRejectReason =
  | "INVALID_NICKNAME"
  | "INVALID_AMOUNT"
  | "NOT_STARTED"
  | "AUCTION_ENDED"
  | "BID_TOO_LOW";

export interface BidResult {
  ok: boolean;
  reason?: BidRejectReason;
  message: string;
  bid?: Bid;
  state: AuctionState;
}

export interface ActionResult {
  ok: boolean;
  message: string;
  state: AuctionState;
}

export interface DrawActionResult extends ActionResult {
  draw: DrawResult | null;
}

export type ServerMessage =
  | { type: "hello"; state: AuctionState }
  | { type: "state"; state: AuctionState }
  | { type: "bid"; bid: Bid; state: AuctionState }
  | { type: "draw"; draw: DrawResult; state: AuctionState }
  | { type: "end"; state: AuctionState }
  | {
      type: "bid-result";
      ok: boolean;
      message: string;
      reason?: BidRejectReason;
      requestId?: string;
      state: AuctionState;
    };

export type ClientMessage =
  | {
      kind: "bid";
      nickname: string;
      amount: number;
      clientId?: string;
      roundId?: string;
      bidder?: string;
      name?: string;
      price?: number;
      requestId?: string;
    }
  | { kind: "ping" };

export function createInitialState(): AuctionState {
  return {
    phase: "idle",
    config: null,
    currentPrice: 0,
    leader: null,
    bids: [],
    endsAt: null,
    startedAt: null,
    endedAt: null,
    draw: null,
    extensions: 0,
    version: 0,
    roundId: null,
  };
}
