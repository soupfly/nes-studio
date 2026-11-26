-- FCEUX walkthrough of the demo project:
--   fceux --loadlua tests/boot_test.lua projects/demo/build/game.nes
-- Writes boot_test.txt (PASS/FAIL lines), boot_test.png (the end) and
-- boot_test_text.png (the elder's text box), then exits.
-- Zero page: $00 nmi_count, $02 player_x, $03 player_y, $04 facing,
-- $05 scene, $06 text box open, $07 current trigger, $08 song, $09 music on.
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

local function press_a()
  hold({ A = true }, 2)
  hold({}, 20)
end

local function rd(a) return memory.readbyte(a) end
local function pos() return string.format("scene %d x %d y %d", rd(0x05), rd(0x02), rd(0x03)) end
local row22 = 0x2000 + 22 * 32
local function box_text()          -- first characters of the text box's first line
  return string.format("%02X %02X", ppu.readbyte(row22 + 2), ppu.readbyte(row22 + 3))
end

emu.speedmode("maximum")
-- the garden song's first notes: E-4, C-4, C-3. Wait for the game's own
-- frame counter, since UxROM boots a few frames later (it copies the tiles).
for _ = 1, 60 do
  if rd(0x00) >= 3 then break end
  emu.frameadvance()
end
local apu = sound.get().rp2a03
local function near(hz, want) return math.abs(hz - want) < 2 end
check("music plays the right notes",
      near(apu.square1.frequency, 329.6) and near(apu.square2.frequency, 261.6)
        and near(apu.triangle.frequency, 130.8),
      string.format("pulse1 %.1f pulse2 %.1f triangle %.1f Hz, want 329.6 261.6 130.8",
                    apu.square1.frequency, apu.square2.frequency, apu.triangle.frequency))
hold({}, 20)
local n0 = rd(0x00)
hold({}, 10)
check("frames run", rd(0x00) ~= n0, string.format("nmi %d -> %d", n0, rd(0x00)))
check("starts in the garden", rd(0x05) == 0 and rd(0x02) == 120 and rd(0x03) == 112, pos())
check("garden plays its song", rd(0x08) == 0 and rd(0x09) ~= 0,
      string.format("song %d on %d", rd(0x08), rd(0x09)))

-- north through the gap in the wall, into the house, up to the elder
hold({ up = true }, 200)
check("gap leads into the house", rd(0x05) == 1, pos())
check("house switches song", rd(0x08) == 1 and rd(0x09) ~= 0,
      string.format("song %d on %d", rd(0x08), rd(0x09)))
check("elder blocks the way", rd(0x02) == 120 and rd(0x03) == 104, pos() .. ", want x 120 y 104")

-- talk: the box opens and shows the first page
hold({ A = true }, 2)
hold({}, 25)
check("A opens a text box", rd(0x06) ~= 0, "in_text " .. rd(0x06))
check("text box shows the text", ppu.readbyte(row22 + 2) == 0xC1 and ppu.readbyte(row22 + 3) == 0xC8,
      string.format("row 22 starts %02X %02X, want C1 C8 (AH)", ppu.readbyte(row22 + 2), ppu.readbyte(row22 + 3)))
check("player can't move while reading", (function()
  local y = rd(0x03); hold({ down = true }, 10); return rd(0x03) == y end)(), pos())
gui.savescreenshotas(out .. "_text.png")
emu.frameadvance()

press_a()                                  -- page 2
press_a()                                  -- page 3
check("text box still open before the last page", rd(0x06) ~= 0, "in_text " .. rd(0x06))
press_a()                                  -- close
check("last A closes the box", rd(0x06) == 0, "in_text " .. rd(0x06))
check("scene is put back", ppu.readbyte(row22 + 2) == 6, string.format("row 22 col 2 tile %d, want 6", ppu.readbyte(row22 + 2)))

-- talking again takes the other branch of the elder's "if met elder" block:
-- a choice. Variables are at $0328 ("apples" is the first).
local function cell(row, col) return ppu.readbyte(0x2000 + row * 32 + col) end
hold({ A = true }, 2)
hold({}, 25)
check("flag changes what the elder says", rd(0x06) ~= 0 and box_text() == "C2 C1",
      "text starts " .. box_text() .. ", want C2 C1 (BA)")
check("choice shows the cursor on the first answer", cell(24, 3) == 0xF0 and cell(25, 3) == 0xC0,
      string.format("row 24 %02X row 25 %02X", cell(24, 3), cell(25, 3)))
hold({ A = true }, 2)                -- "Yes please": the elder walks off for one
hold({}, 22)
check("elder walks off to fetch it", rd(0x350) < 96, "elder y " .. rd(0x350))
hold({}, 80)
check("choosing Yes adds an apple", rd(0x328) == 1, "apples " .. rd(0x328))
check("text shows the variable", box_text() == "C8 C5" and cell(22, 24) == 0xDC,
      string.format("text starts %s, column 24 %02X, want C8 C5 and DC (1)", box_text(), cell(22, 24)))
press_a()
check("one-page text closes on A", rd(0x06) == 0, "in_text " .. rd(0x06))

hold({ A = true }, 2)                -- ask again and pick "No thanks"
hold({}, 25)
hold({ down = true }, 2)
hold({}, 6)
check("down moves the cursor", cell(24, 3) == 0xC0 and cell(25, 3) == 0xF0,
      string.format("row 24 %02X row 25 %02X", cell(24, 3), cell(25, 3)))
hold({ A = true }, 2)
hold({}, 40)
check("No takes the other answer", rd(0x328) == 1 and box_text() == "D3 D5",
      string.format("apples %d, text starts %s, want 1 and D3 D5 (SU)", rd(0x328), box_text()))
press_a()

-- back out through the door in the south wall
hold({ down = true }, 100)
check("door leads back to the garden", rd(0x05) == 0 and rd(0x03) >= 40 and rd(0x03) < 60, pos())
check("music keeps playing after text and scene changes", rd(0x08) == 0 and rd(0x09) ~= 0,
      string.format("song %d on %d", rd(0x08), rd(0x09)))
-- the chicken (garden actor 2) wanders near (40, 160); x at $0349, y at $0351
local chicken_moved, chicken_home = false, true
local function chicken()
  local x, y = rd(0x349), rd(0x351)
  if x ~= 40 or y ~= 160 then chicken_moved = true end
  if math.abs(x - 40) > 32 or math.abs(y - 160) > 32 then chicken_home = false end
end
hold({}, 2)

-- collision in the garden
hold({ right = true }, 160)          -- right wall starts at x = 240
chicken()
check("walks right and stops at the wall", rd(0x02) == 227, pos() .. ", want x 227")
check("faces right", rd(0x04) == 2, "facing " .. rd(0x04))
hold({}, 2)
check("standing frame shows side tile", rd(0x0201) == 8, "tile " .. rd(0x0201))

hold({ down = true }, 200)           -- bottom wall starts at y = 208
chicken()
check("walks down and stops at the wall", rd(0x03) == 192, pos())

hold({ up = true }, 20)              -- feet now level with the pond
hold({ left = true }, 3)
check("left mirrors the sprite", rd(0x04) == 3 and math.floor(rd(0x0202) / 64) % 2 == 1,
      string.format("facing %d attr %02X", rd(0x04), rd(0x0202)))
hold({ left = true }, 30)            -- steps into the pond trigger at x 223
check("pond trigger shows its text", rd(0x06) ~= 0 and rd(0x02) == 223 and box_text() == "D4 C8",
      pos() .. ", text starts " .. box_text() .. ", want x 223 and D4 C8 (TH)")
press_a()
hold({ left = true }, 120)           -- pond spans x 160-223, y 144-191
check("pond blocks the way", rd(0x02) == 221, pos() .. ", want x 221")
hold({ right = true }, 20)
hold({ left = true }, 30)
chicken()
check("chicken wanders but stays near home", chicken_moved and chicken_home,
      string.format("moved %s, stayed near %s, now %d,%d", tostring(chicken_moved),
                    tostring(chicken_home), rd(0x349), rd(0x351)))
check("pond trigger only speaks once", rd(0x06) == 0 and rd(0x07) ~= 0 and rd(0x02) == 221,
      pos() .. string.format(", in_text %d trigger %d", rd(0x06), rd(0x07)))

emu.speedmode("normal")
gui.savescreenshotas(out .. ".png")
emu.frameadvance()

local f = io.open(out .. ".txt", "w")
f:write((all_ok and "PASS" or "FAIL") .. "\n" .. table.concat(results, "\n") .. "\n")
f:close()
emu.exit()
