import { createRoot } from "react-dom/client";
import "@fontsource/bebas-neue/latin-400.css";
import "@fontsource/bebas-neue/latin-ext-400.css";
import "@fontsource/rajdhani/latin-500.css";
import "@fontsource/rajdhani/latin-600.css";
import "@fontsource/rajdhani/latin-700.css";
import "@fontsource/rajdhani/latin-ext-500.css";
import "@fontsource/rajdhani/latin-ext-600.css";
import "@fontsource/rajdhani/latin-ext-700.css";
import "./index.css";
import App from "./App";

// StrictMode YOK: geliştirme kipinde etki iki kez koşar, aynı canvas'a iki
// WebGLRenderer kurulur ve ilkinin dispose'ı bağlamı öldürür (siyah ekran).
createRoot(document.getElementById("root")!).render(<App />);
