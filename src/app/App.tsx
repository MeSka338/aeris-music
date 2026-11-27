import { useEffect, useState } from "react";
import { formatTime } from "@/shared/utils/formatTime";
import { MusicLibrary } from "@/widgets/music-library/ui/MusicLibrary/MusicLibrary";
import type { AudioState } from "@/shared/lib/audio/AudioEngine";
import { audioEngine } from "@/shared/lib/audio/audioEngineInstance";

const initialState: AudioState = {
  isPlaying: false,
  currentTime: 0,
  duration: 0,
  isMuted: false,
  volume: 1,
  trackName: null,
  repeatMode: "off",
  isShuffle: false,
};

export function App() {
  const [audioState, setAudioState] = useState(initialState);

  useEffect(() => {
    return audioEngine.subscribe(setAudioState);
  }, []);

  // const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
  //   const files = Array.from(event.target.files || []);

  //   if (files.length === 0) return;

  //   audioEngine.loadPlaylist(files);
  // };

  const handlePlayPause = async () => {
    if (audioState.isPlaying) {
      audioEngine.pause();
    } else {
      try {
        await audioEngine.play();
      } catch (error) {
        console.error("Playback failed:", error);
      }
    }
  };

  const handleRepeat = () => {
    const mode = audioState.repeatMode;

    if (mode === "off") {
      audioEngine.setRepeatMode("all");
    } else if (mode === "all") {
      audioEngine.setRepeatMode("one");
    } else {
      audioEngine.setRepeatMode("off");
    }
  };
  return (
    <main>
      <h1>Aero Music</h1>

      <p>{audioState.trackName || "No track selected"}</p>

      <button
        onClick={async () => {
          await audioEngine.previous();
        }}
      >
        Previous
      </button>

      <button
        onClick={() => handlePlayPause()}
        disabled={!audioState.trackName}
      >
        {audioState.isPlaying ? "Pause" : "Play"}
      </button>

      <button
        onClick={() => audioEngine.stop()}
        disabled={!audioState.trackName}
      >
        Stop
      </button>

      <button
        onClick={async () => {
          await audioEngine.next();
        }}
      >
        Next
      </button>
      <button onClick={handleRepeat}>Repeat: {audioState.repeatMode}</button>

      <button onClick={() => audioEngine.toggleShuffle()}>
        Shuffle: {audioState.isShuffle ? "On" : "Off"}
      </button>

      <div>
        <input
          type="range"
          min={0}
          max={audioState.duration || 0}
          step={0.1}
          value={audioState.currentTime}
          disabled={!audioState.duration}
          onChange={(event) => audioEngine.seek(Number(event.target.value))}
        />

        <p>
          {formatTime(audioState.currentTime)} /{" "}
          {formatTime(audioState.duration)}
        </p>
      </div>
      <div>
        <h2>Volume Control</h2>
        <button
          onClick={() => {
            audioEngine.toggleMute();
          }}
        >
          {audioState.isMuted ? "Unmute" : "Mute"}
        </button>

        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={Math.round(audioState.volume * 100)}
          onChange={(event) => {
            audioEngine.setVolume(Number(event.target.value) / 100);
          }}
        />

        <span>{Math.round(audioState.volume * 100)}%</span>
      </div>
      <div>
        <h2>Playlist</h2>
        <MusicLibrary />
      </div>
    </main>
  );
}
