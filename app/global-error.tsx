"use client";

import * as React from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  React.useEffect(() => {
    console.error("[GlobalError]", error);
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100dvh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "24px",
          fontFamily: "system-ui, -apple-system, 'Segoe UI', sans-serif",
          backgroundColor: "#fcf8fb",
          color: "#1c1b1d",
        }}
        className="bg-background text-foreground"
      >
        <div style={{ maxWidth: 448, display: "flex", flexDirection: "column", alignItems: "center", gap: 16, textAlign: "center" }}>
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600 }}>Something went wrong</h1>
          <p style={{ margin: 0, fontSize: 14, opacity: 0.75 }}>
            Please check your connection and try loading the page again.
          </p>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", justifyContent: "center" }}>
            <button
              type="button"
              onClick={reset}
              style={{
                minHeight: 44,
                padding: "0 18px",
                borderRadius: 8,
                border: "none",
                backgroundColor: "#1c1b1d",
                color: "#ffffff",
                fontSize: 14,
                fontWeight: 500,
                cursor: "pointer",
              }}
            >
              Try again
            </button>
            <a
              href="/"
              style={{
                minHeight: 44,
                padding: "0 18px",
                borderRadius: 8,
                border: "1px solid #8b9694",
                color: "inherit",
                textDecoration: "none",
                display: "inline-flex",
                alignItems: "center",
                fontSize: 14,
                fontWeight: 500,
              }}
            >
              Back to home
            </a>
          </div>
        </div>
      </body>
    </html>
  );
}
