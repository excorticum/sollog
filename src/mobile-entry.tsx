import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Logbook } from "@/components/logbook/Logbook";
import "@/styles.css";

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <Logbook />
    </StrictMode>,
  );
}
