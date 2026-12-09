import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { DialogHost } from "./components/Dialog";
import "./styles.css";
import { HostApp } from "./host/HostApp";
import { PlayApp } from "./play/PlayApp";
import { ScreenApp } from "./screen/ScreenApp";
import { Landing } from "./components/Landing";

function usePath(): [string, (to: string) => void] {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const on = () => setPath(location.pathname);
    window.addEventListener("popstate", on);
    return () => window.removeEventListener("popstate", on);
  }, []);
  return [
    path,
    (to: string) => {
      history.pushState(null, "", to);
      setPath(to);
      window.scrollTo(0, 0);
    },
  ];
}

function App() {
  const [path, navigate] = usePath();
  const play = /^\/p\/([A-Za-z]{4})\/?$/.exec(path);
  // Short invite link: /ABCD works the same as /p/ABCD.
  const short = /^\/([A-Za-z]{4})\/?$/.exec(path);
  const tv = /^\/tv\/([A-Za-z]{4})\/?$/.exec(path);
  if (play) return <PlayApp code={play[1]!.toUpperCase()} />;
  if (short && short[1]!.toLowerCase() !== "host") return <PlayApp code={short[1]!.toUpperCase()} />;
  if (tv) return <ScreenApp code={tv[1]!.toUpperCase()} />;
  if (path.startsWith("/host")) return <HostApp path={path} navigate={navigate} />;
  return <Landing navigate={navigate} />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
    <DialogHost />
  </StrictMode>,
);
