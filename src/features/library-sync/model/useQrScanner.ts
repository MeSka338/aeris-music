import { useState } from "react";
import {
  scan,
  Format,
  checkPermissions,
  requestPermissions,
} from "@tauri-apps/plugin-barcode-scanner";
import { useSyncSession, syncApi } from "@/entities/sync-session";

export function useQrScanner(setNotice: (notice: string | null) => void) {
  const { run, clearError } = useSyncSession();
  const [scanning, setScanning] = useState(false);
  const scanQr = async () => {
    clearError();
    setNotice(null);
    setScanning(true);
    try {
      let permission = await checkPermissions();
      if (permission === "prompt") permission = await requestPermissions();
      if (permission !== "granted") {
        setNotice(
          "Разрешите камеру в настройках iPhone → aero → Камера. Также можно вставить код подключения с компьютера.",
        );
        return;
      }
      const result = await scan({
        formats: [Format.QRCode],
        cameraDirection: "back",
        windowed: false,
      });
      await run(() => syncApi.connect(result.content));
    } catch (e) {
      setNotice(`Сканирование завершено: ${String(e)}`);
    } finally {
      setScanning(false);
    }
  };
  return { scanning, scanQr };
}
