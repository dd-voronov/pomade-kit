// A small card with the risk chart, built once per React version (vite.config.ts), as an app's card view
// places it: `data-response-card` around the card, `data-card-body` on the part that scrolls.
// `?ratings=high` draws every dimension high. The page says its React version and how often an effect of
// its own mounted (twice under StrictMode), and counts the Escapes that reach the card.

import { StrictMode, useEffect, useState, version } from "react";
import { createRoot } from "react-dom/client";

import type { RiskAssessment, RiskDimension, RiskLevel } from "pomade-kit/cards";
import { RiskChart } from "pomade-kit/cards/react";
import "pomade-kit/tokens.css";

const MIXED: Record<RiskDimension, { level: RiskLevel; why: string }> = {
  blast: { level: "medium", why: "The jar list and the page that prints labels" },
  behavior: { level: "high", why: "Jars open sorted by date, not by name, for everyone" },
  undo: { level: "low", why: "One revert brings the old order back" },
  evidence: { level: "medium", why: "Tests pass; a list with no jars was not tried by hand" },
  sensitivity: { level: "low", why: "Reads the saved list and writes nothing" },
  novelty: { level: "medium", why: "A small sorting rule beside the one that was there" },
  deps: { level: "low", why: "Nothing added" },
};

const high = new URLSearchParams(location.search).get("ratings") === "high";
const risk: RiskAssessment = {
  declared: high
    ? (Object.fromEntries(Object.entries(MIXED).map(([name, { why }]) => [name, { level: "high", why }])) as typeof MIXED)
    : MIXED,
};

let mounts = 0;

function Card() {
  const [mounted, setMounted] = useState(0);
  const [escapes, setEscapes] = useState(0);
  useEffect(() => {
    mounts += 1;
    setMounted(mounts);
  }, []);
  return (
    <article
      data-response-card=""
      data-react={version}
      data-mounts={mounted}
      data-escapes={escapes}
      onKeyDown={(event) => {
        if (event.key === "Escape") setEscapes((count) => count + 1);
      }}
    >
      <h1>Merge the new jar order?</h1>
      <div data-card-body="">
        {Array.from({ length: 12 }, (_, line) => (
          <p key={line}>Shelf {line + 1}: the jars stand by the date they were filled, the oldest in front.</p>
        ))}
      </div>
      <div data-chart-place="">
        <RiskChart risk={risk} />
      </div>
    </article>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Card />
  </StrictMode>,
);
