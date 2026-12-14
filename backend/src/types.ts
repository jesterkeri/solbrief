export interface Env {
  DB: D1Database;
  COINGECKO_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
  TICKER?: DurableObjectNamespace; // drives the collectors (src/ticker.ts)
}

export type EventType = "price_move" | "liquidity_withdrawal" | "opportunity" | "sdk_major";

// Brief section 5 Event. Documented additions (optional): evidence.priceUsd, evidence.windowStart,
// evidence.rewardToken, evidence.rewardAmount, evidence.version, requirements.eligibility.
export type Event = {
  id: string;
  type: EventType;
  observedAt: string;
  subject: { token?: string; pool?: string; listingSlug?: string; jobId?: string; pkg?: string };
  evidence: {
    source: "coingecko" | "superteam" | "npm" | "web";
    title?: string;          // listing title as its source states it
    sponsor?: string;        // superteam: sponsor name
    sponsorVerified?: boolean;
    superteamChapter?: boolean; // superteam: posted by a verified Superteam chapter itself
    deadlineQuote?: string;  // web: the sentence on the source page that states the deadline (verified present)
    prizeText?: string;      // no longer written: web finds carry no prize (2026-12-13); rows stored before may have one
    foundBy?: string;        // web: the model that found it
    txSignature?: string;
    amountUsd?: number;
    pctMove?: number;
    url?: string;
    priceUsd?: number;
    windowStart?: string;
    rewardToken?: string;
    rewardAmount?: number;
    listingType?: "bounty" | "project" | "hackathon";
    version?: string;
    major?: number;
    publishedAt?: string;
  };
  deadline?: string;
  storedAt?: string; // when the backend stored it (read API only); `since` compares against this
  seq?: number;      // read API only: polling cursor, pass the largest seen as `after`
  requirements?: { skills?: string[]; region?: string[]; seniority?: string; eligibility?: string };
};
