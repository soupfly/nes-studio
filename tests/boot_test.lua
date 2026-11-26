-- FCEUX boot test for the demo project:
--   fceux --loadlua tests/boot_test.lua projects/demo/build/game.nes
-- Writes boot_test.txt (PASS/FAIL lines) and boot_test.png, then exits.
-- Zero page: $00 nmi_count, $02 player_x, $03 player_y, $04 facing.
-- OAM is at $0200; the player is slots 0-3.
local out = os.getenv("BOOT_TEST_OUT") or "boot_test"
local results, all_ok = {}, true

local function check(name, ok, detail)
  results[#results + 1] = string.format("%s %s (%s)", ok and "PASS" or "FAIL", name, detail)
  if not ok then all_ok = false end
end

local function hold(buttons, frames)
  for _ = 1, frames do
    joypad.set(1, buttons)
    emu.frameadvance()
  end
end

local function rd(a) return memory.readbyte(a) end

hold({}, 30)
local n0 = rd(0x00)
hold({}, 10)
check("frames run", rd(0x00) ~= n0, string.format("nmi %d -> %d", n0, rd(0x00)))

local x0 = rd(0x02)
hold({ right = true }, 160)          -- right wall starts at x = 240
check("walks right and stops at the wall", rd(0x02) == 227,
      string.format("x %d -> %d, want 227", x0, rd(0x02)))
check("faces right", rd(0x04) == 2, "facing " .. rd(0x04))

hold({}, 2)
check("standing frame shows side tile", rd(0x0201) == 8, "tile " .. rd(0x0201))

hold({ down = true }, 120)           -- bottom wall starts at y = 208
check("walks down and stops at the wall", rd(0x03) == 192, "y " .. rd(0x03))

hold({ up = true }, 20)              -- feet now level with the pond
hold({ left = true }, 4)
check("left mirrors the sprite", rd(0x04) == 3 and math.floor(rd(0x0202) / 64) % 2 == 1,
      string.format("facing %d attr %02X", rd(0x04), rd(0x0202)))

hold({ left = true }, 120)           -- pond spans x 160-223, y 144-191
check("pond blocks the way", rd(0x02) == 221, "x " .. rd(0x02) .. ", want 221")

gui.savescreenshotas(out .. ".png")
emu.frameadvance()

local f = io.open(out .. ".txt", "w")
f:write((all_ok and "PASS" or "FAIL") .. "\n" .. table.concat(results, "\n") .. "\n")
f:close()
emu.exit()
