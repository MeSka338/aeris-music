import { useEffect } from "react";
import { MusicPage } from "@/pages/music";
import "../../styles/reset.scss";
import { SyncProvider } from "@/entities/sync-session";

export function App() {
  useEffect(() => {
    // WKWebView can expose native pinch gestures even with viewport limits.
    const preventZoom = (event: Event) => event.preventDefault();
    const preventPinch = (event: TouchEvent) => {
      if (event.touches.length > 1) event.preventDefault();
    };
    document.addEventListener("gesturestart", preventZoom, { passive: false });
    document.addEventListener("gesturechange", preventZoom, { passive: false });
    document.addEventListener("touchmove", preventPinch, { passive: false });
    return () => {
      document.removeEventListener("gesturestart", preventZoom);
      document.removeEventListener("gesturechange", preventZoom);
      document.removeEventListener("touchmove", preventPinch);
    };
  }, []);
  return (
    <SyncProvider>
      <MusicPage />
    </SyncProvider>
  );
}
