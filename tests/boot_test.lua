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
-- RAM addresses come from the build's labels file
local labels = {}
local here = debug.getinfo(1, "S").source:match("^@(.*)/[^/]*$") or "."
local lf = assert(io.open(os.getenv("BOOT_TEST_LABELS") or (here .. "/../projects/demo/build/game.labels")),
                  "no labels file: build the demo first, or set BOOT_TEST_LABELS")
for line in lf:lines() do
  local addr, name = line:match("al (%x+) %.(%S+)")
  if addr then labels[name] = tonumber(addr, 16) end
end
lf:close()
-- the nametable tile at text-box row r, screen column c (the box sits where
-- the camera is: $0C-$0F camera x, y; $10 the box's top screen row)
local function box_cell(r, c)
  local cam_col = math.floor((rd(0x0C) + rd(0x0D) * 256) / 8)
  local cam_row = math.floor((rd(0x0E) + rd(0x0F) * 256) / 8)
  local row = (cam_row + rd(0x10) + r) % 30
  local col = cam_col + c
  return ppu.readbyte(0x2000 + (math.floor(col / 32) % 2) * 0x400 + row * 32 + col % 32)
end
local function box_text()          -- first characters of the text box's first line
  return string.format("%02X %02X", box_cell(2, 2), box_cell(2, 3))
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

-- animations: the first placed heart (OAM slot 12, after the player and two
-- actors) beats between tiles 12 and 13; the water tile's picture (tile 3)
-- changes on UxROM builds that animate it
local function water() local t = {} for i = 0, 15 do t[#t + 1] = ppu.readbyte(0x30 + i) end return table.concat(t, ",") end
local tile_anims = labels.tile_anim0 ~= nil
local hearts, waters = {}, {}
for _ = 1, 4 do
  hearts[rd(0x0231)] = true
  waters[water()] = true
  hold({}, 20)
end
local nwater = 0 for _ in pairs(waters) do nwater = nwater + 1 end
check("placed hearts animate", hearts[12] and hearts[13], string.format("tiles seen: 12 %s, 13 %s", tostring(hearts[12]), tostring(hearts[13])))
if tile_anims then
  check("the water ripples", nwater >= 2, nwater .. " different water pictures")
end

-- north through the gap in the wall, into the house, up to the elder
hold({ up = true }, 200)
check("gap leads into the house", rd(0x05) == 1, pos())
check("house switches song", rd(0x08) == 1 and rd(0x09) ~= 0,
      string.format("song %d on %d", rd(0x08), rd(0x09)))
local fires = {}                     -- the fire (actor 2, OAM slots 8-11) crackles
for _ = 1, 4 do fires[rd(0x0221)] = true; hold({}, 6) end
check("the fire animates", fires[38] and fires[40], string.format("frames seen: 38 %s, 40 %s", tostring(fires[38]), tostring(fires[40])))
check("elder blocks the way", rd(0x02) == 120 and rd(0x03) == 104, pos() .. ", want x 120 y 104")

-- talk: the box opens and shows the first page
hold({ A = true }, 2)
hold({}, 25)
check("A opens a text box", rd(0x06) ~= 0, "in_text " .. rd(0x06))
check("text box shows the text", box_text() == "C1 C8", "text starts " .. box_text() .. ", want C1 C8 (AH)")
check("player can't move while reading", (function()
  local y = rd(0x03); hold({ down = true }, 10); return rd(0x03) == y end)(), pos())
gui.savescreenshotas(out .. "_text.png")
emu.frameadvance()

press_a()                                  -- page 2
press_a()                                  -- page 3
check("text box still open before the last page", rd(0x06) ~= 0, "in_text " .. rd(0x06))
press_a()                                  -- close
check("last A closes the box", rd(0x06) == 0, "in_text " .. rd(0x06))
check("scene is put back", box_cell(2, 2) == 6, string.format("tile %d where the text was, want 6", box_cell(2, 2)))

-- talking again takes the other branch of the elder's "if met elder" block:
-- a choice. Variables are at $0328 ("apples" is the first).

hold({ A = true }, 2)
hold({}, 25)
check("flag changes what the elder says", rd(0x06) ~= 0 and box_text() == "C2 C1",
      "text starts " .. box_text() .. ", want C2 C1 (BA)")
check("choice shows the cursor on the first answer", box_cell(4, 3) == 0xF0 and box_cell(5, 3) == 0xC0,
      string.format("row 24 %02X row 25 %02X", box_cell(4, 3), box_cell(5, 3)))
hold({ A = true }, 2)                -- "Yes please": the elder walks off for one
hold({}, 22)
check("elder walks off to fetch it", rd(labels.act_y) < 96, "elder y " .. rd(labels.act_y))
local sfx_seen, sfx_top = false, 0     -- the "Apple" sound on pulse 2
for _ = 1, 80 do
  joypad.set(1, {})
  emu.frameadvance()
  if rd(labels.sfx_chan) == 1 then
    sfx_seen = true
    local s2 = sound.get().rp2a03.square2
    if s2.volume > 0 and s2.frequency > sfx_top then sfx_top = s2.frequency end
  end
end
check("the apple sound plays on pulse 2", sfx_seen and math.abs(sfx_top - 1046.5) < 5,
      string.format("seen %s, highest %.1f Hz, want C6 1046.5", tostring(sfx_seen), sfx_top))
check("the sound finishes and gives the channel back", rd(labels.sfx_chan) == 0, "sfx_chan " .. rd(labels.sfx_chan))
check("choosing Yes adds an apple", rd(labels.vars) == 1, "apples " .. rd(labels.vars))
check("text shows the variable", box_text() == "C8 C5" and box_cell(2, 24) == 0xDC,
      string.format("text starts %s, column 24 %02X, want C8 C5 and DC (1)", box_text(), box_cell(2, 24)))
press_a()
check("one-page text closes on A", rd(0x06) == 0, "in_text " .. rd(0x06))

hold({ A = true }, 2)                -- ask again and pick "No thanks"
hold({}, 25)
hold({ down = true }, 2)
hold({}, 6)
check("down moves the cursor", box_cell(4, 3) == 0xC0 and box_cell(5, 3) == 0xF0,
      string.format("row 24 %02X row 25 %02X", box_cell(4, 3), box_cell(5, 3)))
hold({ A = true }, 2)
hold({}, 40)
check("No takes the other answer", rd(labels.vars) == 1 and box_text() == "D3 D5",
      string.format("apples %d, text starts %s, want 1 and D3 D5 (SU)", rd(labels.vars), box_text()))
press_a()

-- back out through the door in the south wall
hold({ down = true }, 100)
check("door leads back to the garden", rd(0x05) == 0 and rd(0x03) >= 40 and rd(0x03) < 60, pos())
hold({}, 15)                         -- loading the bigger garden takes a few frames
check("music keeps playing after text and scene changes", rd(0x08) == 0 and rd(0x09) ~= 0,
      string.format("song %d on %d", rd(0x08), rd(0x09)))
-- the chicken (garden actor 2) wanders near (40, 160); x at $0349, y at $0351
local chicken_moved, chicken_home = false, true
local function chicken()
  local x, y = rd(labels.act_x + 1), rd(labels.act_y + 1)
  if x ~= 40 or y ~= 160 then chicken_moved = true end
  if math.abs(x - 40) > 32 or math.abs(y - 160) > 32 then chicken_home = false end
end
hold({}, 2)

-- the garden is 2 screens across and 2 down; the camera follows
local function px() return rd(0x02) + rd(0x0A) * 256 end
local function py() return rd(0x03) + rd(0x0B) * 256 end
local function camx() return rd(0x0C) + rd(0x0D) * 256 end
local function camy() return rd(0x0E) + rd(0x0F) * 256 end
local function wpos() return string.format("scene %d x %d y %d, camera %d,%d", rd(0x05), px(), py(), camx(), camy()) end
-- the nametable tile showing map tile (col, row)
local function map_cell(col, row)
  return ppu.readbyte(0x2000 + (math.floor(col / 32) % 2) * 0x400 + (row % 30) * 32 + col % 32)
end

hold({ right = true }, 400)          -- right wall starts at x = 496
chicken()
check("walks right across the garden to the far wall", px() == 483, wpos() .. ", want x 483")
check("camera follows to the right edge", camx() == 256 and camy() == 0, wpos())
check("the far side of the map is drawn in", map_cell(62, 10) == 2 and map_cell(60, 10) == 1,
      string.format("tiles %d %d at map 62,10 and 60,10, want 2 1", map_cell(62, 10), map_cell(60, 10)))
check("faces right", rd(0x04) == 2, "facing " .. rd(0x04))
hold({}, 2)
check("standing frame shows side tile", rd(0x0201) == 8, "tile " .. rd(0x0201))

hold({ down = true }, 420)           -- bottom wall starts at y = 448
chicken()
check("walks down to the bottom wall", py() == 432, wpos() .. ", want y 432")
check("camera follows to the bottom edge", camy() == 240, wpos())
check("the bottom of the map is drawn in", map_cell(60, 57) == 2 and map_cell(60, 50) == 1,
      string.format("tiles %d %d at map 60,57 and 60,50, want 2 1", map_cell(60, 57), map_cell(60, 50)))

hold({ up = true }, 52)              -- feet level with the lake (rows 38-49)
hold({ left = true }, 3)
check("left mirrors the sprite", rd(0x04) == 3 and math.floor(rd(0x0202) / 64) % 2 == 1,
      string.format("facing %d attr %02X", rd(0x04), rd(0x0202)))
hold({ left = true }, 60)            -- the lake's right edge is at x = 448
check("lake blocks the way", px() == 445, wpos() .. ", want x 445")

hold({ up = true }, 208)             -- back up to the pond's level, y 172
hold({ left = true }, 260)           -- steps into the pond trigger at x 223 (and the box draws)
check("pond trigger shows its text while scrolled", rd(0x06) ~= 0 and px() == 223 and box_text() == "D4 C8"
        and camx() > 0, wpos() .. ", text starts " .. box_text() .. ", want x 223 and D4 C8 (TH)")
if tile_anims then
  local before = water()
  hold({}, 20)
  check("the water keeps rippling during a text box", rd(0x06) ~= 0 and water() ~= before, "")
end
-- the pond's "Bloop" borrowed pulse 2 from the garden song; it should be back
local note = rd(labels.mus_cur + 2)
local s2 = sound.get().rp2a03.square2
local want = note > 0 and 440 * 2 ^ ((note - 1 - 57) / 12) or 0
check("the music gets pulse 2 back after a sound", rd(labels.sfx_chan) == 0 and
      (note == 0 and s2.volume == 0 or math.abs(s2.frequency - want) < 3),
      string.format("music note %d (%.1f Hz), pulse 2 at %.1f Hz", note, want, s2.frequency))
press_a()
local font_left = 0
for c = 0, 31 do if box_cell(2, c) >= 0xC0 then font_left = font_left + 1 end end
check("the map comes back after a scrolled text box", rd(0x06) == 0 and font_left == 0,
      string.format("%d text tiles left on the line", font_left))
hold({ left = true }, 120)           -- the pond spans x 160-223, y 144-191
check("pond blocks the way", px() == 221, wpos() .. ", want x 221")
hold({ right = true }, 20)
hold({ left = true }, 30)
chicken()
check("chicken wanders but stays near home", chicken_moved and chicken_home,
      string.format("moved %s, stayed near %s, now %d,%d", tostring(chicken_moved),
                    tostring(chicken_home), rd(labels.act_x + 1), rd(labels.act_y + 1)))
check("pond trigger only speaks once", rd(0x06) == 0 and rd(0x07) ~= 0 and px() == 221,
      wpos() .. string.format(", in_text %d trigger %d", rd(0x06), rd(0x07)))

emu.speedmode("normal")
gui.savescreenshotas(out .. ".png")
emu.frameadvance()

local f = io.open(out .. ".txt", "w")
f:write((all_ok and "PASS" or "FAIL") .. "\n" .. table.concat(results, "\n") .. "\n")
f:close()
emu.exit()
