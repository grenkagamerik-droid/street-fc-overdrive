# Audio — `soundEngine.js`

Fully procedural Web Audio sound engine for **STREET FC: OVERDRIVE**. Zero imports, zero external
files, zero network. All sounds are synthesized from oscillators, gain envelopes and a cached
white-noise buffer. Loads cleanly in node (constructing the engine is a no-op until `resume()` on a
real browser), so the module is safe to import in headless tests.

## Usage

```js
import { createSoundEngine } from './audio/soundEngine.js';

const sfx = createSoundEngine();
sfx.resume();                                   // call from first user gesture (click/touch)
sfx.play('kick', { speed: 0.8, pan: 0.2 });
sfx.startCrowd();
sfx.update(1 / 60, { energy: 0.6, overdrive: 0.2 }); // per animation frame
```

## API

| Method | Description |
| --- | --- |
| `createSoundEngine()` | Factory. Returns the engine; safe to call in node (never throws). |
| `engine.resume()` | Lazily creates `AudioContext` (`window.AudioContext \|\| webkitAudioContext`) and resumes it. Idempotent; no-op without `AudioContext`. |
| `engine.play(name, opts = {})` | Fires a one-shot sound. Unknown names are ignored. |
| `engine.startCrowd()` | Starts the looping crowd bed (low-passed noise + slow amplitude LFO, 0.14 Hz). |
| `engine.stopCrowd()` | Fades the crowd bed out over ~0.5 s and releases its nodes. |
| `engine.setCrowd(intensity)` | Sets crowd loudness target, `0..1`. |
| `engine.setEnabled(bool)` | Master mute/unmute (smooth, default `true`). Muted engine drops `play()` calls. |
| `engine.setMasterVolume(v)` | Master gain `0..1` (default `0.8`), smoothed. |
| `engine.setMusicEnabled(bool)` | Stores the music flag (default `true`). No music synth lives in this module. |
| `engine.setAmbienceEnabled(bool)` | Mutes/unmutes the crowd bed only (default `true`). |
| `engine.update(dt, state)` | Per-frame: `state = { energy: 0..1, overdrive: 0..1 }` slows the crowd level toward `energy*0.7 + overdrive*0.3`. Cheap, never throws. |
| `engine.dispose()` | Stops crowd, closes the `AudioContext`, releases references. Terminal. |

### `play(name, opts)`

`opts` fields (all optional):

- `speed` — `0..1`, normalized impact / ball speed. Raises kick pitch, adds punch to shot/wall.
- `volume` — linear gain multiplier (default `1`). `<= 0` skips the sound.
- `pan` — `-1..1`, stereo placement via `StereoPannerNode` when available.
- `charge` — `0..1`, used by `ult` to raise the sweep peak.
- `rarity` — `0..4` (integer), used by `reveal` to pick the chime root note.

### Sound names

| Name | Synthesis |
| --- | --- |
| `kick` | Sine thump (pitch rises with `speed`), triangle harmonic, band-passed noise click. |
| `touch` | Soft low sine pluck + short low-passed noise. |
| `pass` | Triangle/sine tap with small noise tick. |
| `shot` | Deep sine punch + square sub + bright band-passed noise, harder with `speed`. |
| `wall` | Low thump + two inharmonic metallic squares + narrow noise ring. |
| `post` | Bright metallic bell: three inharmonic sines (880/1320/2640 Hz) with long decay. |
| `net` | Layered low-passed / band-passed noise ruffle. |
| `whistle` | Detuned square + sine tones with 24 Hz vibrato + breath noise. |
| `goal` | Rising band-passed crowd roar + high noise + two-voice saw/square horn stab. |
| `tackle` | Low body thud + low-passed noise + down-sweeping scrape. |
| `foul` | Short whistle blip with vibrato + low thump. |
| `catch` | Band-passed glove slap + short sine thump + high noise tick. |
| `ult` | Saw/triangle rising sweep, high-pass noise swell, sine sub drop. |
| `uiClick` | Short rising sine blip. |
| `uiBack` | Short falling sine blip. |
| `boxOpen` | Band-passed whoosh sweep + staggered high sine shimmer. |
| `reveal` | Chime chord (`rarity` 0..4 → C5, D5, E5, G5, C6) with optional sparkle at rarity ≥ 3. |
| `coin` | Classic two-note square/sine blip. |
| `levelUp` | Four-note triangle arpeggio + low sine bed. |

## Internals / constraints

- Every sound uses at most 4 voices; a global voice cap (`MAX_VOICES = 64`) drops new voices when saturated.
- Random pitch (±3–7%) and filter jitter on every one-shot so repeats never sound identical.
- Noise buffer (2 s mono white noise) is generated once on first use and cached.
- All nodes self-stop via `stop(tEnd)` and disconnect in `onended`; filter/gain chains become GC-eligible.
- Master bus ends in a `DynamicsCompressorNode` when available, to keep layered sounds from clipping.
- No imports, no TODO/stubs; keep this module the only audio module in the project (SPEC.md).
