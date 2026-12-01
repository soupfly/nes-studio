-- FCEUX play-through of The Lost Lantern, start to THE END.
--   fceux --loadlua projects/haunt/art/playtest.lua projects/haunt/build/game.nes
-- Walks Pip with the d-pad, talks with A, and checks the story flags.
-- Writes playtest.txt (PASS/FAIL lines) and playtest_*.png next to this file.
local here = debug.getinfo(1, "S").source:match("^@(.*)/[^/]*$") or "."
local out = here .. "/out/playtest"
local results, all_ok = {}, true
local function check(name, ok, detail)
  results[#results + 1] = string.format("%s %s (%s)", ok and "PASS" or "FAIL", name, detail or "")
  if not ok then all_ok = false end
end

local labels = {}
for line in io.lines(here .. "/../build/game.labels") do
  local addr, name = line:match("al (%x+) %.(%S+)")
  if addr then labels[name] = tonumber(addr, 16) end
end
local FLAGS = { intro = 0, met_mort = 1, has_matches = 2, pumpkin1 = 3, pumpkin2 = 4, pumpkin3 = 5,
                bats_gone = 6, has_locket = 7, has_key = 8, has_flame = 9 }

local function rd(a) return memory.readbyte(a) end
local function px() return rd(0x02) + rd(0x0A) * 256 end
local function py() return rd(0x03) + rd(0x0B) * 256 end
local function scene() return rd(0x05) end
local function in_text() return rd(0x06) ~= 0 end
local function flag(n)
  local name = n
  n = FLAGS[n]
  return AND(rd(labels.flags + math.floor(n / 8)), rd(labels.bit_mask + n % 8)) ~= 0
end
local function where() return string.format("scene %d at %d,%d", scene(), px(), py()) end

local function hold(buttons, frames)
  for _ = 1, frames do joypad.set(1, buttons); emu.frameadvance() end
end
local function tap(b) hold({ [b] = true }, 2); hold({}, 18) end

local function box_cell(r, c)
  local cam_col = math.floor((rd(0x0C) + rd(0x0D) * 256) / 8)
  local cam_row = math.floor((rd(0x0E) + rd(0x0F) * 256) / 8)
  local row = (cam_row + rd(0x10) + r) % 30
  local col = cam_col + c
  return ppu.readbyte(0x2000 + (math.floor(col / 32) % 2) * 0x400 + row * 32 + col % 32)
end
local function choice_open() return in_text() and (box_cell(4, 3) == 0xF0 or box_cell(5, 3) == 0xF0
                                                    or box_cell(6, 3) == 0xF0) end

-- read every page until the box closes; `pick` = answer number for a choice (1-based)
local function read_all(pick, shot)
  local pages = 0
  for _ = 1, 60 do
    hold({}, 4)
    if not in_text() then
      hold({}, 10)                      -- a script may open the next box after a pause
      if not in_text() then return pages end
    end
    if shot and pages == 0 then gui.savescreenshotas(out .. "_" .. shot .. ".png"); emu.frameadvance() end
    if choice_open() and pick then
      if shot then gui.savescreenshotas(out .. "_" .. shot .. "_choice.png"); emu.frameadvance() end
      for _ = 2, pick do tap("down") end
      pick = nil
    end
    tap("A")
    pages = pages + 1
  end
  return pages
end

-- walk until we reach a coordinate (or get stuck / leave the scene)
local function go(axis, target)
  local s0 = scene()
  for _ = 1, 900 do
    if scene() ~= s0 or in_text() then return end
    local v = axis == "x" and px() or py()
    if v == target then return end
    local b = axis == "x" and (v < target and "right" or "left") or (v < target and "down" or "up")
    joypad.set(1, { [b] = true }); emu.frameadvance()
  end
end
local function walk(steps)                 -- {"x", 112}, {"y", 64}, ...
  for _, s in ipairs(steps) do go(s[1], s[2]) end
end
-- push toward something until blocked or a scene changes / text opens
local function push(dir, frames)
  local s0 = scene()
  for _ = 1, frames or 120 do
    if scene() ~= s0 or in_text() then break end
    joypad.set(1, { [dir] = true }); emu.frameadvance()
  end
  hold({}, 30)
end
local function talk(dir, pick, shot)
  push(dir, 240)
  hold({ A = true }, 2)
  hold({}, 25)
  local ok = in_text()
  read_all(pick, shot)
  return ok
end

emu.speedmode("maximum")
hold({}, 60)

-- 1. the intro plays by itself
check("game starts in the graveyard", scene() == 0, where())
hold({}, 40)
check("intro text opens", in_text(), where())
read_all(nil, "1_intro")
check("intro done", flag("intro") and not in_text())

-- 2. Mort
walk({ { "y", 176 } })
check("Mort talks", talk("left", nil, "2_mort"), where())
check("met Mort", flag("met_mort"))
gui.savescreenshotas(out .. "_2_graveyard.png"); emu.frameadvance()

-- 3. into the house
walk({ { "y", 144 }, { "x", 112 } })
push("up", 300)
hold({}, 30)
check("door leads into the house", scene() == 1, where())
check("Widow Wisp talks", talk("up", nil, "3_widow"), where())
-- the bats block the cellar
walk({ { "x", 224 } })
push("up", 200)
check("bats block the stairs", scene() == 1, where())
check("bats squeak", talk("up"), where())
-- matches
walk({ { "y", 128 }, { "x", 80 } })
check("pick up the matches", talk("up"), where())
check("has matches", flag("has_matches"))
gui.savescreenshotas(out .. "_3_house.png"); emu.frameadvance()
walk({ { "y", 180 }, { "x", 120 } })
push("down", 200)
hold({}, 30)
check("back out to the graveyard", scene() == 0, where())

-- 4. light the three pumpkins
walk({ { "y", 128 } })
check("light pumpkin 1", talk("left"), where())
walk({ { "y", 144 }, { "x", 304 } })
check("light pumpkin 3", talk("up"), where())
walk({ { "y", 144 } })
check("light the last pumpkin", talk("right", nil, "4_moths"), where())
check("all pumpkins lit, bats gone", flag("pumpkin1") and flag("pumpkin2") and flag("pumpkin3")
      and flag("bats_gone") and rd(labels.vars) == 3, "lit " .. rd(labels.vars))
gui.savescreenshotas(out .. "_4_pumpkins.png"); emu.frameadvance()

-- 5. the cellar
walk({ { "x", 112 } })
push("up", 300)
hold({}, 30)
check("house again", scene() == 1, where())
walk({ { "y", 144 }, { "x", 216 } })
push("up", 300)
hold({}, 30)
check("stairs lead to the cellar", scene() == 2, where())
walk({ { "x", 176 }, { "y", 128 } })
check("Smudge talks", talk("left", nil, "5_smudge"), where())
walk({ { "y", 112 }, { "x", 32 } })
check("find the locket", talk("down"), where())
check("has locket", flag("has_locket"))
gui.savescreenshotas(out .. "_5_cellar.png"); emu.frameadvance()
walk({ { "y", 112 }, { "x", 176 }, { "y", 52 }, { "x", 216 } })
push("up", 200)
hold({}, 30)
check("back up to the house", scene() == 1, where())

-- 6. locket for the key
walk({ { "y", 144 }, { "x", 128 } })
check("give Widow the locket", talk("up"), where())
check("has crypt key", flag("has_key"))
push("down", 300)
hold({}, 30)
check("out to the graveyard", scene() == 0, where())

-- 7. the crypt
walk({ { "y", 144 }, { "x", 368 } })
push("up", 300)
read_all()
hold({}, 30)
check("crypt door opens with the key", scene() == 3, where())
gui.savescreenshotas(out .. "_6_crypt.png"); emu.frameadvance()
talk("up", 1, "6_riddle")                  -- wrong answer first
check("wrong answer keeps the flame", not flag("has_flame"))
talk("up", 2)                               -- "A clock"
check("right answer gives the flame", flag("has_flame"))
push("down", 300)
hold({}, 30)
check("out of the crypt", scene() == 0, where())

-- 8. the gate and home
walk({ { "y", 144 }, { "x", 240 } })
push("down", 300)
read_all(nil, "7_gate")
hold({}, 60)
check("the gate leads home at dawn", scene() == 4, where())
hold({}, 60)
read_all(nil, "8_dawn")
gui.savescreenshotas(out .. "_8_end.png"); emu.frameadvance()

local f = io.open(out .. ".txt", "w")
f:write((all_ok and "PASS" or "FAIL") .. "\n" .. table.concat(results, "\n") .. "\n")
f:close()
emu.exit()
