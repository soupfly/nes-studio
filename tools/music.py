"""Songs: validation and encoding for the engine's music player.

A song in project.json:

  {
    "name": "Garden",
    "speed": 8,                  frames per row (60 frames = 1 second)
    "rows": 32,                  1-256
    "loop": true,                start again at the end, or stop
    "channels": {
      "pulse1":   {"duty": 2, "volume": 10, "notes": [...]},   duty 0-3 = 12.5/25/50/75%
      "pulse2":   {"duty": 1, "volume": 6,  "notes": [...]},   volume 0-15
      "triangle": {"notes": [...]},                            no volume control on the NES
      "noise":    {"volume": 4, "notes": [...]}
    }
  }

Each "notes" list has one entry per row: "" keeps the previous note going,
"OFF" silences the channel, and a note is written like "C-4", "F#3", "A-2".
On the noise channel the note picks one of its 16 hiss pitches.

Encoded, each channel is a stream of (note, frames) pairs, where note 0 is
silence, 1-96 is C0-B7, $FE means keep going, and $FF ends the stream.

A sound effect:

  {
    "name": "Jump",
    "channel": "pulse",          "pulse" (borrows pulse 2) or "noise"
    "duty": 2,                   pulse tone, 0-3
    "speed": 2,                  frames per step, 1-8
    "steps": [{"pitch": 48, "volume": 12}, ...]    1-32 steps
  }

Pulse pitches are note numbers (C0 = 0, so 48 is C-4); noise pitches are
0-15, 15 the deepest. Encoded: a channel byte (0 pulse, 1 noise), then per
step its frames, the volume/duty register value and the pitch (2 bytes of
timer for pulse, 1 for noise), and a 0 to end.
"""

import re

CHANNELS = ("pulse1", "pulse2", "triangle", "noise")
NOTE_NAMES = ["C-", "C#", "D-", "D#", "E-", "F-", "F#", "G-", "G#", "A-", "A#", "B-"]
NOTE_RE = re.compile(r"^([A-G][-#])([0-7])$")
CPU_HZ = 1789773            # NTSC
MAX_ROWS = 256
MAX_SONGS = 32
MAX_SOUNDS = 32
MAX_STEPS = 32
SOUND_CHANNELS = ("pulse", "noise")
HOLD, END = 0xFE, 0xFF


class MusicError(ValueError):
    pass


def note_index(name):
    """'C-4' -> 48 (C0 = 0), or None if it isn't a note name."""
    m = NOTE_RE.match(name)
    if not m or m.group(1) not in NOTE_NAMES:
        return None
    return int(m.group(2)) * 12 + NOTE_NAMES.index(m.group(1))


def note_name(index):
    return NOTE_NAMES[index % 12] + str(index // 12)


def pulse_period(index):
    """Timer value that makes a pulse channel play note `index`."""
    freq = 440.0 * 2 ** ((index - 57) / 12)       # A4 = index 57
    return round(CPU_HZ / (16 * freq) - 1)


def playable(channel, index):
    """Can this channel play this note? (The timer is 11 bits; very high
    notes sound wrong below a timer of 8.)"""
    if channel == "noise":
        return True
    if channel == "triangle":    # same timer sounds an octave below a pulse
        index += 12
        if index > 95:
            return False
    return 8 <= pulse_period(index) <= 2047


def note_range(channel):
    ok = [i for i in range(96) if playable(channel, i)]
    return note_name(ok[0]), note_name(ok[-1])


def _num(value, lo, hi, where):
    if not isinstance(value, int) or isinstance(value, bool) or not lo <= value <= hi:
        raise MusicError(f"{where}: expected a whole number {lo}-{hi}, got {value!r}")


def validate_song(song, where):
    if not isinstance(song, dict) or not isinstance(song.get("name"), str):
        raise MusicError(f"{where}: a song needs a name")
    _num(song.get("speed"), 1, 30, where + ".speed")
    _num(song.get("rows"), 1, MAX_ROWS, where + ".rows")
    if not isinstance(song.get("loop"), bool):
        raise MusicError(f"{where}.loop: expected true or false")
    chans = song.get("channels")
    if not isinstance(chans, dict) or set(chans) != set(CHANNELS):
        raise MusicError(f"{where}.channels: need {', '.join(CHANNELS)}")
    for ch in CHANNELS:
        c, cw = chans[ch], f"{where}.channels.{ch}"
        if ch.startswith("pulse"):
            _num(c.get("duty"), 0, 3, cw + ".duty")
        if ch != "triangle":
            _num(c.get("volume"), 0, 15, cw + ".volume")
        notes = c.get("notes")
        if not isinstance(notes, list) or len(notes) != song["rows"]:
            raise MusicError(f"{cw}.notes: need one entry per row ({song['rows']})")
        for r, n in enumerate(notes):
            if n in ("", "OFF"):
                continue
            idx = note_index(n) if isinstance(n, str) else None
            if idx is None:
                raise MusicError(f"{cw}.notes[{r}]: {n!r} is not a note (like C-4 or F#3)")
            if not playable(ch, idx):
                lo, hi = note_range(ch)
                raise MusicError(f"{cw}.notes[{r}]: the {ch} channel plays {lo} to {hi}, not {n}")


def channel_ctrl(song, ch):
    """The volume/duty register value for a channel."""
    c = song["channels"][ch]
    if ch.startswith("pulse"):
        return c["duty"] << 6 | 0x30 | c["volume"]
    if ch == "noise":
        return 0x30 | c["volume"]
    return 0


def encode_channel(song, ch):
    """One channel -> bytes: (note, frames) pairs ending in END."""
    events = []                                      # [note byte, rows]
    for n in song["channels"][ch]["notes"]:
        if n == "":
            if events:
                events[-1][1] += 1
            else:
                events.append([0, 1])                # silence before the first note
            continue
        if n == "OFF":
            note = 0
        else:
            idx = note_index(n)
            note = (idx + 12 if ch == "triangle" else idx) + 1
        events.append([note, 1])
    out = bytearray()
    for note, rows in events:
        frames = rows * song["speed"]
        first = True
        while frames > 0:
            chunk = min(frames, 255)
            out += bytes([note if first else HOLD, chunk])
            frames -= chunk
            first = False
    out.append(END)
    return bytes(out)


def period_tables():
    """ca65 source: pulse timer low and high bytes for notes 1-96 (C0-B7)."""
    periods = [max(0, min(2047, pulse_period(i))) for i in range(96)]
    lo = ", ".join(f"${p & 0xFF:02X}" for p in periods)
    hi = ", ".join(f"${p >> 8:02X}" for p in periods)
    return [f"period_lo: .byte {lo}", f"period_hi: .byte {hi}"]


def songs_asm(songs):
    """ca65 source for every song (lives in the fixed bank)."""
    out = [f"SONG_COUNT = {len(songs)}"]
    if songs:
        names = ", ".join(f"song{i}" for i in range(len(songs)))
        out += [f"song_lo: .lobytes {names}", f"song_hi: .hibytes {names}"]
    else:
        out += ["song_lo:", "song_hi:"]
    for i, song in enumerate(songs):
        out.append(f"; song {i}: {song['name']}")
        out.append(f"song{i}:")
        out.append(f"    .byte {1 if song['loop'] else 0}")
        for ch in CHANNELS:
            out.append(f"    .byte ${channel_ctrl(song, ch):02X}")
            out.append(f"    .word song{i}_{ch}")
        for ch in CHANNELS:
            data = encode_channel(song, ch)
            out.append(f"song{i}_{ch}:")
            for k in range(0, len(data), 16):
                out.append("    .byte " + ", ".join(f"${b:02X}" for b in data[k:k + 16]))
    return out + period_tables()


def validate_sound(sound, where):
    if not isinstance(sound, dict) or not isinstance(sound.get("name"), str):
        raise MusicError(f"{where}: a sound needs a name")
    if sound.get("channel") not in SOUND_CHANNELS:
        raise MusicError(f"{where}.channel: expected pulse or noise")
    _num(sound.get("duty"), 0, 3, where + ".duty")
    _num(sound.get("speed"), 1, 8, where + ".speed")
    steps = sound.get("steps")
    if not isinstance(steps, list) or not 1 <= len(steps) <= MAX_STEPS:
        raise MusicError(f"{where}.steps: 1-{MAX_STEPS} steps")
    for i, st in enumerate(steps):
        sw = f"{where}.steps[{i}]"
        if not isinstance(st, dict):
            raise MusicError(f"{sw}: expected a step")
        _num(st.get("volume"), 0, 15, sw + ".volume")
        if sound["channel"] == "noise":
            _num(st.get("pitch"), 0, 15, sw + ".pitch")
        else:
            _num(st.get("pitch"), 0, 95, sw + ".pitch")
            if not playable("pulse1", st["pitch"]):
                lo, hi = note_range("pulse1")
                raise MusicError(f"{sw}.pitch: pulse sounds play {lo} to {hi}")


def encode_sound(sound):
    """A sound -> bytes for the engine's sound player."""
    noise = sound["channel"] == "noise"
    out = bytearray([1 if noise else 0])
    for st in sound["steps"]:
        if noise:
            out += bytes([sound["speed"], 0x30 | st["volume"], st["pitch"] & 15])
        else:
            p = max(8, min(2047, pulse_period(st["pitch"])))
            out += bytes([sound["speed"], sound["duty"] << 6 | 0x30 | st["volume"], p & 0xFF, p >> 8])
    out.append(0)
    return bytes(out)


def sounds_asm(sounds):
    """ca65 source for the sound effects (fixed bank)."""
    out = [f"SOUND_COUNT = {len(sounds)}"]
    if sounds:
        names = ", ".join(f"sound{i}" for i in range(len(sounds)))
        out += [f"sound_lo: .lobytes {names}", f"sound_hi: .hibytes {names}"]
    else:
        out += ["sound_lo:", "sound_hi:"]
    for i, snd in enumerate(sounds):
        data = encode_sound(snd)
        out.append(f"; sound {i}: {snd['name']}")
        out.append(f"sound{i}:")
        for k in range(0, len(data), 16):
            out.append("    .byte " + ", ".join(f"${b:02X}" for b in data[k:k + 16]))
    return out


def demo_sounds():
    """A rising jingle, a cluck and a falling bloop for the demo."""
    apple = {"name": "Apple", "channel": "pulse", "duty": 2, "speed": 3,
             "steps": [{"pitch": note_index(n), "volume": v}
                       for n, v in (("C-5", 12), ("E-5", 12), ("G-5", 12), ("C-6", 11),
                                    ("C-6", 8), ("C-6", 5), ("C-6", 2))]}
    cluck = {"name": "Cluck", "channel": "noise", "duty": 0, "speed": 2,
             "steps": [{"pitch": p, "volume": v}
                       for p, v in ((4, 10), (6, 8), (0, 0), (3, 9), (5, 6), (7, 3))]}
    bloop = {"name": "Bloop", "channel": "pulse", "duty": 1, "speed": 2,
             "steps": [{"pitch": note_index(n), "volume": v}
                       for n, v in (("G-5", 10), ("D-5", 10), ("A-4", 9), ("E-4", 7),
                                    ("B-3", 4), ("G-3", 2))]}
    return [apple, cluck, bloop]


def blank_song(name, rows=32, speed=8):
    return {
        "name": name, "speed": speed, "rows": rows, "loop": True,
        "channels": {
            "pulse1": {"duty": 2, "volume": 10, "notes": [""] * rows},
            "pulse2": {"duty": 1, "volume": 6, "notes": [""] * rows},
            "triangle": {"notes": [""] * rows},
            "noise": {"volume": 4, "notes": [""] * rows},
        },
    }


def _place(song, ch, notes):
    """notes: {row: note} -> the channel's per-row list."""
    for row, n in notes.items():
        song["channels"][ch]["notes"][row] = n


def demo_songs():
    """Two short original loops for the demo project."""
    garden = blank_song("Garden", rows=32, speed=8)
    _place(garden, "pulse1", {0: "E-4", 2: "G-4", 4: "C-5", 8: "B-4", 10: "G-4", 12: "A-4",
                              16: "G-4", 18: "E-4", 20: "F-4", 22: "D-4", 24: "C-4", 28: "OFF"})
    _place(garden, "pulse2", {0: "C-4", 4: "E-4", 8: "D-4", 12: "F-4", 16: "E-4", 20: "D-4",
                              24: "E-3", 28: "OFF"})
    _place(garden, "triangle", {0: "C-3", 4: "E-3", 8: "G-3", 12: "F-3", 16: "C-3", 20: "G-3",
                                24: "C-3", 28: "G-3"})
    _place(garden, "noise", {r: ("C-5" if r % 4 == 0 else "OFF") for r in range(0, 32, 2)})

    house = blank_song("House", rows=32, speed=10)
    arp = ["C-4", "E-4", "G-4", "E-4", "A-3", "C-4", "E-4", "C-4",
           "F-3", "A-3", "C-4", "A-3", "G-3", "B-3", "D-4", "B-3"]
    _place(house, "pulse1", {i * 2: n for i, n in enumerate(arp)})
    house["channels"]["pulse1"].update(duty=1, volume=7)
    _place(house, "triangle", {0: "C-3", 8: "A-2", 16: "F-3", 24: "G-3"})
    house["channels"]["noise"]["volume"] = 0
    return [garden, house]
