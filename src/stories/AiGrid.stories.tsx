import { useState } from "react";
import type { Story } from "@ladle/react";
import { AiGrid } from "../lib";
import "../styles/global.css";

import "ag-grid-community/styles/ag-grid.css";
import "ag-grid-community/styles/ag-theme-alpine.css";

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";

// ---------------------------------------------------------------------------
// Demo wrapper — lets the user supply their own API key
// ---------------------------------------------------------------------------

function AiGridDemo({
  placeholder,
}: {
  placeholder?: string;
}): JSX.Element {
  const [apiKey, setApiKey] = useState("");

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        gap: "0.75rem",
        padding: "1rem",
        boxSizing: "border-box",
      }}
    >
      {/* API key input — not part of AiGrid itself */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "0.5rem",
          padding: "0.5rem 0.75rem",
          background: "#f9fafb",
          border: "1px solid #e5e7eb",
          borderRadius: 6,
          flexShrink: 0,
        }}
      >
        <label
          htmlFor="demo-key"
          style={{ fontSize: "0.8rem", color: "#6b7280", whiteSpace: "nowrap" }}
        >
          OpenRouter API key
        </label>
        <input
          id="demo-key"
          type="password"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder="sk-or-v1-…"
          style={{
            flex: 1,
            padding: "0.3rem 0.5rem",
            border: "1px solid #d1d5db",
            borderRadius: 4,
            fontSize: "0.8rem",
            fontFamily: "inherit",
          }}
        />
      </div>

      {/* AiGrid fills the rest of the demo frame */}
      <div style={{ flex: 1, minHeight: 0 }}>
        <AiGrid
          chatUrl={OPENROUTER_URL}
          apiKey={apiKey}
          placeholder={placeholder}
        />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Stories
// ---------------------------------------------------------------------------

export const Default: Story = () => (
  <AiGridDemo placeholder="e.g. show me a financial dataset with 10 rows" />
);
Default.storyName = "Default";

export const SalesData: Story = () => (
  <AiGridDemo placeholder="show me monthly sales data for a retail company" />
);
SalesData.storyName = "Sales data prompt";

export const StockPrices: Story = () => (
  <AiGridDemo placeholder="show me stock prices for 5 tech companies over the last week" />
);
StockPrices.storyName = "Stock prices prompt";
