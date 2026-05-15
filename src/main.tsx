import React from "react";
import ReactDOM from "react-dom/client";
import { AiGrid } from "./lib";
import "./styles/global.css";
import "ag-grid-community/styles/ag-grid.css";
import "ag-grid-community/styles/ag-theme-alpine.css";

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";

function App(): JSX.Element {
  const [apiKey, setApiKey] = React.useState("");

  return (
    <div
      style={{
        height: "100vh",
        display: "flex",
        flexDirection: "column",
        padding: "1rem",
        boxSizing: "border-box",
        gap: "0.75rem",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
        <label htmlFor="demo-key" style={{ fontSize: "0.8rem", color: "#6b7280", whiteSpace: "nowrap" }}>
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
      <div style={{ flex: 1, minHeight: 0 }}>
        <AiGrid
          chatUrl={OPENROUTER_URL}
          apiKey={apiKey}
          placeholder="e.g. show me a financial dataset with 10 rows"
        />
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
