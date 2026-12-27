/** A finished innings' AI summary, as fans receive it. */
export interface InningsSummaryView {
  matchId: string;
  innings: number;
  summary: string;
  highlights: string[];
  createdAt: string;
}

/** Pushed on `/ws` to every socket of the match once an innings summary is written. */
export interface InningsSummaryFrame extends InningsSummaryView {
  type: 'innings-summary';
}
